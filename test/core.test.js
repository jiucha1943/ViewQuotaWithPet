const test = require("node:test"),
  assert = require("node:assert/strict");
const { ProviderRegistry } = require("../src/providers/registry"),
  { display, countdown, validateResult } = require("../src/quota");
const { taskbarRows } = require("../src/windows-taskbar"),
  { UsageMonitor } = require("../src/usage-scheduler"),
  { createRuntime } = require("../src/runtime"),
  { normalizePolicy, validatePolicy } = require("../src/usage-policy");
const { parseGauges } = require("../src/providers/builtin");
const now = Date.parse("2026-11-28T00:00:00Z"),
  windowDef = {
    id: "custom",
    labelKey: "period.quota",
    shortLabelKey: "period.shortFiveHour",
    durationMs: 3600000,
    resetMode: "fixed",
  };
function adapter(id = "fixture", count = 1) {
  return {
    id,
    nameKey: "provider.codex",
    defaultEnabled: true,
    windows: Array.from({ length: count }, (_, i) => ({
      ...windowDef,
      id: "window-" + i,
    })),
    query: async () => ({}),
    parse: (raw) => raw,
  };
}
function deferred() {
  let resolve;
  return {
    promise: new Promise((r) => (resolve = r)),
    resolve: (...x) => resolve(...x),
  };
}
function harness(options = {}) {
  let time = 100000,
    saved;
  const timers = new Map(),
    calls = [];
  let result = {
    usage: {
      windows: [
        { windowId: "custom", remainingPercent: 45, resetAt: now + 1000 },
      ],
    },
  };
  const monitor = new UsageMonitor(
    ["fixture", "extra"].map((id) => ({
      id,
      label: id,
      defaultEnabled: id === "fixture",
      load: async () => {
        calls.push(id);
        return typeof result === "function" ? result(id) : result;
      },
    })),
    {
      policy: { intervalMinutes: 0 },
      now: () => time,
      random: () => 0.5,
      persist: (s) => (saved = s),
      setTimer: (fn, ms) => {
        const id = Symbol();
        timers.set(id, { fn, ms });
        return id;
      },
      clearTimer: (id) => timers.delete(id),
      ...options,
    },
  );
  monitor.start();
  return {
    monitor,
    calls,
    timers,
    get saved() {
      return saved;
    },
    setResult: (value) => {
      result = value;
    },
    advance: (ms) => {
      time += ms;
    },
  };
}
test("registry rejects duplicate and malformed registrations and normalizes results", () => {
  const registry = new ProviderRegistry().register(adapter());
  assert.throws(() => registry.register(adapter()));
  assert.throws(() =>
    new ProviderRegistry().register({ ...adapter(), windows: [] }),
  );
  assert.throws(() =>
    new ProviderRegistry().register({
      ...adapter(),
      windows: [windowDef, windowDef],
    }),
  );
  assert.throws(
    () => registry.adapters[0].parse({ windows: [{ windowId: "unknown" }] }),
    (e) => e.kind === "parse",
  );
  assert.equal(
    registry.adapters[0].parse({
      windows: [{ windowId: "window-0", remainingPercent: 50, resetAt: now }],
    }).windows[0].resetAt,
    now,
  );
});
test("dynamic taskbar supports four providers with one, two, three and four windows", () => {
  const registry = new ProviderRegistry();
  for (let n = 1; n <= 4; n++) registry.register(adapter("vendor" + n, n));
  const defs = registry.definitions(),
    snapshot = {
      providers: defs.map((d) => ({
        id: d.id,
        windows: d.windows.map((w) => ({
          windowId: w.id,
          remainingPercent: 60,
          resetAt: now + 100000,
        })),
      })),
    };
  const rows = taskbarRows(snapshot, defs, now);
  assert.equal(rows.length, 10);
  assert.equal(rows.filter((r) => r.providerId === "vendor3").length, 3);
  assert.ok(rows.every((r) => r.remainingPercent === 60 && r.iconText === "Q"));
  snapshot.providers[1].disabled = true;
  assert.equal(taskbarRows(snapshot, defs, now).length, 8);
  snapshot.providers[3].loading = true;
  assert.ok(
    taskbarRows(snapshot, defs, now)
      .filter((r) => r.providerId === "vendor4")
      .every((r) => r.loading),
  );
});
test("local countdown advances multiple cycles without mutating queried data or clearing failures", () => {
  const input = { remainingPercent: 12, resetAt: now - 2 * 3600000 },
    copy = structuredClone(input);
  const d = display(input, windowDef, {}, now + 12345);
  assert.equal(d.remainingPercent, 100);
  assert.equal(d.resetAt, now + 3600000);
  assert.deepEqual(input, copy);
  assert.equal(
    display(input, windowDef, { error: "network" }, now).status,
    "unavailable",
  );
  assert.equal(
    display(input, windowDef, { paused: "auth" }, now).status,
    "unavailable",
  );
  assert.equal(
    display(input, { ...windowDef, resetMode: "none" }, {}, now).status,
    "unavailable",
  );
});
for (const [duration, label] of [
  [5 * 86400000, "5d 0h"],
  [86400000 - 60000, "23h 59m"],
  [4 * 3600000, "4h 0m"],
  [50 * 60000, "50m"],
  [59999, "<1m"],
])
  test("countdown " + label, () => assert.equal(countdown(duration), label));
