// Tab Audio Share — content script (isolated world), во всех фреймах всех вкладок.
// - проксирует сигналинг bridge <-> background (bridge.js сам грузится в MAIN-world
//   через manifest, "world": "MAIN")
// - tasProbeMedia(): что играет в этом фрейме (вызывает background через scripting)
//
// Всё, что приходит из window.postMessage, может прислать сама страница. Поэтому
// дальше в background уходят только "open-picker" (и только при жесте пользователя),
// "signal" и "stop". Выбор вкладки делается в отдельном окне расширения (picker.html).

// Метка именно этого документа. Вкладка могла уйти на другую страницу, поэтому и background,
// и content.js принимают только сообщения с меткой того документа, с которым всё началось.
// Страница метку не видит: в MAIN-world она не передаётся. (randomUUID нет на http-страницах.)
const DOC = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join("-");
// Версия в метке сообщений: после обновления расширения в открытых вкладках живёт и старый
// bridge.js, он не должен откликаться на новые сообщения. Проверяет release.sh.
const PROTOCOL = "0.5.0";
const toBackground = (msg) => browser.runtime.sendMessage({ ...msg, doc: DOC }).catch(() => {});

// Раздача, в которой участвует этот документ. Ушли со страницы — останавливаем отсюда:
// bridge.js живёт среди скриптов сайта, и вредоносный сайт может не дать ему это сделать.
let session = null;
window.addEventListener("pagehide", () => {
  if (session) toBackground({ type: "stop", sid: session });
  session = null;
});

// --- messaging background -> ... ---
browser.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "get-doc") return Promise.resolve({ doc: DOC, origin: self.origin });
  if (!msg || msg.doc !== DOC) return Promise.resolve(false);
  if (msg.type === "alert") {
    // не держим ответ, пока открыто окно alert
    if (ALERT_KEYS.has(msg.key)) setTimeout(() => alert(t_(msg.key)));
    return Promise.resolve(true);
  }
  // init/signal/use-native/cancel -> в MAIN-world bridge
  if (msg.type === "player") {
    showControl(msg.sid, msg.paused);
    return Promise.resolve(true);
  }
  if (msg.type === "init") session = msg.sid;
  if (msg.type === "stop") {
    if (session === msg.sid) session = null;
    hideControl();
    hideClick();
  }
  const { doc, ...payload } = msg;
  toBridge(payload);
  return Promise.resolve(true);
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
  return { doc: DOC, audible: audible.length > 0, area };
}

const t_ = (key) => browser.i18n.getMessage(key) || key;
const ALERT_KEYS = new Set(["errorNoMedia", "errorNoCapture", "errorEmptyStream"]);

// bridge (page) -> background
window.addEventListener("message", (ev) => {
  if (ev.source !== window) return;
  const d = ev.data;
  if (!d || d.tabAudioShare !== PROTOCOL || d.dir !== "to-bg") return;
  const p = d.payload;
  if (!p || typeof p !== "object") return;

  // bridge живёт в MAIN-world без browser.i18n — локализованный alert показывает content.js верхнего фрейма
  if (p.type === "alert") {
    if (ALERT_KEYS.has(p.key)) {
      toBackground({ type: "alert", sid: p.sid, key: p.key });
    }
    return;
  }

  // Нет ответа — расширение отключили или удалили, а bridge.js остался в странице.
  if (p.type === "ping") {
    if (session && p.sid === session) toBridge({ type: "pong", sid: session });
    return;
  }

  if (p.type === "open-picker") {
    toBridge({ type: "ack", requestId: p.requestId });
    // Как и родной getDisplayMedia: только в ответ на действие пользователя.
    // Состояние активации документа страница подделать не может.
    if (!navigator.userActivation || !navigator.userActivation.isActive) {
      toBridge({ type: "cancel", requestId: p.requestId });
      return;
    }
    toBackground({ type: "open-picker", requestId: String(p.requestId) });
    return;
  }

  // Firefox открывает своё окно только в первые секунды после клика. Если выбирали дольше —
  // просим ещё один клик. Подделка с сайта безвредна: кнопка лишь открывает окно Firefox.
  if (p.type === "need-click") return askClick(String(p.requestId));
  if (p.type === "hide-click") return hideClick();

  // "control" от страницы не пересылаем: сайт не должен управлять чужой вкладкой.
  if (p.type === "signal" || p.type === "stop" || p.type === "player" || p.type === "ready") {
    toBackground(p);
  }
  // остальные типы (в т.ч. "pick") от страницы не пересылаются
});

let clickHost = null;
function hideClick() {
  if (clickHost) clickHost.remove();
  clickHost = null;
}

