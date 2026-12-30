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

// Участник: { tabId, frameId, doc }. doc — метка документа из content.js: если вкладка ушла на
//   другую страницу, новая не получит ни потока, ни сигналинга и ничего не сможет прислать.
// session: { sid, source, caller } | null
//   Источник может быть во вложенном фрейме (встроенный плеер), вызывающая — всегда верхний.
// pickers: pickerId -> { caller, requestId, windowId, tabs: [{ id, title, …, source }], callerTitle }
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
  const is = (p) => tabId === p.tabId && sender.frameId === p.frameId && msg.doc === p.doc;
  const isSource = !!s && is(s.source);
  const isCaller = !!s && is(s.caller);
  const inSession = !!s && msg.sid === s.sid && (isSource || isCaller);

  // Сайт вызвал getDisplayMedia (content script уже проверил жест пользователя)
  // Только верхний фрейм: иначе встроенный фрейм обошёл бы запрет display-capture.
  if (msg.type === "open-picker") {
    if (sender.frameId !== 0 || typeof msg.doc !== "string") return;
    const caller = { tabId, frameId: 0, doc: msg.doc, origin: sender.origin };
    return openPicker(caller, typeof msg.requestId === "string" ? msg.requestId : null);
  }

  // Релей сигналинга только внутри текущей сессии и только между её вкладками
  if (msg.type === "signal" && inSession) {
    const signal = cleanSignal(msg, isSource ? "offer" : "answer");
    if (signal) sendTo(isSource ? s.caller : s.source, signal);
    return;
  }

  // «Окно + звук»: окно выбрано, только теперь включаем источник звука. До этого, в том числе
  // после «Отмена» на втором шаге, сайт не получает ничего.
  if (msg.type === "ready" && inSession && isCaller && s.mode === "window" && !s.started) {
    s.started = true;
    return save().then(() => startSource(s));
  }

  // Кнопка «пауза» на странице звонка (её рисует и нажатие принимает content.js, не сайт)
  if (msg.type === "control" && inSession && isCaller) {
    if (msg.action === "play" || msg.action === "pause") {
      sendTo(s.source, { type: "control", sid: s.sid, action: msg.action });
    }
    return;
  }
  if (msg.type === "player" && inSession && isSource) {
    sendTo(s.caller, { type: "player", sid: s.sid, paused: msg.paused === true });
    return;
  }

  // Вложенный фрейм может не иметь права на alert — показывает верхний фрейм той же вкладки
  if (msg.type === "alert" && inSession && isSource) {
    getTopDoc(tabId).then((top) => top && sendTo(top, { type: "alert", key: msg.key }));
    return;
  }

  // Одна из вкладок сессии закончила раздачу (сайт остановил показ, обрыв, ошибка)
  // Исчез только источник звука — выбранное в Firefox окно продолжает показываться.
  if (msg.type === "stop" && inSession) return stopSession(isSource);
  // "pick" и любые другие типы от вкладок игнорируются.
}

// true — сообщение принял именно тот документ. Всегда с явным frameId: без него сообщение
// получили бы все фреймы вкладки.
function sendTo(p, msg) {
  return browser.tabs.sendMessage(p.tabId, { ...msg, doc: p.doc }, { frameId: p.frameId }).then(
    (r) => r === true,
    () => false
  );
}

async function getTopDoc(tabId) {
  const r = await browser.tabs
    .sendMessage(tabId, { type: "get-doc" }, { frameId: 0 })
    .catch(() => null);
  return r && typeof r.doc === "string" ? { tabId, frameId: 0, doc: r.doc, origin: r.origin } : null;
}

// Сигналинг приходит от страницы, а уходит на страницу другого сайта: пропускаем только
// известные поля известных типов, чтобы через расширение нельзя было передать ничего другого.
//
// У сайта с доступом к микрофону Firefox не прячет настоящие адреса компьютера в сети. Странице-
// источнику их не отдаём (sdpType "answer"): она отвечает на проверки, пришедшие от вызывающей.
const HIDDEN_ADDRESS = /^candidate:\S+ \d+ \S+ \d+ [\w-]+\.local /i;

