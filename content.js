// Tab Audio Share — content script (isolated world), во всех фреймах всех вкладок.
// - проксирует сигналинг bridge <-> background (bridge.js сам грузится в MAIN-world
//   через manifest, "world": "MAIN")
// - tasProbeMedia(): что играет в этом фрейме (вызывает background через scripting)
//
// Всё, что приходит из window.postMessage, может прислать сама страница. Поэтому
// дальше в background уходят только "open-picker" (и только при жесте пользователя),
// "signal" и "stop". Выбор вкладки делается в отдельном окне расширения (picker.html).

// --- messaging background -> ... ---
browser.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "alert") {
    if (ALERT_KEYS.has(msg.key)) alert(t_(msg.key));
    return;
  }
  // init/signal/use-native/cancel -> в MAIN-world bridge
  toBridge(msg);
});

function tasProbeMedia() {
  const els = [...document.querySelectorAll("video, audio")].filter(
    (e) => !e.paused && !e.ended && e.readyState >= 2
  );
  if (!els.length) return null;
  const audible = els.filter((e) => !e.muted && e.volume > 0);
  const area = Math.max(
    ...(audible.length ? audible : els).map((e) => (e.videoWidth || 0) * (e.videoHeight || 0))
  );
  return { audible: audible.length > 0, area };
}

const t_ = (key) => browser.i18n.getMessage(key) || key;
const ALERT_KEYS = new Set(["errorNoMedia", "errorNoCapture", "errorEmptyStream"]);

// bridge (page) -> background
window.addEventListener("message", (ev) => {
  if (ev.source !== window) return;
  const d = ev.data;
  if (!d || !d.__tabAudioShare || d.dir !== "to-bg") return;
  const p = d.payload;
  if (!p || typeof p !== "object") return;

  // bridge живёт в MAIN-world без browser.i18n — локализованный alert показывает content.js верхнего фрейма
  if (p.type === "alert") {
    if (ALERT_KEYS.has(p.key)) {
      browser.runtime.sendMessage({ type: "alert", sid: p.sid, key: p.key }).catch(() => {});
    }
    return;
  }

  if (p.type === "open-picker") {
    // Как и родной getDisplayMedia: только в ответ на действие пользователя.
    // Состояние активации документа страница подделать не может.
    if (!navigator.userActivation || !navigator.userActivation.isActive) {
      toBridge({ type: "cancel", requestId: p.requestId });
      return;
    }
    browser.runtime.sendMessage({ type: "open-picker", requestId: String(p.requestId) }).catch(() => {});
    return;
  }

  if (p.type === "signal" || p.type === "stop") {
    browser.runtime.sendMessage(p).catch(() => {});
  }
  // остальные типы (в т.ч. "pick") от страницы не пересылаются
});

// послать сообщение своему же bridge (в MAIN-world этой вкладки)
function toBridge(payload) {
  window.postMessage({ __tabAudioShare: true, dir: "to-page", payload }, "*");
}
