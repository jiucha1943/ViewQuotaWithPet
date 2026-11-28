import { createUsageReader } from "./gemini.mjs";
import { createBridgeClient } from "./client.mjs";
const client = createBridgeClient({
  readUsage: createUsageReader(),
  status: (state) =>
    chrome.storage.local.set({ bridgeStatus: { state, at: Date.now() } }),
});
let config;
async function start() {
  config = (await chrome.storage.local.get("pair")).pair;
  if (config?.secret) void client.start(config);
}
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "local-bridge") void start();
});
chrome.runtime.onStartup.addListener(() => void start());
chrome.runtime.onInstalled.addListener(() => void start());
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (
    sender.id !== chrome.runtime.id ||
    !sender.url?.startsWith(chrome.runtime.getURL("popup.html"))
  )
    return false;
  if (message?.type === "pair") {
    (async () => {
      if (
        !/^[A-Za-z0-9_-]{32}$/.test(message.code) ||
        typeof message.profile !== "string" ||
        message.profile.length > 48
      )
        throw Error("pair");
      const response = await fetch("http://127.0.0.1:47616/v1/pair", {
        method: "POST",
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: message.code, profile: message.profile }),
      });
      if (!response.ok) throw Error("pair");
      const pair = await response.json();
      if (
        !/^[A-Za-z0-9_-]{43}$/.test(pair.secret) ||
        !/^[A-Za-z0-9_-]{43}$/.test(pair.commandKey)
      )
        throw Error("pair");
      client.stop();
      await chrome.storage.local.set({
        pair: { secret: pair.secret, commandKey: pair.commandKey },
        bridgeStatus: { state: "ready", at: Date.now() },
      });
      await chrome.alarms.create("local-bridge", { periodInMinutes: 0.5 });
      setTimeout(() => void start(), 50);
      return { ok: true };
    })().then(reply, () => reply({ ok: false }));
    return true;
  }
  if (message?.type === "disconnect") {
    client.stop();
    chrome.storage.local.remove("pair").then(() => reply({ ok: true }));
    return true;
  }
  return false;
});
// Alarm traffic goes only to loopback, even if the app is closed or the switch is off.
void chrome.alarms.create("local-bridge", { periodInMinutes: 0.5 });
void start();