function hideAddresses(sdp) {
  return sdp
    .split(/\r?\n/)
    .filter((l) => !l.startsWith("a=candidate:") || HIDDEN_ADDRESS.test(l.slice(2)))
    .filter((l) => !/^a=rtcp:\d+ IN /.test(l))
    .map((l) => (l.startsWith("c=") ? "c=IN IP4 0.0.0.0" : l))
    .join("\r\n");
}

function cleanSignal(msg, sdpType) {
  const base = { type: "signal", sid: msg.sid, kind: msg.kind };
  if (msg.kind === "sdp") {
    const d = msg.sdp;
    if (!d || d.type !== sdpType || typeof d.sdp !== "string" || !d.sdp.startsWith("v=0")) return null;
    return { ...base, sdp: { type: d.type, sdp: sdpType === "answer" ? hideAddresses(d.sdp) : d.sdp } };
  }
  if (msg.kind === "ice") {
    const c = msg.candidate;
    if (!c || typeof c.candidate !== "string" || !/^(candidate:|$)/.test(c.candidate)) return null;
    if (sdpType === "answer" && c.candidate && !HIDDEN_ADDRESS.test(c.candidate)) return null;
    const candidate = { candidate: c.candidate };
    if (typeof c.sdpMid === "string") candidate.sdpMid = c.sdpMid;
    if (Number.isInteger(c.sdpMLineIndex)) candidate.sdpMLineIndex = c.sdpMLineIndex;
    if (typeof c.usernameFragment === "string") candidate.usernameFragment = c.usernameFragment;
    return { ...base, candidate };
  }
  return null;
}

// --- раздача ---

// keepWindow — не гасить картинку окна, если раздавали «окно + звук вкладки».
async function stopSession(keepWindow = false) {
  const s = state.session;
  if (!s) return;
  state.session = null;
  await save();
  updateBadge();
  console.log("[TAS bg] стоп раздачи", s.sid);
  const stop = { type: "stop", sid: s.sid, keepWindow };
  sendTo(s.source, stop);
  sendTo(s.caller, stop);
}

// mode: "tab" — видео и звук вкладки; "window" — звук вкладки, а картинку вызывающая страница
// берёт из родного окна Firefox.
async function startSession(source, caller, requestId, mode) {
  await stopSession(); // одна раздача за раз: прежнюю закрываем полностью
  const sid = crypto.randomUUID();
  const s = (state.session = { sid, source, caller, mode, started: mode !== "window" });
  await save();
  updateBadge();
  console.log("[TAS bg] pick: источник", source.tabId, "фрейм", source.frameId, "-> вызвавшая", caller.tabId);
  focusTab(caller.tabId);
  // Страница сменилась, пока был открыт пикер.
  if (!(await sendTo(caller, { type: "init", role: "receiver", sid, requestId, mode }))) {
    if (isCurrent(s)) await stopSession();
    return;
  }
  if (mode !== "window") await startSource(s);
}

const isCurrent = (s) => !!state.session && state.session.sid === s.sid;

