// Tab Audio Share — пикер вкладок. Отдельная страница расширения в своём окне:
// сайт не видит её содержимое (заголовки/иконки других вкладок) и не может по ней кликнуть.

const pickerId = new URLSearchParams(location.search).get("id");
const t_ = (key, subs) => browser.i18n.getMessage(key, subs) || key;
const send = (msg) => browser.runtime.sendMessage({ ...msg, pickerId });

document.querySelectorAll("[data-i18n]").forEach((el) => {
  el.textContent = t_(el.dataset.i18n);
});

document.getElementById("cancel").onclick = () => send({ type: "picker-cancel" });
document.getElementById("native").onclick = () => send({ type: "picker-native" });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") send({ type: "picker-cancel" });
});

(async () => {
  const data = await send({ type: "picker-get" }).catch(() => null);
  if (!data) return window.close(); // пикер уже неактуален

  if (data.callerTitle) {
    document.getElementById("target").textContent = t_("pickerTarget", [data.callerTitle]);
  }
  document.getElementById("native").hidden = !data.isGDM;

  const list = document.getElementById("list");
  if (!data.tabs.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = t_("pickerEmpty");
    list.appendChild(empty);
  }
  for (const tab of data.tabs) {
    const row = document.createElement("button");
    row.className = "row";
    if (tab.favIconUrl && /^(https?|data):/.test(tab.favIconUrl)) {
      const img = document.createElement("img");
      img.src = tab.favIconUrl;
      img.alt = "";
      row.appendChild(img);
    }
    const label = document.createElement("span");
    label.textContent = tab.title;
    row.appendChild(label);
    row.onclick = () => send({ type: "pick", sourceTabId: tab.id });
    list.appendChild(row);
  }
  list.querySelector(".row")?.focus();
})();
