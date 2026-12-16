chrome.runtime.onMessage.addListener(({ action, id, tracks }, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return;
  if (action === "release") {
    releaseFile(id).then(() => respond(true));
    return true;
  }
  if (action !== "mux") return;
  let percent = 0;
  const report = () => chrome.runtime.sendMessage({ action: "progress", id, percent });
  const heartbeat = setInterval(report, 15000);
  muxTracks(id, tracks, value => {
    percent = value;
    report();
  }).then(respond).finally(() => clearInterval(heartbeat));
  return true;
});
