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
  const log = (...a) => console.log(TAG, ...a);

  const pending = new Map(); // requestId -> { resolve, reject, constraints, orig }
  let reqSeq = 0;
  // Текущая сессия этой вкладки:
  // { sid, role, pc, tracks, iceQueue, requestId, timer, resolved }
  let cur = null;

  const send = (payload) =>
    window.postMessage({ __tabAudioShare: true, dir: "to-bg", payload }, "*");
  // Здесь нет browser.i18n — текст локализует и показывает content script по ключу из _locales.
  const showAlert = (key) => send({ type: "alert", key, sid: cur && cur.sid });

  // --- перехват getDisplayMedia ---
  // Только верхний фрейм. Во вложенных bridge нужен лишь как источник (встроенный плеер).
  const md = navigator.mediaDevices;
  if (window === window.top && md && typeof md.getDisplayMedia === "function") {
    const orig = md.getDisplayMedia.bind(md);
    md.getDisplayMedia = function getDisplayMedia(constraints) {
      return new Promise((resolve, reject) => {
        const requestId = "r" + ++reqSeq;
        pending.set(requestId, { resolve, reject, constraints, orig });
        log("getDisplayMedia перехвачен, requestId=", requestId);
        send({ type: "open-picker", requestId });
      });
    };
  }

  window.addEventListener("message", (ev) => {
    if (ev.source !== window) return;
    const d = ev.data;
    if (!d || !d.__tabAudioShare || d.dir !== "to-page" || !d.payload) return;
    const msg = d.payload;
    if (msg.type === "init") start(msg);
    else if (msg.type === "signal") onSignal(msg);
    else if (msg.type === "stop") {
      if (cur && msg.sid === cur.sid) teardown("остановлено расширением", false);
    } else if (msg.type === "use-native") useNative(msg.requestId);
    else if (msg.type === "cancel") cancelReq(msg.requestId);
  });

  // Закрыть текущую сессию. notify=true — сообщить background (а он — второй вкладке).
  function teardown(reason, notify) {
    const c = cur;
    if (!c) return;
    cur = null;
    log("стоп сессии:", reason);
    clearTimeout(c.timer);
    try { c.pc && c.pc.close(); } catch (e) {}
    if (c.role === "sender") c.tracks.forEach((t) => { try { t.stop(); } catch (e) {} });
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
      if ((s === "failed" || s === "closed") && cur === c) teardown("соединение " + s, true);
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
      pc: null,
      tracks: [],
      iceQueue: [],
      requestId: msg.requestId || null,
      timer: null,
      resolved: false,
    };
    cur = c;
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
        const tracks = capture.call(el).getTracks();
        log("SENDER: tracks=", tracks.map((t) => t.kind));
        if (!tracks.length) {
          showAlert("errorEmptyStream");
          return teardown("пустой поток", true);
        }
        c.tracks = tracks;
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
          c.resolved = true;
          clearTimeout(c.timer);
          const stream = (e.streams && e.streams[0]) || new MediaStream([e.track]);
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
        };
        // Спиннер не должен висеть вечно: если за 15с трек не пришёл — отклоняем.
        c.timer = setTimeout(() => {
          if (!c.resolved && cur === c) teardown("поток не пришёл (таймаут)", true);
        }, 15000);
      }
    } catch (err) {
      console.error(TAG, "start error", err);
      if (cur === c) teardown("ошибка: " + err, true);
    }
  }

  // Сайт закончил показ (остановил все полученные дорожки) -> закрываем раздачу,
  // чтобы вкладка-источник не продолжала транслироваться.
  function watchStop(stream, c) {
    const tracks = new Set();
    const check = () => {
      if (cur === c && [...tracks].every((t) => t.readyState === "ended"))
        teardown("сайт остановил показ", true);
    };
    const wrap = (t) => {
      if (tracks.has(t)) return;
      tracks.add(t);
      const origStop = t.stop;
      t.stop = function stop() {
        origStop.call(this);
        check();
      };
      t.addEventListener("ended", check);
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
    p.orig(p.constraints).then(p.resolve, p.reject);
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
