// Tab Audio Share — content script (isolated world), на всех вкладках.
// - проксирует сигналинг bridge <-> background (bridge.js сам грузится в MAIN-world
//   через manifest, "world": "MAIN")
// - отвечает на probe-media
//
// Всё, что приходит из window.postMessage, может прислать сама страница. Поэтому
// дальше в background уходят только "open-picker" (и только при жесте пользователя),
// "signal" и "stop". Выбор вкладки делается в отдельном окне расширения (picker.html).

// --- messaging background -> ... ---
browser.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "probe-media") {
    const els = [...document.querySelectorAll("video, audio")].filter(
      (e) => !e.paused && !e.ended && e.readyState >= 2
    );
    return Promise.resolve({ playing: els.length > 0, count: els.length });
  }
  // init/signal/use-native/cancel -> в MAIN-world bridge
  toBridge(msg);
});

const t_ = (key) => browser.i18n.getMessage(key) || key;
const ALERT_KEYS = new Set(["errorNoMedia", "errorNoCapture", "errorEmptyStream"]);

// bridge (page) -> background
window.addEventListener("message", (ev) => {
  if (ev.source !== window) return;
  const d = ev.data;
  if (!d || !d.__tabAudioShare || d.dir !== "to-bg") return;
  const p = d.payload;
  if (!p || typeof p !== "object") return;

  // bridge живёт в MAIN-world без browser.i18n — локализованный alert показываем отсюда
  if (p.type === "alert") {
    if (ALERT_KEYS.has(p.key)) alert(t_(p.key));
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
