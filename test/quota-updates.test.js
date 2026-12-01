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
      if (provider.id === "geminiWeb") {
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
  assert.deepEqual(before.slice(0, 4), after.slice(0, 4));
  assert.notDeepEqual(before.slice(4), after.slice(4));
});
function policy(intervalMinutes, jitterMinutes) {
  return {
    intervalMinutes,
    jitterMinutes,
    queryOnStartup: true,
    providers: { codex: true, agy: false, geminiWeb: false },
  };
}
test("whole-minute intervals and custom jitter validate, including zero interval and equal bounds", () => {
  for (const n of [0, 1, 7, 15, 31, 90])
    for (const j of [0, n])
      assert.equal(validatePolicy(policy(n, j)).jitterMinutes, j);
  assert.equal(validatePolicy(policy(0, 90)).jitterMinutes, 90);
  for (const [n, j] of [
    [1, 2],
    [7, 8],
    [7, -1],
    [7, 0.5],
    [7, NaN],
  ])
    assert.throws(() => validatePolicy(policy(n, j)));
  assert.equal(normalizePolicy({ intervalMinutes: 30 }).jitterMinutes, 5);
  assert.equal(normalizePolicy({ intervalMinutes: 2 }).jitterMinutes, 2);
  assert.equal(
    normalizePolicy({ intervalMinutes: 2, jitterMinutes: 10 }).jitterMinutes,
    2,
  );
});
function scheduler(interval, jitter, random) {
  const timers = new Map();
  let id = 0;
  const monitor = new UsageMonitor([{ id: "fixture", defaultEnabled: true }], {
    policy: { intervalMinutes: interval, jitterMinutes: jitter },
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
test("configured jitter changes actual schedule, zero is deterministic, equality never schedules a busy loop", () => {
  for (const [sample, delay] of [
    [0, 5 * 60000],
    [0.5, 7 * 60000],
    [1, 9 * 60000],
  ]) {
    const h = scheduler(7, 2, sample);
    assert.equal(h.monitor.snapshot().nextAt, now + delay);
    h.monitor.stop();
  }
  const none = scheduler(7, 0, 0);
  assert.equal(none.monitor.nextAt, now + 7 * 60000);
  none.monitor.stop();
  const equal = scheduler(1, 1, 0);
  assert.equal([...equal.timers.values()][0].delay, 30000);
  equal.monitor.stop();
  const changed = scheduler(7, 2, 0);
  changed.monitor.configure({ ...changed.monitor.policy, jitterMinutes: 1 });
  assert.equal(changed.monitor.nextAt, now + 6 * 60000);
  assert.equal(changed.timers.size, 1);
  changed.monitor.stop();
});
