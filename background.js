// Tab Audio Share — background.
// Собирает список вкладок с играющим медиа, кормит оверлей-пикер на вызывающей
// вкладке, по выбору поднимает WebRTC-луп источник -> вызывающая вкладка и релеит
// SDP/ICE. Не привязан к какому-либо сайту.

let session = null; // { sourceTabId, callerTabId }

browser.runtime.onMessage.addListener(async (msg, sender) => {
  const tabId = sender.tab && sender.tab.id;
  if (!msg) return;

  // Сайт (через переопределённый getDisplayMedia) или иконка попросили пикер
  if (msg.type === "open-picker") {
    const list = await collectMediaTabs(tabId);
    console.log("[TAS bg] open-picker от tab", tabId, "нашёл вкладок с медиа:", list.length);
    browser.tabs
      .sendMessage(tabId, { type: "picker-list", tabs: list, requestId: msg.requestId })
      .catch((e) => console.warn("[TAS bg] picker-list не доставлен:", e));
    return;
  }

  // Пользователь выбрал вкладку-источник в пикере
  if (msg.type === "pick") {
    session = { sourceTabId: msg.sourceTabId, callerTabId: tabId };
    console.log("[TAS bg] pick: источник", msg.sourceTabId, "-> вызвавшая", tabId);
    await browser.tabs
      .sendMessage(session.callerTabId, { type: "init", role: "receiver", requestId: msg.requestId })
      .catch(() => {});
    await browser.tabs
      .sendMessage(session.sourceTabId, { type: "init", role: "sender" })
      .catch(() => {});
    return;
  }

  // Релей сигналинга между двумя вкладками сессии
  if (msg.type === "signal" && session) {
    if (tabId !== session.sourceTabId && tabId !== session.callerTabId) return;
    const to = tabId === session.sourceTabId ? session.callerTabId : session.sourceTabId;
    browser.tabs.sendMessage(to, msg).catch(() => {});
    return;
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

browser.tabs.onRemoved.addListener((tabId) => {
  if (session && (tabId === session.sourceTabId || tabId === session.callerTabId)) session = null;
});

// Запасной триггер: клик по иконке = открыть пикер на активной вкладке.
// Доставка потока произойдёт через событие tab-audio-share:track (см. README).
browser.action.onClicked.addListener(async (tab) => {
  const list = await collectMediaTabs(tab.id);
  browser.tabs.sendMessage(tab.id, { type: "picker-list", tabs: list }).catch(() => {});
});
