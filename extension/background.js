const api = globalThis.browser ?? chrome;
const jobs = new Map();
const viewers = new Map();
const inWorker = typeof document === "undefined";
const retrySeconds = [2, 4, 8, 12];
let opening;

function notify(port, status) {
  try {
    port.postMessage(status);
  } catch {
    // A tab can disappear before its disconnect event reaches the worker.
    viewers.delete(port);
  }
}

function update(id, data) {
  const job = jobs.get(id);
  if (!job) return;
  job.status = { ...data, quality: job.quality, attempt: job.attempt };
  for (const [port, video] of viewers) {
    if (video === id) notify(port, job.status);
  }
  if (["done", "error", "cancelled"].includes(data.state)) {
    jobs.delete(id);
    api.storage.session.set({ [id]: job.status });
  }
}

async function openMuxer() {
  if (await api.offscreen.hasDocument()) return;
  opening ??= api.offscreen.createDocument({
    url: "mux.html", reasons: ["BLOBS"],
    justification: "Объединить видео со звуком и сохранить файл в браузере"
  }).finally(() => { opening = null; });
  await opening;
}

function progress(id, percent) {
  const job = jobs.get(id);
  if (job) update(id, { state: job.quality === "audio" ? "audio" : "video",
    percent, message: job.info });
}

api.runtime.onMessage.addListener((message, sender) => {
  if (sender.url === api.runtime.getURL("mux.html") && message.action === "progress") {
    progress(message.id, message.percent);
  }
});

function filename(title, id, resolution) {
  const clean = Array.from(title || "YouTube").slice(0, 100).join("")
    .replace(/[\x00-\x1f<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g, "_").replace(/^[. ]+/, "");
  const suffix = resolution ? resolution + "p.mp4" : "audio.m4a";
  return (clean.trim() || id) + " - " + suffix;
}

async function save(url, name) {
  let downloadId;
  // The native picker can outlive the worker's idle timeout.
  const keepAlive = inWorker && setInterval(() => api.offscreen.hasDocument(), 20000);
  try {
    downloadId = await api.downloads.download({
      url, filename: name, saveAs: true, conflictAction: "uniquify"
    });
  } catch (error) {
    if (/user.cancell?ed|cancell?ed by (the )?user/i.test(error.message)) return null;
    throw error;
  } finally {
    if (keepAlive) clearInterval(keepAlive);
  }
  // Keep the blob alive until the browser has finished copying it, including any Save As dialog.
  for (;;) {
    const [item] = await api.downloads.search({ id: downloadId });
    if (item?.state === "interrupted" && item.error === "USER_CANCELED") return null;
    if (!item || item.state === "interrupted") throw Error();
    if (item.state === "complete") return item.filename.split(/[\\/]/).pop();
    await new Promise(resolve => setTimeout(resolve, 750));
  }
}

async function download(id, quality, tabId) {
  if (jobs.has(id)) return;
  const job = { quality, attempt: 1 };
  jobs.set(id, job);
  update(id, { state: "preparing" });
  let release;
  let failure = "Обновите вкладку с роликом и повторите попытку.";
  try {
    let result, name;
    for (let round = 0; round <= retrySeconds.length; round++) {
      if (round) {
        const delay = retrySeconds[round - 1];
        update(id, { state: "retrying", message: `Автоповтор ${round} из ${retrySeconds.length} через ${delay} с.` });
        await new Promise(resolve => setTimeout(resolve, delay * 1000));
        job.attempt++;
        update(id, { state: "preparing", message: `Попытка ${job.attempt} · Запрашиваю новые ссылки…` });
      }
      const response = await api.tabs.sendMessage(tabId, { action: "streams", id, quality, renew: round > 0 });
      if (response?.error) {
        if (response.retry && round < retrySeconds.length) continue;
        return update(id, { state: "error", message: response.error });
      }
      if (!response?.choices?.length) throw Error();
      if (inWorker) await openMuxer();
      // Deduplicate equivalent profiles, but allow a fresh attempt after the cooldown.
      const attempted = new Set();
      for (const tracks of response.choices) {
        const key = JSON.stringify([tracks.video, tracks.audio]);
        if (attempted.has(key)) continue;
        attempted.add(key);
        const resolution = tracks.video?.resolution;
        job.info = [round && "Попытка " + job.attempt,
          resolution && resolution < Number(quality) && "Доступное качество · " + resolution + "p"
        ].filter(Boolean).join(" · ");
        progress(id, 0);
        result = inWorker
          ? await api.runtime.sendMessage({ action: "mux", id, tracks })
          : await muxTracks(id, tracks, percent => progress(id, percent));
        if (result.rejected) continue;
        name = filename(tracks.title, id, resolution);
        break;
      }
      if (!result.rejected) break;
    }
    if (result.error) return update(id, { state: "error", message: result.error });
    release = () => inWorker ? api.runtime.sendMessage({ action: "release", id }) : releaseFile(id);
    failure = "Файл не сохранён. Проверьте загрузки браузера.";
    update(id, { state: "saving", message: "Выберите папку и имя файла в окне браузера." });
    const file = await save(result.url, name);
    update(id, file ? { state: "done", file } : { state: "cancelled", message: "Сохранение отменено." });
  } catch {
    update(id, { state: "error", message: failure });
  } finally {
    if (release) await release().catch(() => {});
  }
}

api.runtime.onConnect.addListener(port => {
  const id = port.name;
  if (!/^[\w-]{11}$/.test(id)) return;
  viewers.set(port, id);
  port.onDisconnect.addListener(() => viewers.delete(port));
  const popup = port.sender.url === api.runtime.getURL("popup.html");
  let requested = false;
  port.onMessage.addListener(({ quality, tabId }) => {
    requested = true;
    const active = jobs.get(id);
    if (active) notify(port, active.status);
    else download(id, quality, popup ? tabId : port.sender.tab?.id);
  });
  api.storage.session.get(id).then(saved => {
    const status = jobs.get(id)?.status ?? saved[id];
    if (viewers.has(port) && status && !requested) notify(port, status);
  });
});
