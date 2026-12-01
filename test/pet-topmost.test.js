const test = require("node:test"),
  assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PetTopmost } = require("../src/pets/topmost");
function fixture() {
  const win = new EventEmitter(),
    calls = [];
  let tick,
    enabled = true,
    visible = true,
    destroyed = false,
    cleared = 0;
  Object.assign(win, {
    isVisible: () => visible,
    isDestroyed: () => destroyed,
    // This deliberately stays true after simulated native demotion.
    isAlwaysOnTop: () => true,
    setAlwaysOnTop: (...args) => {
      calls.push(["level", ...args]);
      win.emit("show");
    },
    moveTop: () => calls.push(["raise"]),
  });
  const guard = new PetTopmost(win, {
    enabled: () => enabled,
    setTimer: (fn, ms) => {
      assert.equal(ms, 2000);
      tick = fn;
      return 1;
    },
    clearTimer: () => cleared++,
  });
  return {
    win,
    calls,
    guard,
    tick: () => tick(),
    enable: (v) => (enabled = v),
    show: (v) => (visible = v),
    destroy: () => (destroyed = true),
    cleared: () => cleared,
  };
}
test("topmost repair forces native reapplication even when Electron still reports true, without focus or geometry calls", () => {
  const h = fixture();
  h.tick();
  assert.deepEqual(h.calls, [
    ["level", false],
    ["level", true, "screen-saver"],
    ["raise"],
  ]);
  h.calls.length = 0;
  h.win.emit("show");
  assert.equal(h.calls.length, 3);
  h.guard.dispose();
});
test("topmost maintenance respects hidden/disabled/destroyed windows and releases timer and events", () => {
  const h = fixture();
  h.show(false);
  h.tick();
  h.win.emit("show");
  assert.equal(h.calls.length, 0);
  h.show(true);
  h.enable(false);
  h.tick();
  assert.equal(h.calls.length, 0);
  h.enable(true);
  h.destroy();
  h.tick();
  assert.equal(h.calls.length, 0);
  h.win.emit("closed");
  h.guard.dispose();
  h.tick();
  assert.equal(h.cleared(), 1);
  assert.equal(h.win.listenerCount("show"), 0);
  assert.equal(h.win.listenerCount("closed"), 0);
});
