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

// session: { sid, sourceTabId, callerTabId } | null
// pickers: pickerId -> { callerTabId, requestId, windowId, offered: [tabId], tabs, callerTitle }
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
  const inSession = !!s && msg.sid === s.sid && (tabId === s.sourceTabId || tabId === s.callerTabId);

  // Сайт вызвал getDisplayMedia (content script уже проверил жест пользователя)
  if (msg.type === "open-picker") {
    return openPicker(tabId, typeof msg.requestId === "string" ? msg.requestId : null);
  }

  // Релей сигналинга только внутри текущей сессии и только между её вкладками
  if (msg.type === "signal" && inSession) {
    const to = tabId === s.sourceTabId ? s.callerTabId : s.sourceTabId;
    browser.tabs.sendMessage(to, msg).catch(() => {});
    return;
  }

  // Одна из вкладок сессии закончила раздачу (сайт остановил показ, обрыв, ошибка)
  if (msg.type === "stop" && inSession) return stopSession();
  // "pick" и любые другие типы от вкладок игнорируются.
}

// --- раздача ---

async function stopSession() {
  const s = state.session;
  if (!s) return;
  state.session = null;
  await save();
  updateBadge();
  console.log("[TAS bg] стоп раздачи", s.sid);
  for (const id of [s.sourceTabId, s.callerTabId]) {
    browser.tabs.sendMessage(id, { type: "stop", sid: s.sid }).catch(() => {});
  }
}

async function startSession(sourceTabId, callerTabId, requestId) {
  await stopSession(); // одна раздача за раз: прежнюю закрываем полностью
  const sid = crypto.randomUUID();
  state.session = { sid, sourceTabId, callerTabId };
  await save();
  updateBadge();
  console.log("[TAS bg] pick: источник", sourceTabId, "-> вызвавшая", callerTabId);
  focusTab(callerTabId);
  await browser.tabs
    .sendMessage(callerTabId, { type: "init", role: "receiver", sid, requestId })
    .catch(() => {});
  await browser.tabs.sendMessage(sourceTabId, { type: "init", role: "sender", sid }).catch(() => {});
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
    offered: tabs.map((t) => t.id),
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
    if (!p.offered.includes(msg.sourceTabId) || msg.sourceTabId === p.callerTabId) return;
    return finishPicker(msg.pickerId, "pick", msg.sourceTabId);
  }
  if (msg.type === "picker-native") return finishPicker(msg.pickerId, "native");
  if (msg.type === "picker-cancel") return finishPicker(msg.pickerId, "cancel");
}

async function finishPicker(pickerId, outcome, sourceTabId) {
  const p = state.pickers[pickerId];
  if (!p) return;
  delete state.pickers[pickerId]; // до закрытия окна, чтобы onRemoved не отменил повторно
  await save();

  if (p.windowId != null) browser.windows.remove(p.windowId).catch(() => {});

  if (outcome === "pick") return startSession(sourceTabId, p.callerTabId, p.requestId);
  if (!p.requestId) return; // ручной запуск с иконки: отвечать сайту не на что
  const type = outcome === "native" ? "use-native" : "cancel";
  if (type === "use-native") focusTab(p.callerTabId);
  browser.tabs.sendMessage(p.callerTabId, { type, requestId: p.requestId }).catch(() => {});
}

// Закрыли окно пикера крестиком = отмена.
browser.windows.onRemoved.addListener(async (windowId) => {
  await ready;
  for (const [id, p] of Object.entries(state.pickers)) {
    if (p.windowId === windowId) await finishPicker(id, "cancel");
  }
});

// Опрашиваем все вкладки: у кого играет <video>/<audio>.
async function collectMediaTabs(excludeTabId) {
  const tabs = await browser.tabs.query({});
  const probes = await Promise.allSettled(
    tabs
      .filter((t) => t.id !== excludeTabId && /^https?:/.test(t.url || ""))
      .map(async (t) => {
        const res = await browser.tabs.sendMessage(t.id, { type: "probe-media" });
        return res && res.playing
          ? { id: t.id, title: t.title || t.url, favIconUrl: t.favIconUrl, count: res.count }
          : null;
      })
  );
  return probes.filter((p) => p.status === "fulfilled" && p.value).map((p) => p.value);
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
