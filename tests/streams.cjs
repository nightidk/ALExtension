// Run with node tests/streams.cjs. No network, signed links or browser profile.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const read = file => fs.readFileSync(__dirname + "/../extension/" + file, "utf8");
const id = "abcdefghijk";
const base = "https://cdn.googlevideo.com/videoplayback?";
const audio = { url: base + "audio", mimeType: "audio/mp4", contentLength: "10", audioChannels: 2 };
const video = { url: base + "video", mimeType: "video/mp4", contentLength: "30", width: 1280, height: 720 };
const player = {
  videoDetails: { videoId: id, title: "Test" }, playabilityStatus: { status: "OK" },
  streamingData: {
    adaptiveFormats: [audio, video, { ...video, height: 1080 }, { ...video, height: 721, drmFamilies: ["test"] },
      { ...video, height: 722, url: base + "expire=1" }, { ...video, height: 723, signatureCipher: "test" }],
    formats: [{ ...video, height: 360, mimeType: "video/mp4; codecs=avc1,mp4a" }]
  }
};
const delays = [];
const sandbox = vm.createContext({ URL, AbortSignal, navigator: { userAgent: "test" },
  setTimeout(resolve, ms) { delays.push(ms); resolve(); },
  document: { documentElement: { lang: "ru" }, scripts: [] },
  browser: { runtime: { onConnect: { addListener() {} }, onMessage: { addListener() {} } },
    storage: { session: { set: result => sandbox.saved = result[id] } } } });
vm.runInContext(read("player.js"), sandbox);
const { chooseStreams } = sandbox;
assert.equal(chooseStreams(player, "720").video.resolution, 720);
assert.equal(chooseStreams(player, "360").audio, null);
assert.equal(chooseStreams(player, "audio").video, undefined);
assert.equal(chooseStreams({ ...player, streamingData: {adaptiveFormats: [video]} }, "720"), undefined);

