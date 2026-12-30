// Tab Audio Share — background.
// Собирает список вкладок с играющим медиа, открывает пикер в отдельном окне
// расширения, по выбору пользователя поднимает WebRTC-луп источник -> вызывающая
// вкладка и релеит SDP/ICE. Пока идёт раздача — значок на иконке, клик по иконке её
// останавливает. Не привязан к какому-либо сайту.
//
// Безопасность: страница видит и может подделать всё, что идёт через её DOM и
// window.postMessage (а значит и всё, что content script пересылает от неё).
// Поэтому выбор источника ("pick" и т.п.) принимается ТОЛЬКО от нашей страницы
// picker.html, которую сайт не может ни прочитать, ни кликнуть.
//
// MV3 background в Firefox выгружается при простое, поэтому состояние живёт в
// storage.session (переживает выгрузку, очищается при перезапуске браузера).

const PICKER_URL = browser.runtime.getURL("picker.html");

// session: { sid, sourceTabId, sourceFrameId, callerTabId } | null
//   Источник может быть во вложенном фрейме (встроенный плеер), вызывающая — всегда верхний.
// pickers: pickerId -> { callerTabId, requestId, windowId, tabs: [{ id, frameId, … }], callerTitle }
let state = { session: null, pickers: {} };
const ready = browser.storage.session
  .get("state")
  .then((r) => {
    if (r && r.state) state = r.state;
  })
  .catch(() => {})
  .then(updateBadge);
const save = () => browser.storage.session.set({ state }).catch(() => {});

// У content script sender.url — адрес сайта; moz-extension://…/picker.html бывает только
// у нашей страницы (она НЕ в web_accessible_resources, сайт не может её встроить).
const isPickerPage = (sender) =>
  sender.id === browser.runtime.id &&
  typeof sender.url === "string" &&
  sender.url.startsWith(PICKER_URL);

browser.runtime.onMessage.addListener((msg, sender) => {
  if (!msg || typeof msg !== "object") return;
  return ready.then(() => route(msg, sender));
});

function route(msg, sender) {
  if (isPickerPage(sender)) return handlePickerPage(msg);

  // Всё остальное — от content script вкладки, т.е. потенциально от самой страницы.
  const tabId = sender.tab && sender.tab.id;
  if (tabId == null) return;
  const s = state.session;
  const frameId = sender.frameId;
  const isSource = !!s && tabId === s.sourceTabId && frameId === s.sourceFrameId;
  const isCaller = !!s && tabId === s.callerTabId && frameId === 0;
  const inSession = !!s && msg.sid === s.sid && (isSource || isCaller);

  // Сайт вызвал getDisplayMedia (content script уже проверил жест пользователя)
  // Только верхний фрейм: иначе встроенный фрейм обошёл бы запрет display-capture.
  if (msg.type === "open-picker") {
    if (frameId !== 0) return;
    return openPicker(tabId, typeof msg.requestId === "string" ? msg.requestId : null);
  }

  // Релей сигналинга только внутри текущей сессии и только между её вкладками
  if (msg.type === "signal" && inSession) {
    if (isSource) sendToFrame(s.callerTabId, 0, msg);
    else sendToFrame(s.sourceTabId, s.sourceFrameId, msg);
    return;
  }

  // Вложенный фрейм может не иметь права на alert — показывает верхний фрейм той же вкладки
  if (msg.type === "alert" && inSession && isSource) {
    sendToFrame(tabId, 0, { type: "alert", key: msg.key });
    return;
  }

  // Одна из вкладок сессии закончила раздачу (сайт остановил показ, обрыв, ошибка)
  if (msg.type === "stop" && inSession) return stopSession();
  // "pick" и любые другие типы от вкладок игнорируются.
}

// Всегда с явным frameId: без него сообщение получили бы все фреймы вкладки.
function sendToFrame(tabId, frameId, msg) {
  return browser.tabs.sendMessage(tabId, msg, { frameId }).then(
    () => true,
    () => false
  );
}

// --- раздача ---

async function stopSession() {
  const s = state.session;
  if (!s) return;
  state.session = null;
  await save();
  updateBadge();
  console.log("[TAS bg] стоп раздачи", s.sid);
  const stop = { type: "stop", sid: s.sid };
  sendToFrame(s.sourceTabId, s.sourceFrameId, stop);
  sendToFrame(s.callerTabId, 0, stop);
}

async function startSession(source, callerTabId, requestId) {
  await stopSession(); // одна раздача за раз: прежнюю закрываем полностью
  const sid = crypto.randomUUID();
  state.session = { sid, sourceTabId: source.id, sourceFrameId: source.frameId, callerTabId };
  await save();
  updateBadge();
  console.log("[TAS bg] pick: источник", source.id, "фрейм", source.frameId, "-> вызвавшая", callerTabId);
  focusTab(callerTabId);
  await sendToFrame(callerTabId, 0, { type: "init", role: "receiver", sid, requestId });
  const ok = await sendToFrame(source.id, source.frameId, { type: "init", role: "sender", sid });
  // Плеер успел исчезнуть, пока был открыт пикер: не ждём таймаута.
  if (!ok && state.session && state.session.sid === sid) await stopSession();
}

function updateBadge() {
  const on = !!state.session;
  browser.action.setBadgeText({ text: on ? "ON" : "" }).catch(() => {});
  browser.action.setBadgeBackgroundColor({ color: "#d22" }).catch(() => {});
  browser.action
    .setTitle({ title: browser.i18n.getMessage(on ? "actionStop" : "actionTitle") })
    .catch(() => {});
}

