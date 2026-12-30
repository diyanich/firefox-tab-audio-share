// Tab Audio Share — bridge (MAIN-world страницы; объявлен в manifest с "world": "MAIN",
// поэтому выполняется на document_start ДО скриптов сайта).
// Переопределяет navigator.mediaDevices.getDisplayMedia на ЛЮБОМ сайте:
//   вызов шаринга -> наш пикер -> либо captureStream() выбранной вкладки (видео+звук),
//   либо родное окно Firefox. Сайт получает обычный MediaStream и ничего не знает о нас.
//
// Одна раздача = одна сессия с id (sid) от background. Всё, что не относится к текущей
// сессии, игнорируется; при новой сессии / стопе / обрыве старое соединение закрывается.
(function () {
  const TAG = "[TAS]";
  const PROTOCOL = "0.5.0"; // то же, что в content.js
  const log = (...a) => console.log(TAG, ...a);

  const pending = new Map(); // requestId -> { resolve, reject, constraints, orig }
  let reqSeq = 0;
  // Текущая сессия этой вкладки:
  // { sid, role, mode, pc, tracks, iceQueue, requestId, timer, resolved, … }
  let cur = null;

  const send = (payload) =>
    window.postMessage({ tabAudioShare: PROTOCOL, dir: "to-bg", payload }, "*");
  // Здесь нет browser.i18n — текст локализует и показывает content script по ключу из _locales.
  const showAlert = (key) => send({ type: "alert", key, sid: cur && cur.sid });

  // --- перехват getDisplayMedia ---
  // Только верхний фрейм. Во вложенных bridge нужен лишь как источник (встроенный плеер).
  const md = navigator.mediaDevices;
  if (window === window.top && md && typeof md.getDisplayMedia === "function") {
    // Из прототипа: в самом объекте после обновления расширения лежит перехват старой версии.
    const orig = MediaDevices.prototype.getDisplayMedia.bind(md);
    md.getDisplayMedia = function getDisplayMedia(constraints) {
      return new Promise((resolve, reject) => {
        const requestId = "r" + ++reqSeq;
        pending.set(requestId, { resolve, reject, constraints, orig });
        log("getDisplayMedia перехвачен, requestId=", requestId);
        send({ type: "open-picker", requestId });
        // content.js отвечает сразу. Молчит — расширения больше нет: сайт должен работать и без него.
        setTimeout(() => {
          const p = pending.get(requestId);
          if (!p || p.acked) return;
          pending.delete(requestId);
          orig(constraints).then(resolve, reject);
        }, 1000);
      });
    };
  }

  window.addEventListener("message", (ev) => {
    if (ev.source !== window) return;
    const d = ev.data;
    if (!d || d.tabAudioShare !== PROTOCOL || d.dir !== "to-page" || !d.payload) return;
    const msg = d.payload;
    if (msg.type === "init") start(msg);
    else if (msg.type === "signal") onSignal(msg);
    else if (msg.type === "control") onControl(msg);
    else if (msg.type === "ack") {
      const p = pending.get(msg.requestId);
      if (p) p.acked = true;
    } else if (msg.type === "pong") {
      if (cur && msg.sid === cur.sid) cur.missed = 0;
    }
    else if (msg.type === "stop") {
      if (cur && msg.sid === cur.sid) teardown("остановлено расширением", false, msg.keepWindow);
    } else if (msg.type === "use-native") useNative(msg.requestId);
    else if (msg.type === "clicked" || msg.type === "click-cancel") onClickAnswer(msg);
    else if (msg.type === "cancel") cancelReq(msg.requestId);
  });

  // --- пауза/воспроизведение со страницы звонка (роль sender) ---
  const PLAYER_EVENTS = ["play", "pause", "ended"];

  function watchPlayer(c, el) {
    const report = () => {
      if (cur === c) send({ type: "player", sid: c.sid, paused: el.paused || el.ended });
    };
    PLAYER_EVENTS.forEach((n) => el.addEventListener(n, report));
    c.unwatch = () => PLAYER_EVENTS.forEach((n) => el.removeEventListener(n, report));
    c.player = { el, report };
    report();
  }

  function onControl(msg) {
    const c = cur;
    if (!c || msg.sid !== c.sid || !c.player) return;
    const { el, report } = c.player;
    if (msg.action === "pause") el.pause();
    // Firefox может запретить запуск, если во вкладке ни разу не нажимали: вернём верный значок.
    else if (msg.action === "play") Promise.resolve(el.play()).catch(report);
  }

  // Закрыть текущую сессию. notify=true — сообщить background (а он — второй вкладке).
  // keepWindow — пропал только звук вкладки: окно, выбранное в Firefox, показываем дальше.
  function teardown(reason, notify, keepWindow) {
    const c = cur;
    if (!c) return;
    cur = null;
    log("стоп сессии:", reason);
    clearTimeout(c.timer);
    clearInterval(c.beat);
    if (c.unwatch) c.unwatch();
    try { c.pc && c.pc.close(); } catch (e) {}
    if (c.role === "sender") c.tracks.forEach((t) => { try { t.stop(); } catch (e) {} });
    if (c.role === "receiver" && !c.resolved) {
      if (c.video) c.video.stop();
      if (c.mode === "window") cancelClick(c.requestId);
    }
    if (c.resolved) {
      for (const t of c.out) if (!(keepWindow && t === c.video)) endForSite(c, t);
    }
    if (c.role === "receiver" && !c.resolved && c.requestId) {
      const p = pending.get(c.requestId);
      if (p) {
        pending.delete(c.requestId);
        p.reject(new DOMException("Tab Audio Share: " + reason, "AbortError"));
      }
    }
    if (notify) send({ type: "stop", sid: c.sid });
  }

  function newPC(c) {
    // Локальный луп внутри одного браузера — host-кандидатов достаточно, STUN не нужен.
    const p = new RTCPeerConnection();
    p.onicecandidate = (e) => {
      if (e.candidate && cur === c)
        send({ type: "signal", sid: c.sid, kind: "ice", candidate: e.candidate.toJSON() });
    };
    const onState = () => {
      const s = p.connectionState || p.iceConnectionState;
      log("PC:", s);
      // Вторая вкладка закрылась/перезагрузилась — соединение не вернётся.
      if ((s === "failed" || s === "closed") && cur === c) teardown("соединение " + s, true, true);
    };
    p.onconnectionstatechange = onState;
    p.oniceconnectionstatechange = onState;
    return p;
  }

  async function start(msg) {
    if (typeof msg.sid !== "string") return;
    teardown("новая сессия", false); // старое соединение этой вкладки не должно жить дальше
    const c = {
      sid: msg.sid,
      role: msg.role === "sender" ? "sender" : "receiver",
      mode: msg.mode === "window" ? "window" : "tab",
      video: null, // mode "window": дорожка из родного окна Firefox
      out: [], // что отдали сайту
      over: new Set(), // дорожки, о конце которых сайт уже знает
      pc: null,
      tracks: [],
      iceQueue: [],
      requestId: msg.requestId || null,
      timer: null,
      resolved: false,
      beat: null,
      missed: 0,
    };
    cur = c;
    // Расширение отключили посреди показа: остановить раздачу больше некому.
    c.beat = setInterval(() => {
      if (cur !== c) return clearInterval(c.beat);
      if (c.missed++ >= 2) return teardown("расширение отключено", false);
      send({ type: "ping", sid: c.sid });
    }, 2000);
    log("init role=", c.role, "sid=", c.sid);
    try {
      c.pc = newPC(c);
      if (c.role === "sender") {
        const el = pickMediaElement();
        if (!el) {
          showAlert("errorNoMedia");
          return teardown("играющее медиа не найдено", true);
        }
        const capture = el.captureStream || el.mozCaptureStream;
        if (!capture) {
          showAlert("errorNoCapture");
          return teardown("captureStream недоступен", true);
        }
        const all = capture.call(el).getTracks();
        const tracks = c.mode === "window" ? all.filter((t) => t.kind === "audio") : all;
        all.forEach((t) => { if (!tracks.includes(t)) t.stop(); });
        log("SENDER: tracks=", tracks.map((t) => t.kind));
        if (!tracks.length) {
          showAlert("errorEmptyStream");
          return teardown("пустой поток", true);
        }
        c.tracks = tracks;
        watchPlayer(c, el);
        const out = new MediaStream(tracks);
        tracks.forEach((t) => c.pc.addTrack(t, out));
        const offer = await c.pc.createOffer();
        await c.pc.setLocalDescription(offer);
        if (cur !== c) return;
        send({ type: "signal", sid: c.sid, kind: "sdp", sdp: sdpToPlain(c.pc.localDescription) });
      } else {
        // receiver — вызывающая вкладка
        c.pc.ontrack = (e) => {
          if (c.resolved || cur !== c) return; // видео и аудио приходят как один stream
          clearTimeout(c.timer);
          if (c.mode === "window") {
            if (e.track.kind !== "audio" || !c.video) return;
            return deliver(c, new MediaStream([c.video, e.track]));
          }
          deliver(c, (e.streams && e.streams[0]) || new MediaStream([e.track]));
        };
        if (c.mode === "window") pickWindow(c); // окно можно выбирать сколько угодно
        else limitWait(c);
      }
    } catch (err) {
      console.error(TAG, "start error", err);
      if (cur === c) teardown("ошибка: " + err, true);
    }
  }

  // Спиннер не должен висеть вечно: если за 15с трек не пришёл — отклоняем.
  function limitWait(c) {
    c.timer = setTimeout(() => {
      if (!c.resolved && cur === c) teardown("поток не пришёл (таймаут)", true);
    }, 15000);
  }

  function deliver(c, stream) {
    c.resolved = true;
    watchStop(stream, c);
    const p = c.requestId && pending.get(c.requestId);
    if (p) {
      pending.delete(c.requestId);
      log("RECEIVER: отдаю поток сайту");
      p.resolve(stream); // сайт получает поток из своего getDisplayMedia
    } else {
      window.__tabAudioShareStream = stream;
      window.dispatchEvent(new CustomEvent("tab-audio-share:track", { detail: { stream } }));
    }
  }

  // --- «окно или экран + звук вкладки» ---

  function pickWindow(c) {
    const p = pending.get(c.requestId);
    if (!p) return teardown("запрос сайта уже закрыт", true);
    const site = p.constraints && typeof p.constraints === "object" ? p.constraints : {};
    // Звук берём из вкладки, у Firefox просим только картинку.
    captureNative(c.requestId, p.orig, { ...site, video: site.video || true, audio: false }).then(
      (s) => {
        const video = s.getVideoTracks()[0];
        if (cur !== c || !video) return s.getTracks().forEach((t) => t.stop());
        c.video = video;
        // Закрыли показ, пока ждём звук вкладки.
        video.addEventListener("ended", () => {
          if (cur === c && !c.resolved) teardown("показ окна остановлен", true);
        });
        limitWait(c);
        send({ type: "ready", sid: c.sid }); // теперь можно включать звук вкладки
      },
      (err) => {
        if (cur !== c) return;
        // Отказ в окне Firefox сайт должен получить таким, какой он есть.
        pending.delete(c.requestId);
        p.reject(err);
        teardown("окно не выбрано", true);
      }
    );
  }

  // Firefox открывает своё окно только в первые секунды после клика (дальше InvalidStateError).
  // Тогда content.js показывает на странице кнопку, и её нажатие даёт новое разрешение.
  const clicks = new Map(); // requestId -> { resolve, reject }

  async function captureNative(requestId, orig, constraints) {
    for (;;) {
      try {
        return await orig(constraints);
      } catch (e) {
        if (!e || e.name !== "InvalidStateError") throw e;
      }
      log("нужен ещё один клик");
      await new Promise((resolve, reject) => {
        clicks.set(requestId, { resolve, reject });
        send({ type: "need-click", requestId });
      });
    }
  }

  function onClickAnswer(msg) {
    const w = clicks.get(msg.requestId);
    if (!w) return;
    clicks.delete(msg.requestId);
    if (msg.type === "clicked") w.resolve();
    else w.reject(new DOMException("Permission denied", "NotAllowedError"));
  }

  function cancelClick(requestId) {
    if (!clicks.has(requestId)) return;
    send({ type: "hide-click", requestId });
    onClickAnswer({ type: "click-cancel", requestId });
  }

  // Сайт узнаёт о конце показа по событию "ended", а после pc.close() и stop() его не бывает.
  function endForSite(c, t) {
    if (c.over.has(t)) return;
    MediaStreamTrack.prototype.stop.call(t);
    t.dispatchEvent(new Event("ended"));
  }

  // Сайт закончил показ (остановил все полученные дорожки, а в режиме окна — картинку) ->
  // закрываем раздачу, чтобы вкладка-источник не продолжала транслироваться.
  function watchStop(stream, c) {
    const tracks = new Set();
    const check = () => {
      const done = c.mode === "window" ? [c.video] : [...tracks];
      if (cur === c && done.every((t) => t.readyState === "ended" || c.over.has(t)))
        teardown("сайт остановил показ", true);
    };
    const wrap = (t) => {
      if (tracks.has(t)) return;
      tracks.add(t);
      c.out.push(t);
      const origStop = t.stop;
      t.stop = function stop() {
        origStop.call(this);
        c.over.add(t);
        check();
      };
      // Созданное нами "ended" (см. endForSite) Firefox отдаёт в onended, но не слушателям
      // addEventListener, если те не согласились на это четвёртым аргументом (есть только в Firefox).
      const add = t.addEventListener;
      t.addEventListener = function addEventListener(type, listener, options) {
        return add.call(this, type, listener, options, true);
      };
      t.addEventListener("ended", (ev) => {
        if (c.over.has(t)) return ev.stopImmediatePropagation(); // сайт уже знает
        c.over.add(t);
        check();
      });
    };
    stream.getTracks().forEach(wrap);
    stream.addEventListener("addtrack", (e) => wrap(e.track));
  }

  async function onSignal(msg) {
    const c = cur;
    if (!c || msg.sid !== c.sid || !c.pc) return; // чужая/старая сессия
    try {
      if (msg.kind === "sdp") {
        await c.pc.setRemoteDescription(msg.sdp);
        if (msg.sdp.type === "offer" && c.role === "receiver") {
          const answer = await c.pc.createAnswer();
          await c.pc.setLocalDescription(answer);
          if (cur !== c) return;
          send({ type: "signal", sid: c.sid, kind: "sdp", sdp: sdpToPlain(c.pc.localDescription) });
        }
        // применяем ICE, накопившиеся до remoteDescription
        while (c.iceQueue.length) {
          try { await c.pc.addIceCandidate(c.iceQueue.shift()); } catch (e) { console.error(TAG, "ice flush", e); }
        }
      } else if (msg.kind === "ice") {
        if (!c.pc.remoteDescription) c.iceQueue.push(msg.candidate);
        else await c.pc.addIceCandidate(msg.candidate);
      }
    } catch (err) {
      console.error(TAG, "signal error", err);
    }
  }

  function sdpToPlain(desc) {
    // RTCSessionDescription не переживает structured-clone — шлём простой объект.
    return { type: desc.type, sdp: desc.sdp };
  }

  function useNative(requestId) {
    const p = pending.get(requestId);
    if (!p) return;
    pending.delete(requestId);
    log("родное окно Firefox");
    captureNative(requestId, p.orig, p.constraints).then(p.resolve, p.reject);
  }

  function cancelReq(requestId) {
    const p = pending.get(requestId);
    if (!p) return;
    pending.delete(requestId);
    log("отмена");
    p.reject(new DOMException("Permission denied", "NotAllowedError"));
  }

  function pickMediaElement() {
    const playing = [...document.querySelectorAll("video, audio")].filter(
      (e) => !e.paused && !e.ended && e.readyState >= 2
    );
    // Тот же порядок, что в background: сначала со звуком, затем самое большое видео.
    const audible = (e) => !e.muted && e.volume > 0;
    playing.sort(
      (a, b) =>
        audible(b) - audible(a) ||
        (b.videoWidth || 0) * (b.videoHeight || 0) - (a.videoWidth || 0) * (a.videoHeight || 0)
    );
    return playing[0] || document.querySelector("video, audio");
  }
})();
