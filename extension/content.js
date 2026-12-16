function metadata() {
  const shorts = location.pathname.startsWith("/shorts/");
  const scope = shorts ? document.querySelector("ytd-reel-video-renderer[is-active]") : document;
  const seconds = Math.floor(scope?.querySelector("video")?.duration);
  const clock = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) clock.unshift(Math.floor(seconds / 3600));
  const read = selector => scope?.querySelector(selector)?.textContent.trim();
  return {
    title: read(shorts ? "h2" : "ytd-watch-metadata h1, #above-the-fold h1"),
    channel: shorts ? read("#channel-name, .ytReelChannelBarViewModelChannelName")
      : read("#owner #channel-name a") || read("#owner #channel-name"),
    duration: Number.isFinite(seconds) && seconds > 0
      ? clock.map((n, i) => String(n).padStart(i ? 2 : 1, "0")).join(":") : ""
  };
}

api.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.id !== videoId(location.href)) return;
  if (message.action === "streams") {
    getStreams(message.id, message.quality, message.renew).then(reply, () =>
      reply({ error: "Нет ответа от YouTube. Проверьте соединение и повторите." }));
    return true;
  }
  reply(metadata());
});

function mount(container, id) {
  const host = document.createElement("div");
  host.id = "aniload";
  const shadow = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; display: block; margin: 8px 0; font: 600 14px/1.3 "Segoe UI", sans-serif; color: white; }
    div, button, label { display: flex; align-items: center; }
    div { width: fit-content; background: #d8143f; border-radius: 20px; }
    button, select { font: inherit; color: inherit; cursor: pointer; border: 0; }
    button, label { gap: 8px; padding: 0 16px; height: 36px; border-radius: 20px 0 0 20px; background: transparent; }
    button:hover, label:hover { background: #ffffff19; }
    button:disabled, select:disabled { cursor: progress; }
    label { position: relative; border-radius: 0 20px 20px 0; padding-left: 12px; }
    label::before { content: ""; height: 18px; border-left: 1px solid #fff7; margin-left: -12px; }
    label::after { content: ""; width: 6px; height: 6px; transform: rotate(45deg); border: solid white; border-width: 0 2px 2px 0; margin-top: -3px; }
    select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; color: black; }
    label:focus-within, button:focus-visible { outline: 2px solid #ff7690; outline-offset: 2px; }
    #note:not(:empty) { display: block; margin-top: 6px; color: var(--yt-spec-text-primary, #888); overflow-wrap: anywhere; }
  `;
  const row = document.createElement("div");
  const button = document.createElement("button");
  button.id = "download";
  button.type = "button";
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("viewBox", "0 0 64 64");
  icon.setAttribute("width", "21");
  icon.setAttribute("height", "21");
  const path = document.createElementNS(icon.namespaceURI, "path");
  path.setAttribute("fill", "white");
  path.setAttribute("fill-rule", "evenodd");
  path.setAttribute("d", "M6 7Q6 3 10 5L23 16Q32 14 41 16L54 5Q58 3 58 7L59 26C72 57 51 59 32 59S-8 57 5 26ZM26 24H38V38H48L32 54L16 38H26Z");
  icon.append(path);
  const label = document.createElement("span");
  label.id = "label";
  label.textContent = "Скачать";
  button.append(icon, label);
  const picker = document.createElement("label");
  const quality = document.createElement("span");
  quality.id = "quality";
  const select = document.createElement("select");
  select.setAttribute("aria-label", "Формат и максимальное качество");
  picker.append(quality, select);
  const note = document.createElement("span");
  note.id = "note";
  note.setAttribute("role", "status");
  row.append(button, picker);
  shadow.append(style, row, note);
  container.after(host);
  const release = bindControls(shadow, id);
  return { id, host, remove() { release(); host.remove(); } };
}

let current;
function refresh() {
  if (!api.runtime?.id) {
    clearInterval(timer);
    document.removeEventListener("yt-navigate-finish", refresh);
    current?.host.remove();
    return;
  }
  const id = location.pathname === "/watch" && videoId(location.href);
  const title = id && document.querySelector("ytd-watch-metadata #title, #above-the-fold #title, #info-contents #container");
  if (current && (id !== current.id || !current.host.isConnected || current.host.previousElementSibling !== title)) {
    current.remove();
    current = null;
  }
  if (title && !current) current = mount(title, id);
}
const timer = setInterval(refresh, 1200);
document.addEventListener("yt-navigate-finish", refresh);
refresh();