test("partial missing data is unavailable; malformed values error and loading is a single state", () => {
  for (const data of [
    { remainingPercent: 42 },
    { resetAt: now + 10000 },
    { remainingPercent: 42, resetAt: "bad" },
  ])
    assert.equal(display(data, windowDef, {}, now).status, "unavailable");
  assert.equal(
    display({ remainingPercent: 101, resetAt: now + 10000 }, windowDef, {}, now)
      .status,
    "error",
  );
  assert.equal(
    display(null, windowDef, { loading: true }, now).status,
    "loading",
  );
  assert.equal(
    display(null, windowDef, { failureKind: "parse" }, now).status,
    "error",
  );
  assert.throws(() =>
    validateResult(
      { windows: [{ windowId: "custom", remainingPercent: NaN }] },
      { windows: [windowDef] },
    ),
  );
});
test("adapter parser isolates Gemini Models and detects duplicate or unknown periods", () => {
  const gauges = [
    { providerId: "agy", groupId: "other", period: "5h", usedPercent: 99 },
    {
      providerId: "agy",
      groupId: "gemini-models",
      period: "week",
      usedPercent: 10,
      resetText: new Date(now).toISOString(),
    },
  ];
  const result = parseGauges({ gauges }, "agy");
  assert.equal(result.windows[0].remainingPercent, null);
  assert.equal(result.windows[1].remainingPercent, 90);
  assert.ok(
    parseGauges({ gauges: [...gauges, { ...gauges[1] }] }, "agy").windows[1]
      .parseError,
  );
  assert.ok(
    parseGauges(
      { gauges: [{ ...gauges[1], period: "changed" }] },
      "agy",
    ).windows.every((w) => w.parseError),
  );
});
test("policy is registry-based and validates whole-minute intervals", () => {
  assert.deepEqual(normalizePolicy({}, [adapter("newVendor")]).providers, {
    newVendor: true,
  });
  for (const n of [-1, NaN, Infinity, 1.5])
    assert.throws(() =>
      validatePolicy(
        {
          intervalMinutes: n,
          queryOnStartup: true,
          providers: { newVendor: true },
        },
        [adapter("newVendor")],
      ),
    );
  assert.equal(
    validatePolicy(
      {
        intervalMinutes: 30,
        queryOnStartup: false,
        providers: { newVendor: true },
      },
      [adapter("newVendor")],
    ).queryOnStartup,
    false,
  );
});
test("startup runs once, zero interval disables scheduling, cooldown is shared", async () => {
  const h = harness();
  await h.monitor.refreshOnStartup();
  await h.monitor.refreshOnStartup();
  await h.monitor.refresh();
  assert.deepEqual(h.calls, ["fixture"]);
  assert.equal(h.timers.size, 0);
  assert.equal(h.monitor.snapshot().providers[0].cooldownUntil, 130000);
  h.advance(29999);
  await h.monitor.refresh();
  assert.equal(h.calls.length, 1);
  h.advance(1);
  await h.monitor.refresh();
  assert.equal(h.calls.length, 2);
  h.monitor.stop();
  const off = harness({
    policy: { queryOnStartup: false, intervalMinutes: 0 },
  });
  await off.monitor.refreshOnStartup();
  assert.equal(off.calls.length, 0);
  await off.monitor.refresh();
  assert.equal(off.calls.length, 1);
  off.monitor.stop();
});
test("concurrent refreshes share one request; disabled providers reject late results", async () => {
  const h = harness(),
    d = deferred();
  h.setResult(() => d.promise);
  const a = h.monitor.refresh(),
    b = h.monitor.refresh();
  await new Promise(setImmediate);
  assert.equal(h.calls.length, 1);
  assert.equal(h.monitor.snapshot().providers[0].loading, true);
  h.monitor.configure({
    ...h.monitor.policy,
    providers: { fixture: false, extra: false },
  });
  d.resolve({
    usage: { windows: [{ windowId: "custom", remainingPercent: 100 }] },
  });
  await Promise.all([a, b]);
  assert.equal(h.monitor.snapshot().providers[0].disabled, true);
  assert.equal(h.monitor.snapshot().lastSuccessAt, null);
  assert.deepEqual(h.monitor.snapshot().providers[0].windows, []);
  h.monitor.stop();
});

