// Player profiles and API revisions: yt-dlp/yt_dlp/extractor/youtube/_base.py.
const playerProfiles = [
  { code: "101", clientName: "VISIONOS", clientVersion: "1.02", osName: "visionOS",
    osVersion: "26.5.23O471", deviceMake: "Apple", deviceModel: "RealityDevice17,1" },
  { code: "7", clientName: "TVHTML5", clientVersion: "5.20260707", osName: "Tizen",
    osVersion: "2.4.0", deviceMake: "Samsung", deviceModel: "UKS9800" }
];

// All player requests stay within the YouTube tab's own origin and cookie store.
async function requestPlayer(id, { code, ...client }, visitor, credentials = "same-origin") {
  const headers = { "Content-Type": "application/json", "X-YouTube-Client-Name": code,
    "X-YouTube-Client-Version": client.clientVersion };
  if (visitor) {
    headers["X-Goog-Visitor-Id"] = visitor;
    client.visitorData = visitor;
  }
  client.hl = document.documentElement.lang || "en";
  client.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  client.utcOffsetMinutes = -new Date().getTimezoneOffset();
  client.userAgent = navigator.userAgent;
  const response = await fetch("/youtubei/v1/player?prettyPrint=false", {
    method: "POST", credentials, mode: "same-origin", redirect: "error", cache: "no-store", headers,
    body: JSON.stringify({ videoId: id, context: { client },
      playbackContext: { contentPlaybackContext: { html5Preference: "HTML5_PREF_WANTS" } } }),
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw Error("HTTP " + response.status);
  return response.json();
}

function chooseStreams({ videoDetails, streamingData }, quality) {
  const direct = f => {
    if (!f.url || f.drmFamilies || f.drmTrackType || f.signatureCipher || f.cipher) return false;
    let url;
    try { url = new URL(f.url); } catch { return false; }
    if (url.protocol !== "https:" || !url.hostname.endsWith(".googlevideo.com") ||
        url.pathname !== "/videoplayback" || url.username || url.password || url.port) return false;
    const expires = Number(url.searchParams.get("expire"));
    return (!expires || expires * 1000 > Date.now() + 30000) && Number(f.contentLength) > 0;
  };
  const formats = (streamingData?.adaptiveFormats || []).filter(direct);
  const audios = formats.filter(f => f.mimeType?.startsWith("audio/mp4"))
    .sort((a, b) => Number(!!b.audioTrack?.audioIsDefault) - Number(!!a.audioTrack?.audioIsDefault)
      || Number(b.audioChannels === 2) - Number(a.audioChannels === 2)
      || b.bitrate - a.bitrate);
  const audio = audios[0];
  const size = f => Math.min(f.height, f.width);
  const combined = (streamingData?.formats || []).filter(f => direct(f) &&
    f.mimeType?.includes("mp4a") && f.mimeType.startsWith("video/mp4"));
  const videos = [...(audio ? formats : []), ...combined]
    .filter(f => f.mimeType?.startsWith("video/mp4") && size(f) <= Number(quality))
    .sort((a, b) => size(b) - size(a) || Number(b.mimeType.includes("avc1")) - Number(a.mimeType.includes("avc1"))
      || b.bitrate - a.bitrate);
  const video = videos[0];
  if (quality === "audio" ? !audio : !video) return;
  const track = f => ({ url: f.url, length: Number(f.contentLength), itag: f.itag });
  const combinedFile = combined.includes(video);
  // Keep the requested resolution and language when switching formats.
  const alternatives = (primary, list) => list.filter(f => f.url !== primary.url).map(track);
  return {
    title: videoDetails.title,
    audio: combinedFile ? null : { ...track(audio), alternatives: alternatives(audio,
      audios.filter(f => f.audioTrack?.id === audio.audioTrack?.id)) },
    video: video && { ...track(video), resolution: size(video), alternatives: alternatives(video,
      videos.filter(f => size(f) === size(video) && combined.includes(f) === combinedFile)) }
  };
}

function pageVisitor(text) {
  return text.match(/"VISITOR_DATA"\s*:\s*"([A-Za-z0-9_%.=-]{1,2048})"/)?.[1];
}

async function publicPlayer(id) {
  const response = await fetch("/watch?v=" + id, {
    credentials: "omit", mode: "same-origin", redirect: "error", cache: "no-store",
    referrerPolicy: "same-origin", signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) return;
  const html = await response.text();
  const visitor = pageVisitor(html);
  if (!visitor) return;
  return requestPlayer(id, playerProfiles[0], visitor, "omit");
}

async function getStreams(id, quality, renew = false) {
  if (!/^[\w-]{11}$/.test(id) || !["audio", "2160", "1440", "1080", "720", "480", "360"].includes(quality)) {
    return { error: "Проверьте ссылку и качество." };
  }
  // Keep the YouTube visitor context on its own origin. Never send it to the extension worker or CDN.
  let visitor;
  for (const script of document.scripts) {
    if (script.src || !script.textContent.includes('"VISITOR_DATA"')) continue;
    visitor = pageVisitor(script.textContent);
    if (visitor) break;
  }
  const requests = playerProfiles.map(profile => requestPlayer(id, profile, visitor));
  // Keep the public page and its player in the same cookieless context.
  const player = document.querySelector?.("#movie_player:not(.ad-showing) video.html5-main-video");
  const playable = player?.readyState >= 1 && Number.isFinite(player.duration) && player.duration > 0;
  if (renew || playable) {
    requests.unshift(publicPlayer(id));
  }
  const responses = await Promise.allSettled(requests);
  const players = responses.filter(r => r.status === "fulfilled" && r.value).map(r => r.value);
  const available = players.filter(r => r.playabilityStatus?.status === "OK" &&
    r.videoDetails?.videoId === id && !r.videoDetails.isLive);
  const choices = available.map(r => chooseStreams(r, quality)).filter(Boolean);
  choices.sort((a, b) => (b.video?.resolution || 0) - (a.video?.resolution || 0));
  if (choices.length) return { choices };
  if (!players.length) return { error: "Нет ответа от YouTube. Повторите попытку позже.", retry: playable };
  if (available.length) return { error: "Для этого качества нет прямого MP4 со звуком или доступного M4A. Выберите другой формат." };
  if (players.some(r => r.playabilityStatus?.status === "LOGIN_REQUIRED")) {
    return { retry: playable, error: playable
      ? "Ролик воспроизводится, но YouTube требует подтверждения для прямых ссылок."
      : "YouTube требует подтверждения. Проверьте вход и доступ к видео в этой вкладке." };
  }
  return { error: "Ролик недоступен для скачивания или трансляция ещё идёт." };
}
