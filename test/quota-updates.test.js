const test = require("node:test");
const assert = require("node:assert/strict");
const { definitions } = require("../src/provider-definitions");
const { display } = require("../src/quota");
const { normalizePolicy, validatePolicy } = require("../src/usage-policy");
const { UsageMonitor } = require("../src/usage-scheduler");
const { taskbarRows } = require("../src/windows-taskbar");
const now = Date.parse("2026-11-28T00:00:00Z");
for (const provider of definitions)
  for (const window of provider.windows) {
    test(`${provider.id}/${window.id}: full quota uses declared clock behavior`, () => {
      const input = { remainingPercent: 100, resetAt: now + 3600000 };
      const before = display(input, window, {}, now),
        later = display(input, window, {}, now + 600000);
      assert.equal(before.status, "ready");
      if (provider.id !== "codex") {
        assert.notEqual(before.countdown, later.countdown);
        assert.ok(later.timePercent < before.timePercent);
      } else {
        assert.deepEqual(before, later);
        assert.equal(before.timePercent, 100);
        assert.equal(before.resetAt, null);
        assert.equal(before.countdownPaused, true);
        assert.equal(before.countdown, window.id === "5h" ? "5h 0m" : "7d 0h");
        assert.equal(
          display({ remainingPercent: 100, resetAt: null }, window, {}, now)
            .status,
          "ready",
        );
      }
      assert.equal(input.resetAt, now + 3600000);
    });
  }
test("rounded full percentage keeps counting; consumption resumes server deadline and expiry pauses local full quota", () => {
  const def = definitions[0].windows[0],
    partial = { remainingPercent: 99.6, resetAt: now + 3600000 };
  const value = display(partial, def, {}, now);
  assert.equal(value.remainingPercent, 100);
  assert.equal(value.countdownPaused, undefined);
  assert.equal(value.resetAt, partial.resetAt);
  const used = display(
    { remainingPercent: 80, resetAt: now + 300000 },
    def,
    {},
    now,
  );
  assert.equal(used.countdown, "5m");
  const full = display(
    { remainingPercent: 80, resetAt: now - 3600000 },
    def,
    {},
    now,
  );
  assert.equal(full.countdownPaused, true);
  assert.equal(full.countdown, "5h 0m");
  for (const row of [
    { loading: true },
    { error: "network" },
    { paused: "auth" },
    { failureKind: "parse" },
    { disabled: true },
  ])
    assert.notEqual(
      display({ remainingPercent: 100, resetAt: null }, def, row, now).status,
      "ready",
    );
});
test("taskbar values freeze only declared providers while Gemini time keeps moving", () => {
  const defs = definitions.map((d) => ({
    ...d,
    label: d.id,
    windows: d.windows.map((w) => ({ ...w, label: w.id, shortLabel: w.id })),
  }));
  const snapshot = {
    providers: defs.map((d) => ({
      id: d.id,
      windows: d.windows.map((w) => ({
        windowId: w.id,
        remainingPercent: 100,
        resetAt: now + 3600000,
      })),
    })),
  };
  const before = taskbarRows(snapshot, defs, now),
    after = taskbarRows(snapshot, defs, now + 600000);
  assert.deepEqual(before.slice(0, 2), after.slice(0, 2));
  assert.notDeepEqual(before.slice(2), after.slice(2));
});
function policy(intervalMinutes, jitterPercent) {
  return {
    intervalMinutes,
    jitterPercent,
    queryOnStartup: true,
    providers: { codex: true, agy: false, geminiWeb: false },
  };
}
test("percentage offsets validate independently of interval and migrate absolute offsets", () => {
  for (const n of [0, 1, 7, 30])
    for (const j of [0, 20, 99])
      assert.equal(validatePolicy(policy(n, j)).jitterPercent, j);
  for (const j of [-1, 100, 0.5, NaN])
    assert.throws(() => validatePolicy(policy(30, j)));
  assert.equal(
    normalizePolicy({ intervalMinutes: 30, jitterMinutes: 5 }).jitterPercent,
    17,
  );
  assert.equal(
    normalizePolicy({ intervalMinutes: 0, jitterMinutes: 5 }).jitterPercent,
    20,
  );
  assert.equal(
    normalizePolicy({ intervalMinutes: 1, jitterMinutes: 5 }).jitterPercent,
    99,
  );
});
function scheduler(interval, jitter, random) {
  const timers = new Map();
  let id = 0;
  const monitor = new UsageMonitor([{ id: "fixture", defaultEnabled: true }], {
    policy: { intervalMinutes: interval, jitterPercent: jitter },
    now: () => now,
    random: () => random,
    setTimer: (fn, delay) => {
      timers.set(++id, { fn, delay });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
  });
  monitor.start();
  return { monitor, timers };
}
test("proportional offsets use whole seconds, do not compound, and respect cooldown", () => {
  for (const [sample, delay] of [
    [0, 336000],
    [0.5, 420000],
    [1, 504000],
  ]) {
    const h = scheduler(7, 20, sample);
    assert.equal(h.monitor.nextAt, now + delay);
    assert.equal(h.monitor.snapshot().intervalMinutes, 7);
    h.monitor.resume();
    assert.equal(h.monitor.nextAt, now + delay);
    assert.equal(h.timers.size, 1);
    h.monitor.stop();
  }
  const h = scheduler(1, 99, 0);
  assert.equal([...h.timers.values()][0].delay, 30000);
  h.monitor.stop();
  const none = scheduler(7, 0, 0);
  assert.equal(none.monitor.nextAt, now + 420000);
  none.monitor.stop();
});
