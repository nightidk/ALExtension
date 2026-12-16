const api = globalThis.browser ?? chrome;

function videoId(url) {
  if (!url) return;
  const { protocol, hostname, pathname, searchParams } = new URL(url);
  if (protocol !== "https:" || !/^(?:www\.|m\.)?youtube\.com$/.test(hostname)) return;
  const id = pathname === "/watch" ? searchParams.get("v") : pathname.match(/^\/(?:shorts|live)\/([\w-]+)/)?.[1];
  if (id && /^[\w-]{11}$/.test(id)) return id;
}

function bindControls(root, id, tabId) {
  let port;
  const select = root.querySelector("select");
  const button = root.querySelector("#download");
  const label = root.querySelector("#label");
  const note = root.querySelector("#note");
  const format = root.querySelector("#format");
  const quality = root.querySelector("#quality");
  const choices = ["2160", "1440", "1080", "720", "480", "360", "audio"];
  for (const q of choices) {
    select.add(new Option(q === "audio" ? "Только звук · M4A" : "MP4 до " + q + "p", q));
  }
  function choose(q) {
    select.value = choices.includes(q) ? q : "1080";
    const audio = select.value === "audio";
    if (format) format.textContent = audio ? "M4A" : "MP4";
    quality.textContent = audio ? (format ? "Только звук" : "M4A") : select.value + "p";
    select.title = select.selectedOptions[0].text;
  }
  choose("1080");
  api.storage.local.get("quality").then(saved => {
    if (!button.disabled) choose(saved.quality);
  });
  function changed(changes, area) {
    if (area === "local" && changes.quality && !button.disabled) choose(changes.quality.newValue);
  }
  api.storage.onChanged.addListener(changed);
  select.onchange = () => {
    choose(select.value);
    api.storage.local.set({ quality: select.value });
    label.textContent = "Скачать";
    note.textContent = "";
  };
  function render({ state, percent, quality, message, file, attempt }) {
    const progress = percent == null ? "…" : " " + percent + "%";
    const busy = !["done", "error", "cancelled"].includes(state);
    if (busy && quality) choose(quality);
    button.disabled = select.disabled = busy;
    label.textContent = {
      preparing: "Подготовка…", retrying: "Ожидание…", video: "Загрузка" + progress, audio: "Звук" + progress,
      saving: "Сохранение…", done: "Скачать ещё", error: "Повторить", cancelled: "Скачать"
    }[state];
    note.textContent = message || (file ? "Сохранено · " + file : "");
    if (attempt > 1 && (state === "error" || state === "done")) {
      note.textContent += " · Попыток: " + attempt;
    }
    note.dataset.state = state;
  }
  function connect() {
    const next = api.runtime.connect({ name: id });
    next.onMessage.addListener(data => {
      if (port === next) render(data);
    });
    next.onDisconnect.addListener(() => {
      void api.runtime?.lastError;
      if (port !== next) return;
      port = null;
      if (button.disabled) render({ state: "error", message: "Связь с расширением прервана. Нажмите «Повторить»." });
    });
    return next;
  }
  port = connect();
  button.onclick = event => {
    if (!event.isTrusted) return;
    render({ state: "preparing" });
    // MV3 may have suspended the background worker while the tab stayed open.
    try {
      port?.disconnect();
      port = connect();
      port.postMessage({ quality: select.value, tabId });
    } catch {
      render({ state: "error", message: "Обновите вкладку, чтобы подключить AniLoad." });
    }
  };
  return () => {
    api.storage.onChanged.removeListener(changed);
    port?.disconnect();
  };
}