test("global latest success changes only on actual success and survives failed attempts and provider removal", async () => {
  const h = harness();
  assert.equal(h.monitor.snapshot().lastSuccessAt, null);
  await h.monitor.refresh();
  assert.equal(h.monitor.snapshot().lastSuccessAt, 100000);
  h.advance(1000);
  await h.monitor.refresh();
  assert.equal(h.monitor.snapshot().lastSuccessAt, 100000);
  h.advance(29000);
  h.setResult({
    failure: { kind: "parse" },
    usage: { error: "parse", windows: [] },
  });
  await h.monitor.refresh();
  assert.equal(h.monitor.snapshot().lastSuccessAt, 100000);
  assert.equal(h.monitor.snapshot().providers[0].updatedAt, null);
  h.setResult({ usage: { windows: [] } });
  h.advance(30000);
  await h.monitor.refresh();
  assert.equal(h.monitor.snapshot().lastSuccessAt, 160000);
  h.monitor.configure({
    ...h.monitor.policy,
    providers: { fixture: false, extra: false },
  });
  assert.equal(h.monitor.snapshot().lastSuccessAt, 160000);
  await h.monitor.refresh();
  assert.equal(h.monitor.snapshot().lastSuccessAt, 160000);
  h.monitor.stop();
});
test("authentication pauses persist and only reconnect recovers after cooldown", async () => {
  const h = harness();
  h.setResult({
    failure: { kind: "auth" },
    usage: { error: "expired", windows: [] },
  });
  await h.monitor.refresh();
  assert.equal(h.saved.fixture.paused, "auth");
  h.advance(29999);
  await h.monitor.refresh();
  assert.equal(h.calls.length, 1);
  await h.monitor.reconnect("fixture");
  assert.equal(h.calls.length, 1);
  assert.equal(h.saved.fixture.paused, "auth");
  h.setResult({ usage: { windows: [] } });
  h.advance(1);
  await h.monitor.reconnect("fixture");
  assert.equal(h.calls.length, 2);
  assert.equal(h.saved.fixture.paused, null);
  const next = harness({ savedState: { fixture: { paused: "permission" } } });
  await next.monitor.refreshOnStartup();
  assert.equal(next.calls.length, 0);
  h.monitor.stop();
  next.monitor.stop();
});
test("rate limiting honors Retry-After without spinning", async () => {
  const h = harness();
  h.setResult({
    failure: { kind: "rate-limit", retryAfterMs: 300000 },
    usage: { error: "limited" },
  });
  await h.monitor.refresh();
  h.advance(60000);
  await h.monitor.refresh();
  assert.equal(h.calls.length, 1);
  assert.equal(h.saved.fixture.backoffUntil, 400000);
  h.advance(240000);
  await h.monitor.refresh();
  assert.equal(h.calls.length, 2);
  h.monitor.stop();
});
for (const [random, delay] of [
  [0, 1440000],
  [0.5, 1800000],
  [1, 2160000],
])
  test("jitter " + random, () => {
    const h = harness({
      policy: { intervalMinutes: 30, jitterPercent: 20 },
      random: () => random,
    });
    assert.equal([...h.timers.values()][0].ms, delay);
    h.monitor.resume();
    assert.equal(h.timers.size, 1);
    h.monitor.configure({ ...h.monitor.policy, intervalMinutes: 0 });
    assert.equal(h.timers.size, 0);
    h.monitor.stop();
  });
test("runtime executes registered query/parse and stops cleanly", async () => {
  let settings = { usageQuery: { intervalMinutes: 0 }, usageQueryState: {} };
  const registry = new ProviderRegistry().register({
    ...adapter(),
    query: async () => ({
      windows: [
        {
          windowId: "window-0",
          remainingPercent: 70,
          resetAt: Date.now() + 1000,
        },
      ],
    }),
  });
  const runtime = createRuntime(registry, {
    read: () => settings,
    save: (value) => {
      settings = { ...settings, ...value };
    },
  });
  runtime.monitor.start();
  await runtime.monitor.refresh();
  assert.equal(
    runtime.monitor.snapshot().providers[0].windows[0].remainingPercent,
    70,
  );
  await runtime.dispose();
  assert.equal(runtime.monitor.running, false);
});
