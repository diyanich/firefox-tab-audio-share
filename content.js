// Tab Audio Share — content script (isolated world), на всех вкладках.
// - вбрасывает bridge.js в MAIN-world (там переопределяется getDisplayMedia)
// - проксирует сигналинг bridge <-> background
// - отвечает на probe-media
// - рисует оверлей-пикер вкладок

// --- inject bridge как можно раньше (document_start), чтобы успеть до вызова getDisplayMedia ---
(function injectBridge() {
  const s = document.createElement("script");
  s.src = browser.runtime.getURL("bridge.js");
  s.onload = () => s.remove();
  (document.head || document.documentElement).appendChild(s);
})();

// --- messaging background -> ... ---
browser.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "probe-media") {
    const els = [...document.querySelectorAll("video, audio")].filter(
      (e) => !e.paused && !e.ended && e.readyState >= 2
    );
    return Promise.resolve({ playing: els.length > 0, count: els.length });
  }
  if (msg && msg.type === "picker-list") {
    renderPicker(msg.tabs, msg.requestId);
    return;
  }
  // init/signal -> в MAIN-world bridge
  window.postMessage({ __tabAudioShare: true, dir: "to-page", payload: msg }, "*");
});

// bridge (page) -> background
window.addEventListener("message", (ev) => {
  if (ev.source !== window) return;
  const d = ev.data;
  if (!d || !d.__tabAudioShare || d.dir !== "to-bg") return;
  // bridge живёт в MAIN-world без browser.i18n — локализованный alert показываем отсюда
  if (d.payload && d.payload.type === "alert") {
    alert(t_(d.payload.key));
    return;
  }
  browser.runtime.sendMessage(d.payload).catch(() => {});
});

const t_ = (key) => browser.i18n.getMessage(key) || key;

// послать сообщение своему же bridge (в MAIN-world этой вкладки)
function toBridge(payload) {
  window.postMessage({ __tabAudioShare: true, dir: "to-page", payload }, "*");
}

// --- оверлей-пикер ---
function renderPicker(tabs, requestId) {
  console.log("[TAS] рисую пикер, вкладок:", tabs.length, "requestId:", requestId);
  document.getElementById("tab-audio-share-picker")?.remove();
  const isGDM = !!requestId; // вызвано через перехват getDisplayMedia

  const wrap = document.createElement("div");
  wrap.id = "tab-audio-share-picker";
  wrap.setAttribute(
    "style",
    "position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);" +
      "display:flex;align-items:center;justify-content:center;font:14px system-ui,sans-serif;"
  );

  const panel = document.createElement("div");
  panel.setAttribute(
    "style",
    "background:#1c1c22;color:#eee;border-radius:12px;padding:16px;min-width:340px;" +
      "max-width:90vw;max-height:80vh;overflow:auto;box-shadow:0 10px 40px rgba(0,0,0,.5);"
  );

  const title = document.createElement("div");
  title.textContent = t_("actionTitle");
  title.setAttribute("style", "font-weight:600;margin-bottom:4px;");
  panel.appendChild(title);

  const sub = document.createElement("div");
  sub.textContent = t_("pickerSubtitle");
  sub.setAttribute("style", "opacity:.6;margin-bottom:12px;font-size:12px;");
  panel.appendChild(sub);

  if (!tabs.length) {
    const empty = document.createElement("div");
    empty.textContent = t_("pickerEmpty");
    empty.setAttribute("style", "opacity:.7;margin-bottom:12px;");
    panel.appendChild(empty);
  }

  tabs.forEach((t) => {
    const row = document.createElement("button");
    row.setAttribute(
      "style",
      "display:flex;align-items:center;gap:10px;width:100%;text-align:left;cursor:pointer;" +
        "background:#2a2a33;border:0;color:#eee;border-radius:8px;padding:10px;margin-bottom:8px;"
    );
    row.onmouseenter = () => (row.style.background = "#34343f");
    row.onmouseleave = () => (row.style.background = "#2a2a33");
    if (t.favIconUrl) {
      const img = document.createElement("img");
      img.src = t.favIconUrl;
      img.setAttribute("style", "width:18px;height:18px;flex:0 0 auto;");
      row.appendChild(img);
    }
    const label = document.createElement("span");
    label.textContent = t.title;
    label.setAttribute("style", "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;");
    row.appendChild(label);
    row.onclick = () => {
      wrap.remove();
      browser.runtime.sendMessage({ type: "pick", sourceTabId: t.id, requestId }).catch(() => {});
    };
    panel.appendChild(row);
  });

  const footer = document.createElement("div");
  footer.setAttribute("style", "display:flex;gap:8px;margin-top:6px;");

  if (isGDM) {
    const native = document.createElement("button");
    native.textContent = t_("pickerNative");
    native.setAttribute(
      "style",
      "flex:1;background:#3a3a46;border:0;color:#eee;border-radius:8px;padding:9px;cursor:pointer;"
    );
    native.onclick = () => {
      wrap.remove();
      toBridge({ type: "use-native", requestId });
    };
    footer.appendChild(native);
  }

  const cancel = document.createElement("button");
  cancel.textContent = t_("pickerCancel");
  cancel.setAttribute(
    "style",
    "background:transparent;border:1px solid #555;color:#bbb;border-radius:8px;padding:9px 14px;cursor:pointer;"
  );
  cancel.onclick = () => {
    wrap.remove();
    if (isGDM) toBridge({ type: "cancel", requestId });
  };
  footer.appendChild(cancel);
  panel.appendChild(footer);

  wrap.appendChild(panel);
  wrap.addEventListener("click", (e) => {
    if (e.target === wrap) {
      wrap.remove();
      if (isGDM) toBridge({ type: "cancel", requestId });
    }
  });
  document.documentElement.appendChild(wrap);
}
