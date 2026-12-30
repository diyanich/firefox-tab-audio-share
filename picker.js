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

  // Окно открывается по клику на сайте и может оказаться прямо под курсором: первые мгновения
  // не принимаем выбор, иначе двойной клик сам включил бы показ. По той же причине фокус
  // стоит на «Отмена», а не на вкладке: случайный Enter ничего не раздаёт.
  const guarded = [document.getElementById("native")];
  const list = document.getElementById("list");
  if (!data.tabs.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = t_("pickerEmpty");
    list.appendChild(empty);
  }
  for (const tab of data.tabs) {
    const row = document.createElement("div");
    row.className = "row";
    const name = document.createElement("div");
    name.className = "name";
    row.appendChild(name);
    // Только встроенные иконки: по сети расширение не ходит никуда.
    if (tab.favIconUrl && tab.favIconUrl.startsWith("data:")) {
      const img = document.createElement("img");
      img.src = tab.favIconUrl;
      img.alt = "";
      name.appendChild(img);
    }
    const label = document.createElement("span");
    label.textContent = tab.title;
    name.appendChild(label);
    const actions = document.createElement("div");
    actions.className = "actions";
    row.appendChild(actions);
    const add = (cls, key, mode) => {
      const b = document.createElement("button");
      b.className = cls;
      b.textContent = t_(key);
      b.setAttribute("aria-label", `${tab.title}: ${t_(key)}`);
      b.onclick = () => send({ type: "pick", sourceTabId: tab.id, mode });
      guarded.push(b);
      actions.appendChild(b);
    };
    add("video", "pickerVideo", "tab");
    if (data.isGDM) add("window", "pickerWindow", "window");
    list.appendChild(row);
  }
  guarded.forEach((el) => (el.disabled = true));
  setTimeout(() => guarded.forEach((el) => (el.disabled = false)), 700);
  document.getElementById("cancel").focus();
})();
