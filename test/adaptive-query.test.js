const test = require("node:test"),
  assert = require("node:assert/strict");
const { UsageMonitor } = require("../src/usage-scheduler");
const { normalizePolicy, validatePolicy } = require("../src/usage-policy");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { createConfig } = require("../src/config");
const def = { id: "5h", durationMs: 18000000, resetMode: "fixed" };
function fixture({
  ids = ["a"],
  min = 1,
  max = 120,
  jitter = 0,
  random = () => 0.5,
  savedAdaptive,
} = {}) {
  let now = Date.parse("2026-12-08T00:00:00Z"),
    state;
  const values = new Map(ids.map((id) => [id, 90])),
    failures = new Map(),
    identities = new Map(ids.map((id) => [id, id]));
  const timers = new Map();
  let serial = 0,
    calls = 0;
  const loaders = ids.map((id) => ({
    id,
    defaultEnabled: true,
    windows: [def],
    load: async () => {
      calls++;
      if (failures.has(id)) return failures.get(id);
      return {
        accounts: [{ active: true, hasAuth: true, key: identities.get(id) }],
        usage: {
          windows: [
            {
              windowId: "5h",
              remainingPercent: values.get(id),
              resetAt: now + 3600000,
            },
          ],
        },
      };
    },
  }));
  const monitor = new UsageMonitor(loaders, {
    policy: {
      autoMode: "adaptive",
      minIntervalMinutes: min,
      maxIntervalMinutes: max,
      jitterPercent: jitter,
    },
    now: () => now,
    random,
    savedAdaptive,
    persistAdaptive: (value) => (state = value),
    setTimer: (fn, delay) => {
      const id = ++serial;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
  });
  monitor.start();
  return {
    monitor,
    values,
    failures,
    identities,
    timers,
    loaders,
    advance: () => (now += 60000),
    query: async (source = "automatic", providerIds) => {
      now += 60000;
      return monitor.refresh({ source, providerIds });
    },
    get current() {
      return monitor.snapshot().intervalMinutes;
    },
    get now() {
      return now;
    },
    get state() {
      return state;
    },
    get calls() {
      return calls;
    },
  };
}
test("adaptive growth and consumption shrink use raw values, clamp base bounds and ignore time-only changes", async (t) => {
  const f = fixture();
  t.after(() => f.monitor.stop());
  await f.query();
  assert.equal(f.current, 1);
  await f.query();
  assert.equal(f.current, 2);
  await f.query();
  assert.equal(f.current, 3);
  f.values.set("a", 89.999);
  await f.query();
  assert.equal(f.current, 2);
  f.values.set("a", 89.998);
  await f.query();
  assert.equal(f.current, 1);
  for (let i = 0; i < 15; i++) await f.query();
  assert.equal(f.current, 120);
  f.values.set("a", 100);
  await f.query();
  assert.equal(f.current, 120);
  f.values.set("a", 99.999);
  await f.query();
  assert.equal(f.current, 60);
  assert.deepEqual(f.state, { currentIntervalMinutes: 60 });
});
test("manual queries can shorten, never lengthen, and first startup response only establishes baseline", async (t) => {
  const f = fixture({ savedAdaptive: { currentIntervalMinutes: 20 } });
  t.after(() => f.monitor.stop());
  await f.query("startup");
  assert.equal(f.current, 20);
  await f.query("manual");
  assert.equal(f.current, 20);
  f.values.set("a", 89);
  await f.query("manual");
  assert.equal(f.current, 10);
  await f.query();
  assert.equal(f.current, 15);
});
test("partial successes, failures, skipped sources and parse failures cannot grow interval", async (t) => {
  const f = fixture({
    ids: ["a", "b"],
    savedAdaptive: { currentIntervalMinutes: 20 },
  });
  t.after(() => f.monitor.stop());
  await f.query();
  f.failures.set("b", {
    failure: { kind: "network" },
    usage: { error: "network" },
  });
  await f.query();
  assert.equal(f.current, 20);
  f.values.set("a", 89);
  await f.query();
  assert.equal(f.current, 10);
  f.failures.delete("b");
  await f.query("automatic", ["a"]);
  assert.equal(f.current, 10);
  f.failures.set("b", {
    accounts: [{ key: "b", active: true }],
    usage: {
      windows: [{ windowId: "5h", remainingPercent: 90, parseError: true }],
    },
  });
  await f.query();
  assert.equal(f.current, 10);
  f.failures.delete("b");
  f.values.set("b", null);
  await f.query();
  assert.equal(f.current, 10);
});
test("identity, enabled scope and window set changes establish fresh baselines", async (t) => {
  const f = fixture({
    ids: ["a", "b"],
    savedAdaptive: { currentIntervalMinutes: 20 },
  });
  t.after(() => f.monitor.stop());
  await f.query();
  f.identities.set("b", "new");
  f.values.set("a", 80);
  await f.query();
  assert.equal(f.current, 20);
  f.monitor.configure({
    ...f.monitor.policy,
    providers: { a: true, b: false },
  });
  f.values.set("a", 70);
  await f.query();
  assert.equal(f.current, 20);
  await f.query();
  assert.equal(f.current, 30);
  f.monitor.invalidate("a");
  f.values.set("a", 60);
  await f.query();
  assert.equal(f.current, 30);
});
test("percentage offsets can exceed adaptive bounds without changing or compounding base", async (t) => {
  let randomCalls = 0;
  const f = fixture({
    min: 5,
    max: 60,
    jitter: 20,
    random: () => {
      randomCalls++;
      return 1;
    },
    savedAdaptive: { currentIntervalMinutes: 60 },
  });
  t.after(() => f.monitor.stop());
  assert.equal(f.monitor.nextAt - f.now, 72 * 60000);
  const due = f.monitor.nextAt;
  f.monitor.snapshot();
  f.monitor.publish();
  assert.equal(f.monitor.nextAt, due);
  assert.equal(randomCalls, 1);
  await f.query();
  assert.equal(f.current, 60);
  assert.equal(randomCalls, 2);
  f.values.set("a", 89);
  await f.query();
  assert.equal(f.current, 30);
  assert.equal(f.monitor.nextAt - f.now, 36 * 60000);
});
test("shared overlapping requests adjust and randomize once, not once per caller", async (t) => {
  let randomCalls = 0;
  const f = fixture({
    random: () => {
      randomCalls++;
      return 0.5;
    },
    savedAdaptive: { currentIntervalMinutes: 10 },
  });
  t.after(() => f.monitor.stop());
  await f.query();
  f.advance();
  const first = f.monitor.refresh({ source: "automatic" }),
    second = f.monitor.refresh({ source: "automatic" });
  await Promise.all([first, second]);
  assert.equal(f.current, 15);
  assert.equal(randomCalls, 3);
  assert.equal(f.calls, 2);
  assert.equal(f.timers.size, 1);
});
test("configuration changes during a query discard adjustment from the old scope", async (t) => {
  const f = fixture({ savedAdaptive: { currentIntervalMinutes: 20 } });
  t.after(() => f.monitor.stop());
  await f.query();
  let resolve;
  f.loaders[0].load = () => new Promise((r) => (resolve = r));
  f.advance();
  const job = f.monitor.refresh({ source: "automatic" });
  await Promise.resolve();
  f.monitor.configure({ ...f.monitor.policy, minIntervalMinutes: 5 });
  resolve({
    accounts: [{ active: true, key: "a" }],
    usage: {
      windows: [
        { windowId: "5h", remainingPercent: 50, resetAt: f.now + 3600000 },
      ],
    },
  });
  await job;
  assert.equal(f.current, 20);
});
test("authentication suspension and rate-limit waits take precedence over adaptive schedule", async (t) => {
  const f = fixture();
  t.after(() => f.monitor.stop());
  f.failures.set("a", {
    failure: { kind: "rate-limit", retryAfterMs: 300000 },
    usage: { error: "limited" },
  });
  await f.query();
  assert.equal(f.monitor.nextAt - f.now, 300000);
  assert.equal(f.current, 1);
  f.failures.set("a", { failure: { kind: "auth" }, usage: { error: "auth" } });
  for (let i = 0; i < 5; i++) f.advance();
  await f.query();
  assert.equal(f.monitor.nextAt, null);
  assert.equal(f.monitor.snapshot().providers[0].paused, "auth");
});
test("policy migration is stable across saves; off/startup independent; default adaptive range is 1..120", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-adaptive-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(home, "settings.json"),
    JSON.stringify({
      usageQuery: {
        intervalMinutes: 30,
        jitterMinutes: 5,
        queryOnStartup: false,
      },
    }),
  );
  const config = createConfig(home),
    p = config.read().usageQuery;
  assert.equal(p.autoMode, "fixed");
  assert.equal(p.jitterPercent, 17);
  assert.equal(normalizePolicy({ intervalMinutes: 30 }).jitterPercent, 17);
  assert.equal(p.queryOnStartup, false);
  assert.equal(p.minIntervalMinutes, 1);
  assert.equal(p.maxIntervalMinutes, 120);
  assert.equal("jitterMinutes" in p, false);
  config.save({ usageQuery: p });
  assert.deepEqual(createConfig(home).read().usageQuery, p);
  assert.equal(
    normalizePolicy({ intervalMinutes: 0, jitterMinutes: 30 }).autoMode,
    "off",
  );
  assert.equal(
    normalizePolicy({ intervalMinutes: 0, jitterMinutes: 30 }).jitterPercent,
    20,
  );
  for (const patch of [
    { minIntervalMinutes: 0 },
    { maxIntervalMinutes: 0 },
    { minIntervalMinutes: 10, maxIntervalMinutes: 5 },
    { autoMode: "bad" },
    { jitterPercent: 100 },
  ])
    assert.throws(() => validatePolicy({ ...p, ...patch }));
});
test("saved adaptive interval is clamped but old quota baselines are not restored", async (t) => {
  const f = fixture({ savedAdaptive: { currentIntervalMinutes: 1000 } });
  t.after(() => f.monitor.stop());
  assert.equal(f.current, 120);
  await f.query();
  assert.equal(f.current, 120);
  const before = f.monitor.nextAt;
  f.monitor.configure({
    ...f.monitor.policy,
    countdownAfterRefresh: { a: true },
  });
  assert.equal(f.monitor.nextAt, before);
  f.monitor.configure({ ...f.monitor.policy, autoMode: "off" });
  assert.equal(f.monitor.nextAt, null);
  assert.equal(f.current, 0);
});