function focusTab(tabId) {
  browser.tabs
    .update(tabId, { active: true })
    .then((t) => t && browser.windows.update(t.windowId, { focused: true }))
    .catch(() => {});
}

// --- пикер в отдельном окне расширения ---

async function openPicker(callerTabId, requestId) {
  // Не плодим окна: прежний пикер этой вкладки закрываем как отменённый.
  for (const [id, p] of Object.entries(state.pickers)) {
    if (p.callerTabId === callerTabId) await finishPicker(id, "cancel");
  }

  const [tabs, caller] = await Promise.all([
    collectMediaTabs(callerTabId),
    browser.tabs.get(callerTabId).catch(() => null),
  ]);
  const pickerId = crypto.randomUUID();
  const entry = {
    callerTabId,
    requestId,
    windowId: null,
    tabs,
    callerTitle: caller ? caller.title || caller.url : "",
  };
  state.pickers[pickerId] = entry;
  await save();
  console.log("[TAS bg] open-picker от tab", callerTabId, "вкладок с медиа:", tabs.length);

  try {
    const win = await browser.windows.create({
      url: `${PICKER_URL}?id=${pickerId}`,
      type: "popup",
      width: 460,
      height: 520,
    });
    if (state.pickers[pickerId]) {
      state.pickers[pickerId].windowId = win.id;
      await save();
    }
  } catch (e) {
    console.warn("[TAS bg] не удалось открыть окно пикера:", e);
    await finishPicker(pickerId, "cancel");
  }
}

function handlePickerPage(msg) {
  const p = state.pickers[msg.pickerId];
  if (!p) return null;

  if (msg.type === "picker-get") {
    return { tabs: p.tabs, callerTitle: p.callerTitle, isGDM: !!p.requestId };
  }
  if (msg.type === "pick") {
    // Только из того, что реально показали пользователю, и не саму вызывающую вкладку.
    const source = p.tabs.find((t) => t.id === msg.sourceTabId);
    if (!source || source.id === p.callerTabId) return;
    return finishPicker(msg.pickerId, "pick", source);
  }
  if (msg.type === "picker-native") return finishPicker(msg.pickerId, "native");
  if (msg.type === "picker-cancel") return finishPicker(msg.pickerId, "cancel");
}

async function finishPicker(pickerId, outcome, source) {
  const p = state.pickers[pickerId];
  if (!p) return;
  delete state.pickers[pickerId]; // до закрытия окна, чтобы onRemoved не отменил повторно
  await save();

  if (p.windowId != null) browser.windows.remove(p.windowId).catch(() => {});

  if (outcome === "pick") return startSession(source, p.callerTabId, p.requestId);
  if (!p.requestId) return; // ручной запуск с иконки: отвечать сайту не на что
  const type = outcome === "native" ? "use-native" : "cancel";
  if (type === "use-native") focusTab(p.callerTabId);
  sendToFrame(p.callerTabId, 0, { type, requestId: p.requestId });
}

// Закрыли окно пикера крестиком = отмена.
browser.windows.onRemoved.addListener(async (windowId) => {
  await ready;
  for (const [id, p] of Object.entries(state.pickers)) {
    if (p.windowId === windowId) await finishPicker(id, "cancel");
  }
});

// Опрашиваем все фреймы всех вкладок: где играет <video>/<audio>.
async function collectMediaTabs(excludeTabId) {
  const tabs = await browser.tabs.query({ discarded: false });
  const found = await Promise.all(
    tabs
      .filter((t) => t.id !== excludeTabId && /^https?:/.test(t.url || ""))
      .map(async (t) => {
        const best = await probeTab(t.id);
        return best && { id: t.id, title: t.title || t.url, favIconUrl: t.favIconUrl, ...best };
      })
  );
  // Сначала вкладки со звуком: немая реклама не должна заслонять нужное.
  return found.filter(Boolean).sort((a, b) => b.audible - a.audible);
}

// Лучший фрейм вкладки: сначала со звуком, затем с самым большим видео.
async function probeTab(tabId) {
  const probe = browser.scripting
    .executeScript({
      target: { tabId, allFrames: true },
      injectImmediately: true,
      // Тот же изолированный мир, что у content.js; нет content.js — нет и bridge, фрейм не годится.
      func: () => (typeof tasProbeMedia === "function" ? tasProbeMedia() : null),
    })
    .catch(() => []);
  // Зависшая вкладка не должна задерживать пикер.
  const timeout = new Promise((r) => setTimeout(r, 1500, []));
  const frames = (await Promise.race([probe, timeout]))
    .filter((r) => r.result)
    .map((r) => ({ frameId: r.frameId, ...r.result }));
  frames.sort((a, b) => b.audible - a.audible || b.area - a.area);
  return frames[0] || null;
}

browser.tabs.onRemoved.addListener(async (tabId) => {
  await ready;
  const s = state.session;
  if (s && (tabId === s.sourceTabId || tabId === s.callerTabId)) await stopSession();
  for (const [id, p] of Object.entries(state.pickers)) {
    if (p.callerTabId === tabId) await finishPicker(id, "cancel");
  }
});

// Клик по иконке: идёт раздача -> остановить её; иначе пикер для активной вкладки
// (сам клик — жест). Доставка потока — событием tab-audio-share:track (см. README).
browser.action.onClicked.addListener(async (tab) => {
  await ready;
  if (state.session) return stopSession();
  if (tab && tab.id != null) openPicker(tab.id, null);
});
