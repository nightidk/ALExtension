const find = selector => document.querySelector(selector);

find("#folder").onclick = async () => {
  try {
    await api.downloads.showDefaultFolder();
  } catch {
    find("#note").textContent = "Откройте список загрузок браузера.";
    find("#note").dataset.state = "error";
  }
};

async function showVideo() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const id = videoId(tab?.url);
  if (!id) {
    find("section").hidden = false;
    return;
  }
  const image = find("#thumbnail");
  image.onerror = () => { image.hidden = true; };
  image.src = "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg";
  const title = find("h1");
  title.title = title.textContent = tab.title?.replace(/ - YouTube$/, "") || "Видео YouTube";
  bindControls(find("body"), id, tab.id);
  find("main").hidden = false;
  try {
    const meta = await api.tabs.sendMessage(tab.id, { id });
    if (meta.title) title.title = title.textContent = meta.title;
    find("#channel").textContent = meta.channel || "";
    find("#duration").textContent = meta.duration || "";
  } catch {
    // Уже открытые вкладки получат контент-скрипт после перезагрузки.
  }
}
showVideo();