async function checkFallback() {
  const calls = [];
  sandbox.fetch = async (url, opts) => {
    assert.equal(opts.credentials, "same-origin");
    const code = opts.headers["X-YouTube-Client-Name"];
    return { ok: true, json: () => code === "101" ? player : {
      ...player, streamingData: { adaptiveFormats: [audio, { ...video, url: base + "second" }] }
    } };
  };
  sandbox.browser.tabs = { sendMessage: () => sandbox.getStreams(id, "720") };
  sandbox.muxTracks = async (_, tracks) => {
    calls.push(tracks.video.url);
    return calls.length === 1 ? { rejected: true, error: "403" } : { url: "blob:test" };
  };
  sandbox.releaseFile = async () => {};
  vm.runInContext(read("background.js"), sandbox);
  const name = sandbox.filename("..A/B?", id, 1080);
  assert.equal(name, "A_B_ - 1080p.mp4");
  assert.equal(sandbox.filename("Test", id), "Test - audio.m4a");
  sandbox.browser.downloads = {
    download: async opts => {
      assert.deepEqual({...opts}, {url:"blob:sample", filename:name, saveAs:true, conflictAction:"uniquify"});
      return 42;
    },
    search: async ({id}) => {
      assert.equal(id, 42);
      return [{state:"complete", filename:"D:\\Videos\\mine.mp4"}];
    }
  };
  assert.equal(await sandbox.save("blob:sample", name), "mine.mp4");
  sandbox.browser.downloads.search = async () => [{state:"interrupted",error:"USER_CANCELED"}];
  assert.equal(await sandbox.save("blob:sample", name), null);
  sandbox.browser.downloads.download = async () => { throw Error("User canceled"); };
  assert.equal(await sandbox.save("blob:sample", name), null);
  console.log("Save As, rename and cancellation OK");
  sandbox.save = async (_, file) => file;
  await sandbox.download(id, "720", 1);
  assert.deepEqual(calls, [base + "video", base + "second"]);
  assert.equal(sandbox.saved.state, "done");
  assert.match(sandbox.saved.file, /720p\.mp4$/);
  let rounds = 0;
  const choice = chooseStreams(player, "720");
  sandbox.browser.tabs.sendMessage = async () => ({ choices: [
    ++rounds === 1 ? choice : { ...choice, video: { ...choice.video, url: base + "renewed" } }
  ] });
  calls.length = 0;
  await sandbox.download(id, "720", 1);
  assert.deepEqual(calls, [base + "video", base + "renewed"]);
  assert.equal(sandbox.saved.state, "done");
  assert.deepEqual(delays.splice(0), [2000]);
  sandbox.browser.tabs.sendMessage = async () => ({ choices: [choice, choice] });
  calls.length = 0;
  await sandbox.download(id, "720", 1);
  assert.deepEqual(calls, [base + "video", base + "video"]);
  assert.deepEqual(delays.splice(0), [2000]);
  assert.equal(sandbox.saved.state, "done");
  assert.equal(sandbox.saved.attempt, 2);
  const credentials = [];
  sandbox.fetch = async (path, options) => {
    if (path === "/watch?v=" + id) {
      assert.equal(options.credentials, "omit");
      return {ok:true, text: () => 'ytcfg.set({"VISITOR_DATA":"public"})'};
    }
    credentials.push(options.credentials);
    assert.equal(options.headers["X-Goog-Visitor-Id"], options.credentials === "omit" ? "public" : "sample");
    assert.equal(JSON.parse(options.body).context.client.visitorData, options.headers["X-Goog-Visitor-Id"]);
    return {ok:true, json: () => player};
  };
  sandbox.document.scripts = [{textContent:'ytcfg.set({"VISITOR_DATA":"sample"})'}];
  await sandbox.getStreams(id, "720", true);
  assert.deepEqual(credentials, ["same-origin","same-origin","omit"]);
  sandbox.document.querySelector = () => ({readyState: 4, duration: 261});
  credentials.length = 0;
  await sandbox.getStreams(id, "720");
  assert.deepEqual(credentials, ["same-origin","same-origin","omit"]);
  const attempts = [];
  sandbox.browser.tabs.sendMessage = async (_, {renew}) => {
    attempts.push(renew);
    return {error:"offline", retry:true};
  };
  await sandbox.download(id, "720", 1);
  assert.deepEqual(attempts, [false,true,true,true,true]);
  assert.deepEqual(delays.splice(0), [2000,4000,8000,12000]);
  assert.equal(sandbox.saved.message,"offline");
  let saves = 0, requests = 0, muxes = 0;
  sandbox.save = async (_, file) => { saves++; return file; };
  sandbox.browser.tabs.sendMessage = async () => ++requests === 2
    ? {error:"unavailable",retry:true} : {choices:[choice,choice]};
  sandbox.muxTracks = async () => ++muxes === 3 ? {url:"blob:done"} : {rejected:true,error:"403 audio 139"};
  await Promise.all([sandbox.download(id,"720",1),sandbox.download(id,"720",1)]);
  assert.deepEqual([requests,muxes,saves,sandbox.saved.attempt], [4,3,1,4]);
  assert.deepEqual(delays.splice(0), [2000,4000,8000]);
  assert.equal(sandbox.saved.state, "done");
  sandbox.muxTracks = async () => ({rejected:true,error:"403 audio 139"});
  await sandbox.download(id,"720",1);
  assert.equal(sandbox.saved.message, "403 audio 139");
  assert.deepEqual(delays.splice(0), [2000,4000,8000,12000]);
  sandbox.muxTracks = async () => ({error:"disk full"});
  await sandbox.download(id,"720",1);
  assert.deepEqual(delays, []);
  assert.equal(sandbox.saved.message, "disk full");
  assert.equal(saves,1);
  console.log("Format selection, alternate profile, renewed URL, bounded retries and single save OK");
}
checkFallback().catch(error => { console.error(error); process.exitCode = 1; });
