// Tab Audio Share — bridge (MAIN-world страницы).
// Переопределяет navigator.mediaDevices.getDisplayMedia на ЛЮБОМ сайте:
//   вызов шаринга -> наш пикер -> либо captureStream() выбранной вкладки (видео+звук),
//   либо родное окно Firefox. Сайт получает обычный MediaStream и ничего не знает о нас.
(function () {
  if (window.__tabAudioShareBridge) return;
  window.__tabAudioShareBridge = true;

  const TAG = "[TAS]";
  const log = (...a) => console.log(TAG, ...a);

  const pending = new Map(); // requestId -> { resolve, reject, constraints, orig }
  let reqSeq = 0;
  let pc = null;
  let resolvedOnce = false;
  let activeRequestId = null;
  let recvTimer = null;

  const send = (payload) =>
    window.postMessage({ __tabAudioShare: true, dir: "to-bg", payload }, "*");
  // Здесь нет browser.i18n — текст локализует и показывает content script по ключу из _locales.
  const showAlert = (key) => send({ type: "alert", key });

  // --- перехват getDisplayMedia ---
  const md = navigator.mediaDevices;
  if (md && typeof md.getDisplayMedia === "function") {
    const orig = md.getDisplayMedia.bind(md);
    window.__tabAudioShareOrigGDM = orig;
    md.getDisplayMedia = function (constraints) {
      return new Promise((resolve, reject) => {
        const requestId = "r" + ++reqSeq;
        pending.set(requestId, { resolve, reject, constraints, orig });
        log("getDisplayMedia перехвачен, requestId=", requestId);
        send({ type: "open-picker", requestId });
      });
    };
    log("getDisplayMedia переопределён на", location.host);
  } else {
    log("getDisplayMedia отсутствует на", location.host);
  }

  window.addEventListener("message", (ev) => {
    if (ev.source !== window) return;
    const d = ev.data;
    if (!d || !d.__tabAudioShare || d.dir !== "to-page") return;
    const msg = d.payload;
    if (msg.type === "init") start(msg.role, msg.requestId);
    else if (msg.type === "signal") onSignal(msg);
    else if (msg.type === "use-native") useNative(msg.requestId);
    else if (msg.type === "cancel") cancelReq(msg.requestId);
  });

  function newPC() {
    // Локальный луп внутри одного браузера — host-кандидатов достаточно, STUN не нужен.
    const p = new RTCPeerConnection();
    p.onicecandidate = (e) => {
      if (e.candidate) send({ type: "signal", kind: "ice", candidate: e.candidate.toJSON() });
    };
    p.oniceconnectionstatechange = () => log("ICE:", p.iceConnectionState);
    p.onconnectionstatechange = () => log("PC:", p.connectionState);
    return p;
  }

  async function start(role, requestId) {
    log("init role=", role, "requestId=", requestId);
    try {
      if (role === "sender") {
        const el = pickMediaElement();
        if (!el) {
          log("SENDER: играющее медиа не найдено");
          return showAlert("errorNoMedia");
        }
        const capture = el.captureStream || el.mozCaptureStream;
        if (!capture) return showAlert("errorNoCapture");
        const src = capture.call(el);
        const tracks = src.getTracks();
        log("SENDER: tracks=", tracks.map((t) => t.kind));
        if (!tracks.length)
          return showAlert("errorEmptyStream");
        pc = newPC();
        const out = new MediaStream(tracks);
        tracks.forEach((t) => pc.addTrack(t, out));
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        log("SENDER: offer отправлен");
        send({ type: "signal", kind: "sdp", sdp: sdpToPlain(pc.localDescription) });
      } else {
        // receiver — вызывающая вкладка
        activeRequestId = requestId || null;
        resolvedOnce = false;
        pc = newPC();
        pc.ontrack = (e) => {
          log("RECEIVER: ontrack", e.track.kind);
          if (resolvedOnce) return; // видео и аудио приходят как один stream
          resolvedOnce = true;
          if (recvTimer) clearTimeout(recvTimer);
          const stream = (e.streams && e.streams[0]) || new MediaStream([e.track]);
          const p = activeRequestId && pending.get(activeRequestId);
          if (p) {
            pending.delete(activeRequestId);
            log("RECEIVER: отдаю поток сайту");
            p.resolve(stream); // сайт получает поток из своего getDisplayMedia
          } else {
            window.__tabAudioShareStream = stream;
            window.dispatchEvent(new CustomEvent("tab-audio-share:track", { detail: { stream } }));
          }
        };
        log("RECEIVER: жду трек…");
        // Спиннер не должен висеть вечно: если за 15с трек не пришёл — отклоняем.
        recvTimer = setTimeout(() => {
          if (resolvedOnce) return;
          const p = activeRequestId && pending.get(activeRequestId);
          log("RECEIVER: таймаут, трек не пришёл. ICE=", pc && pc.iceConnectionState);
          if (p) {
            pending.delete(activeRequestId);
            p.reject(new DOMException("Tab Audio Share: no stream received (timeout).", "AbortError"));
          }
        }, 15000);
      }
    } catch (err) {
      console.error(TAG, "start error", err);
    }
  }

  const iceQueue = [];
  async function onSignal(msg) {
    if (!pc) {
      log("signal пришёл, но pc ещё нет:", msg.kind);
      return;
    }
    try {
      if (msg.kind === "sdp") {
        log("signal sdp", msg.sdp.type);
        await pc.setRemoteDescription(msg.sdp);
        if (msg.sdp.type === "offer") {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          log("RECEIVER: answer отправлен");
          send({ type: "signal", kind: "sdp", sdp: sdpToPlain(pc.localDescription) });
        }
        // применяем ICE, накопившиеся до remoteDescription
        while (iceQueue.length) {
          try { await pc.addIceCandidate(iceQueue.shift()); } catch (e) { console.error(TAG, "ice flush", e); }
        }
      } else if (msg.kind === "ice") {
        if (!pc.remoteDescription) {
          iceQueue.push(msg.candidate); // remoteDescription ещё не установлен — буферизуем
        } else {
          await pc.addIceCandidate(msg.candidate);
        }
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
    playing.sort(
      (a, b) =>
        (b.videoWidth || 0) * (b.videoHeight || 0) - (a.videoWidth || 0) * (a.videoHeight || 0)
    );
    return playing[0] || document.querySelector("video, audio");
  }
})();