async function startSource(s) {
  if (!isCurrent(s)) return; // успели остановить
  const ok = await sendTo(s.source, { type: "init", role: "sender", sid: s.sid, mode: s.mode });
  // Плеер исчез, пока был открыт пикер.
  if (!ok && isCurrent(s)) await stopSession();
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

const opening = new Set(); // вкладки, для которых пикер прямо сейчас открывается

// Один клик — один пикер, даже если сайт вызвал getDisplayMedia много раз подряд.
async function openPicker(caller, requestId) {
  if (opening.has(caller.tabId)) {
    if (requestId) sendTo(caller, { type: "cancel", requestId });
    return;
  }
  opening.add(caller.tabId);
  try {
    await createPicker(caller, requestId);
  } finally {
    opening.delete(caller.tabId);
  }
}

async function createPicker(caller, requestId) {
  const callerTabId = caller.tabId;
  // Не плодим окна: прежний пикер этой вкладки закрываем как отменённый.
  for (const [id, p] of Object.entries(state.pickers)) {
    if (p.caller.tabId === callerTabId) await finishPicker(id, "cancel");
  }

  const [tabs, tab] = await Promise.all([
    collectMediaTabs(callerTabId),
    browser.tabs.get(callerTabId).catch(() => null),
  ]);
  const pickerId = crypto.randomUUID();
  const entry = {
    caller,
    requestId,
    windowId: null,
    tabs,
    callerHost: hostOf(caller.origin),
    callerTitle: (tab && tab.title) || "",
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

// Заголовок страница пишет себе сама и может назваться чем угодно, поэтому показываем адрес.
// Берём origin документа, а не url вкладки: у blob: и about:blank адреса в url нет.
function hostOf(origin) {
  try {
    return new URL(origin).host;
  } catch (e) {
    return "";
  }
}

function handlePickerPage(msg) {
  const p = state.pickers[msg.pickerId];
  if (!p) return null;

  if (msg.type === "picker-get") {
    const tabs = p.tabs.map(({ id, title, host, favIconUrl }) => ({ id, title, host, favIconUrl }));
    return { tabs, callerHost: p.callerHost, callerTitle: p.callerTitle, isGDM: !!p.requestId };
  }
  if (msg.type === "pick") {
    // Только из того, что реально показали пользователю, и не саму вызывающую вкладку.
    const tab = p.tabs.find((t) => t.id === msg.sourceTabId);
    if (!tab || tab.id === p.caller.tabId) return;
    // «окно + звук» возможно только как ответ на getDisplayMedia сайта.
    const mode = msg.mode === "window" && p.requestId ? "window" : "tab";
    return finishPicker(msg.pickerId, "pick", tab.source, mode);
  }
  if (msg.type === "picker-native") return finishPicker(msg.pickerId, "native");
  if (msg.type === "picker-cancel") return finishPicker(msg.pickerId, "cancel");
}

async function finishPicker(pickerId, outcome, source, mode) {
  const p = state.pickers[pickerId];
  if (!p) return;
  delete state.pickers[pickerId]; // до закрытия окна, чтобы onRemoved не отменил повторно
  await save();

  if (p.windowId != null) browser.windows.remove(p.windowId).catch(() => {});

  if (outcome === "pick") return startSession(source, p.caller, p.requestId, mode);
  if (!p.requestId) return; // ручной запуск с иконки: отвечать сайту не на что
  const type = outcome === "native" ? "use-native" : "cancel";
  if (type === "use-native") focusTab(p.caller.tabId);
  sendTo(p.caller, { type, requestId: p.requestId });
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
        return (
          best && {
            id: t.id,
            title: t.title || t.url,
            host: hostOf(t.url),
            favIconUrl: t.favIconUrl,
            audible: best.audible,
            source: { tabId: t.id, frameId: best.frameId, doc: best.doc },
          }
        );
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
  if (s && (tabId === s.source.tabId || tabId === s.caller.tabId)) await stopSession(true);
  for (const [id, p] of Object.entries(state.pickers)) {
    if (p.caller.tabId === tabId) await finishPicker(id, "cancel");
  }
});

// Клик по иконке: идёт раздача -> остановить её; иначе пикер для активной вкладки
// (сам клик — жест). Доставка потока — событием tab-audio-share:track (см. README).
browser.action.onClicked.addListener(async (tab) => {
  await ready;
  if (state.session) return stopSession();
  const caller = tab && tab.id != null && (await getTopDoc(tab.id));
  if (caller) openPicker(caller, null);
});