test("window-set changes reset comparisons and full-quota validity honors the connection clock switch", () => {
  const { AdaptiveQuery } = require("../src/adaptive-query"),
    tracker = new AdaptiveQuery();
  const sample = (entries) => ({ identity: "a", values: new Map(entries) });
  tracker.evaluate(new Map([["a", sample([["5h", 90]])]]), ["a"], true);
  assert.equal(
    tracker.evaluate(
      new Map([
        [
          "a",
          sample([
            ["5h", 80],
            ["week", 70],
          ]),
        ],
      ]),
      ["a"],
      true,
    ),
    "keep",
  );
  const row = {
    connected: true,
    accountKey: "a",
    countdownAfterRefresh: false,
    windows: [{ windowId: "5h", remainingPercent: 100, resetAt: null }],
  };
  assert.ok(tracker.observation({ windows: [def] }, row, Date.now()));
  assert.equal(
    tracker.observation(
      { windows: [def] },
      { ...row, countdownAfterRefresh: true },
      Date.now(),
    ),
    null,
  );
});

test("explicit account-change failures invalidate the whole batch even if another source consumed", async (t) => {
  const f = fixture({
    ids: ["a", "b"],
    savedAdaptive: { currentIntervalMinutes: 20 },
  });
  t.after(() => f.monitor.stop());
  await f.query();
  f.values.set("a", 50);
  f.failures.set("b", {
    failure: { kind: "account-changed" },
    usage: { error: "changed" },
  });
  await f.query();
  assert.equal(f.current, 20);
});

test("a failed response retains enough baseline identity to recognize an account change on recovery", async (t) => {
  const f = fixture({
    ids: ["a", "b"],
    savedAdaptive: { currentIntervalMinutes: 20 },
  });
  t.after(() => f.monitor.stop());
  await f.query();
  f.failures.set("b", {
    failure: { kind: "network" },
    usage: { error: "offline" },
  });
  await f.query();
  f.failures.delete("b");
  f.identities.set("b", "new-account");
  f.values.set("a", 50);
  await f.query();
  assert.equal(f.current, 20);
});

test("automatic timer callbacks query once and rearm using the adjusted base", async (t) => {
  const f = fixture();
  t.after(() => f.monitor.stop());
  for (const expected of [1, 2]) {
    const [id, timer] = [...f.timers][0];
    f.timers.delete(id);
    f.advance();
    timer.fn();
    await new Promise(setImmediate);
    assert.equal(f.current, expected);
    assert.equal(f.timers.size, 1);
  }
  assert.equal(f.calls, 2);
  assert.equal(f.monitor.nextAt - f.now, 120000);
});
