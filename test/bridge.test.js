const test = require("node:test"),
  assert = require("node:assert/strict"),
  http = require("node:http");
const {
  GeminiWebBridge,
  normalizeReport,
} = require("../src/gemini-web-bridge");
const origin = "chrome-extension://" + "a".repeat(32);
const pools = [
  {
    poolType: "GXU_FIVE_HOURLY",
    percentageUsed: 0.23,
    windowRefreshesAt: null,
  },
  {
    poolType: "GXU_WEEKLY",
    percentageUsed: 0.46,
    windowRefreshesAt: "2026-12-01T00:00:00Z",
  },
];
function post(bridge, route, body, secret, headers = {}) {
  return new Promise((resolve, reject) => {
    const bytes = JSON.stringify(body);
    const req = http.request(
      {
        host: "127.0.0.1",
        port: bridge.port,
        path: route,
        method: "POST",
        agent: false,
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(bytes),
          ...(secret ? { Authorization: "Bearer " + secret } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = "";
        res.on("data", (b) => (raw += b));
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            body: raw ? JSON.parse(raw) : null,
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(bytes);
  });
}
async function fixture(t, options = {}) {
  let saved;
  const bridge = new GeminiWebBridge({
    port: 0,
    pollMs: 30,
    queryMs: 1000,
    savePair: (value) => (saved = value),
    ...options,
  });
  t.after(() => bridge.dispose());
  bridge.setEnabled(true);
  await bridge.start();
  const ticket = await bridge.beginPairing(),
    pair = await post(bridge, "/v1/pair", {
      code: ticket.code,
      profile: "测试浏览器",
    });
  assert.equal(pair.status, 200);
  return {
    bridge,
    ticket,
    pair: pair.body,
    get saved() {
      return saved;
    },
  };
}
test("pairing is one-time, exact-origin bound and expiring; secrets are hashed and restored", async (t) => {
  let now = 1000;
  const f = await fixture(t, { now: () => now });
  assert.equal(f.saved.origin, origin);
  assert.ok(!JSON.stringify(f.saved).includes(f.pair.secret));
  assert.equal(
    (await post(f.bridge, "/v1/pair", { code: f.ticket.code })).status,
    403,
  );
  const ticket = await f.bridge.beginPairing();
  now += 120001;
  assert.equal(
    (await post(f.bridge, "/v1/pair", { code: ticket.code })).status,
    403,
  );
  assert.equal(
    (
      await post(f.bridge, "/v1/poll", {}, f.pair.secret, {
        Origin: "chrome-extension://" + "b".repeat(32),
      })
    ).status,
    403,
  );
  assert.equal((await post(f.bridge, "/v1/poll", {}, "wrong")).status, 403);
  const restored = new GeminiWebBridge({ port: 0, loadPair: () => f.saved });
  t.after(() => restored.dispose());
  restored.setEnabled(true);
  await restored.start();
  assert.equal(restored.snapshot().paired, true);
});
test("unpaired or disabled bridges cannot query, malformed/duplicate windows error", async () => {
  const bridge = new GeminiWebBridge();
  await assert.rejects(bridge.query());
  bridge.dispose();
  for (const data of [
    { pools: [] },
    { pools: [pools[0], pools[0]] },
    { pools: [{ ...pools[0], percentageUsed: 3 }, pools[1]] },
  ])
    assert.throws(
      () => normalizeReport(data),
      (e) => e.kind === "parse",
    );
});
test("real loopback extension client queries only on signed app command, rejects replay and cancels on off", async (t) => {
  const f = await fixture(t),
    { createBridgeClient } = await import(
      "../browser-extension/gemini-web/client.mjs"
    );
  let reads = 0;
  const client = createBridgeClient({
    fetchImpl: (url, options) =>
      fetch(url.replace("127.0.0.1:47616", `127.0.0.1:${f.bridge.port}`), {
        ...options,
        headers: { ...options.headers, Origin: origin },
      }),
    readUsage: async () => {
      reads++;
      return { pools };
    },
  });
  t.after(() => client.stop());
  void client.start(f.pair);
  for (let i = 0; i < 100 && !f.bridge.snapshot().online; i++)
    await new Promise((r) => setTimeout(r, 5));
  assert.equal(reads, 0);
  const raw = await f.bridge.query();
  assert.equal(reads, 1);
  assert.equal(raw.source.accountVerified, false);
  assert.equal(normalizeReport(raw.report).gauges.length, 2);
  assert.equal(
    (
      await post(
        f.bridge,
        "/v1/result",
        { id: "0".repeat(32), pools },
        f.pair.secret,
      )
    ).status,
    409,
  );
  f.bridge.setEnabled(false);
  await assert.rejects(f.bridge.query());
  client.stop();
});