// Закрытый shadow DOM: сайт не меняет надписи и стили; popover — поверх диалогов сайта.
function askClick(requestId) {
  hideClick();
  if (window !== window.top) return;
  const host = (clickHost = document.createElement("div"));
  host.popover = "manual";
  host.style.cssText =
    "all:initial;position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:rgba(0,0,0,.55);z-index:2147483647";
  const root = host.attachShadow({ mode: "closed" });
  const make = (tag, css, text) => {
    const el = document.createElement(tag);
    el.style.cssText = css;
    if (text) el.textContent = text;
    return el;
  };
  const card = make(
    "div",
    "position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);box-sizing:border-box;width:min(380px,90vw);padding:20px;border-radius:12px;background:#1c1c22;color:#eee;font:15px system-ui,sans-serif;text-align:center"
  );
  card.setAttribute("role", "dialog");
  const btn = "display:block;width:100%;padding:11px;border-radius:8px;font:inherit;cursor:pointer;";
  const go = make("button", btn + "margin:16px 0 8px;border:0;background:#4a6cf7;color:#fff", t_("clickButton"));
  const no = make("button", btn + "border:1px solid #555;background:transparent;color:#bbb", t_("pickerCancel"));
  const done = (type) => (ev) => {
    if (!ev.isTrusted) return;
    ev.stopPropagation();
    hideClick();
    toBridge({ type, requestId });
    // Отмену сообщаем сами, не полагаясь на страницу.
    if (type === "click-cancel" && session) toBackground({ type: "stop", sid: session });
  };
  go.onclick = done("clicked");
  no.onclick = done("click-cancel");
  card.onkeydown = (ev) => {
    ev.stopPropagation(); // горячие клавиши сайта не должны срабатывать
    if (ev.key === "Escape") done("click-cancel")(ev);
  };
  card.append(make("div", "font-weight:600", "Tab Audio Share"), make("div", "margin-top:8px", t_("clickTitle")), go, no);
  root.append(card);
  document.documentElement.append(host);
  host.showPopover();
  go.focus();
}

// --- пауза/воспроизведение вкладки-источника со страницы звонка ---
let control = null; // { host, button, path, sid, paused }

function hideControl() {
  if (control) control.host.remove();
  control = null;
}

function showControl(sid, paused) {
  if (window !== window.top) return;
  if (!control) control = makeControl();
  control.sid = sid;
  control.paused = paused;
  control.path.setAttribute("d", paused ? "M8 5v14l11-7z" : "M6 5h4v14H6zM14 5h4v14h-4z");
  const label = t_(paused ? "controlPlay" : "controlPause");
  control.button.title = label;
  control.button.setAttribute("aria-label", label);
}

// Элемент лежит в странице: сайт мог растянуть его или сделать прозрачным, чтобы поймать клик.
function isIntact(host) {
  const r = host.getBoundingClientRect();
  const st = getComputedStyle(host);
  return Math.round(r.width) === 48 && Math.round(r.height) === 48 && st.opacity === "1" && st.filter === "none";
}

function makeControl() {
  const host = document.createElement("div");
  host.popover = "manual";
  host.style.cssText =
    "all:initial;position:fixed;inset:auto auto 24px 24px;width:48px;height:48px;margin:0;padding:0;border:0;background:none;overflow:visible;z-index:2147483647";
  const root = host.attachShadow({ mode: "closed" });
  const button = document.createElement("button");
  button.style.cssText =
    "display:flex;align-items:center;justify-content:center;width:48px;height:48px;padding:0;border:1px solid #666;border-radius:50%;background:#1c1c22;color:#eee;cursor:pointer;touch-action:none;box-shadow:0 2px 10px rgba(0,0,0,.4)";
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "24");
  svg.setAttribute("fill", "currentColor");
  const path = document.createElementNS(ns, "path");
  svg.append(path);
  button.append(svg);
  root.append(button);

  // Кнопку можно перетащить, если она закрыла что-то нужное.
  let drag = null;
  let moved = false;
  button.onpointerdown = (ev) => {
    if (!ev.isTrusted || ev.button !== 0) return;
    const r = host.getBoundingClientRect();
    drag = { x: ev.clientX, y: ev.clientY, left: r.left, top: r.top };
    moved = false;
    button.setPointerCapture(ev.pointerId);
  };
  button.onpointermove = (ev) => {
    if (!drag) return;
    const dx = ev.clientX - drag.x;
    const dy = ev.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    moved = true;
    const left = Math.min(Math.max(0, drag.left + dx), innerWidth - 48);
    const top = Math.min(Math.max(0, drag.top + dy), innerHeight - 48);
    host.style.inset = `${top}px auto auto ${left}px`;
  };
  button.onpointerup = button.onpointercancel = () => (drag = null);
  button.onclick = (ev) => {
    ev.stopPropagation();
    if (!ev.isTrusted || !control || !isIntact(host)) return;
    if (moved) return (moved = false);
    toBackground({ type: "control", sid: control.sid, action: control.paused ? "play" : "pause" });
  };
  button.onkeydown = (ev) => {
    if (ev.key === "Enter" || ev.key === " ") ev.stopPropagation(); // горячие клавиши сайта
    moved = false;
  };
  document.documentElement.append(host);
  host.showPopover();
  return { host, button, path, sid: null, paused: false };
}

// послать сообщение своему же bridge (в MAIN-world этой вкладки)
function toBridge(payload) {
  window.postMessage({ tabAudioShare: PROTOCOL, dir: "to-page", payload }, "*");
}
