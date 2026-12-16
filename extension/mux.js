const pendingFiles = new Map();

async function releaseFile(id) {
  const file = pendingFiles.get(id);
  if (!file) return;
  pendingFiles.delete(id);
  if (file.url) URL.revokeObjectURL(file.url);
  if (file.dir) await file.dir.removeEntry(file.name).catch(() => {});
}

async function fetchPart(url, start, end, length, signal) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { Range: "bytes=" + start + "-" + end },
        credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(90000)])
      });
      if (response.status !== 206 && response.status !== 200) {
        await response.body?.cancel();
        throw Error("HTTP " + response.status);
      }
      const range = response.headers.get("Content-Range");
      const expected = response.status === 200 ? length : end - start + 1;
      if ((response.status === 200 && start !== 0) ||
          (response.status === 206 && range !== "bytes " + start + "-" + end + "/" + length)) {
        await response.body?.cancel();
        throw Error("range");
      }
      const part = await response.blob();
      if (part.size !== expected) throw Error("incomplete");
      return part;
    } catch (error) {
      const transient = error.name === "TypeError" || error.name === "TimeoutError" ||
        /^(incomplete|HTTP (408|50[0234]))$/.test(error.message);
      if (signal.aborted || !transient || attempt >= 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }
}

async function mediaInput({ url, length }, onBytes, signal) {
  const source = new URL(url);
  if (source.protocol !== "https:" || !source.hostname.endsWith(".googlevideo.com") ||
      source.pathname !== "/videoplayback" || source.port || source.username || source.password ||
      !Number.isSafeInteger(length) || length <= 0) throw Error("source");
  const parts = [];
  for (let offset = 0; offset < length;) {
    const end = Math.min(offset + 4 * 1024 * 1024, length) - 1;
    const part = await fetchPart(url, offset, end, length, signal);
    parts.push(part);
    offset += part.size;
    onBytes(part.size);
  }
  const blob = new Blob(parts);
  return new Mediabunny.Input({
    formats: [new Mediabunny.Mp4InputFormat()], source: new Mediabunny.BlobSource(blob)
  });
}

async function muxTracks(id, tracks, progress) {
  const m = Mediabunny;
  const inputs = [];
  const file = { name: id + ".part" };
  const controller = new AbortController();
  pendingFiles.set(id, file);
  let output;
  try {
    let loaded = 0, last = -1;
    let total = (tracks.audio?.length || 0) + (tracks.video?.length || 0);
    function onBytes(count) {
      loaded += count;
      const percent = Math.min(99, Math.floor(100 * loaded / total));
      if (percent > last) progress(last = percent);
    }
    const kinds = tracks.video ? ["video", "audio"] : ["audio"];
    const reads = kinds.map(async (kind, index) => {
      const primary = tracks[kind];
      if (!primary) return;
      const candidates = [primary, ...(primary.alternatives || [])];
      for (const [i, track] of candidates.entries()) {
        let received = 0;
        try {
          inputs[index] = await mediaInput(track, count => {
            received += count;
            onBytes(count);
          }, controller.signal);
          return;
        } catch (error) {
          if (!["HTTP 403", "HTTP 410"].includes(error.message)) throw error;
          const next = candidates[i + 1];
          if (!next) throw Object.assign(error, { kind, itag: track.itag });
          loaded -= received;
          total += next.length - track.length;
          last = -1;
          onBytes(0);
        }
      }
    });
    try {
      await Promise.all(reads);
    } catch (error) {
      controller.abort();
      await Promise.allSettled(reads);
      throw error;
    }
    const root = await navigator.storage.getDirectory();
    file.dir = await root.getDirectoryHandle("aniload", { create: true });
    const handle = await file.dir.getFileHandle(file.name, { create: true });
    const writable = await handle.createWritable();
    output = new m.Output({
      format: new m.Mp4OutputFormat({ fastStart: false }),
      target: new m.StreamTarget(writable, { chunked: true, chunkSize: 2 * 1024 * 1024 })
    });
    const writers = [];
    for (const [index, kind] of kinds.entries()) {
      // A progressive MP4 holds both tracks in one input.
      const input = inputs[index] ?? inputs[0];
      const video = kind === "video";
      const track = await (video ? input.getPrimaryVideoTrack() : input.getPrimaryAudioTrack());
      const codec = await track.getCodec();
      const writer = video ? new m.EncodedVideoPacketSource(codec) : new m.EncodedAudioPacketSource(codec);
      if (video) output.addVideoTrack(writer);
      else output.addAudioTrack(writer);
      writers.push(async () => {
        const decoderConfig = await track.getDecoderConfig();
        const sink = new m.EncodedPacketSink(track);
        let first = true;
        for await (const packet of sink.packets()) {
          await writer.add(packet, first ? { decoderConfig } : undefined);
          first = false;
        }
        if (first) throw Error("source");
        writer.close();
      });
    }
    await output.start();
    await Promise.all(writers.map(write => write()));
    await output.finalize();
    const saved = await handle.getFile();
    if (!saved.size) throw Error("source");
    file.url = URL.createObjectURL(saved.slice(0, saved.size, tracks.video ? "video/mp4" : "audio/mp4"));
    return { url: file.url };
  } catch (error) {
    controller.abort();
    if (output && output.state !== "finalized") await output.cancel().catch(() => {});
    await releaseFile(id);
    if (error.name === "QuotaExceededError") return { error: "Недостаточно места для временного файла." };
    if (error.message === "HTTP 410") return { rejected: true, error: "Срок действия ссылки на ролик истёк." };
    if (error.name === "TypeError" && !output) {
      return { rejected: true, error: "Не удалось связаться с видеосервером. Проверьте подключение к googlevideo.com." };
    }
    if (error.message === "HTTP 403") {
      const track = error.kind === "audio" ? "аудио" : "видео";
      const format = Number.isInteger(error.itag) ? ", формат " + error.itag : "";
      return { rejected: true, error: "YouTube отклонил " + track + " (403" + format + "). Проверьте, что youtube.com и googlevideo.com используют одно подключение." };
    }
    if (error.message === "range" || error.message === "incomplete") {
      return { error: "Сервер вернул неполный фрагмент. Файл не сохранён." };
    }
    return { error: "Не удалось получить дорожки. Обновите страницу или выберите другое качество." };
  } finally {
    for (const input of inputs) input?.dispose();
  }
}
