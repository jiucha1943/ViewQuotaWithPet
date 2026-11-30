const test = require("node:test"),
  assert = require("node:assert/strict"),
  { EventEmitter } = require("node:events");
const { baseClips } = require("../src/pets/contract"),
  { ClipResources } = require("../src/pets/clip-resources"),
  {
    resolveAnimation: resolve,
    definitions,
  } = require("../src/pets/animations"),
  { PetPlayer } = require("../src/pets/player"),
  { QuotaAnimations } = require("../src/pets/events"),
  { RandomActions } = require("../src/pets/random"),
  { PetPointer } = require("../src/pets/pointer"),
  { validatePet, defaults } = require("../src/pets/config");
const { createConfig } = require("../src/config"),
  { UsageMonitor } = require("../src/usage-scheduler");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const clips = baseClips("sheet.png");
const pack = new ClipResources({ id: "fixture", clips });
function clock() {
  let time = 1000000,
    id = 0;
  const timers = new Map();
  return {
    now: () => time,
    setTimer: (fn, ms) => {
      timers.set(++id, { fn, at: time + ms });
      return id;
    },
    clearTimer: (key) => timers.delete(key),
    advance: (ms) => {
      const end = time + ms;
      for (;;) {
        const next = [...timers]
          .filter(([, v]) => v.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        time = next[1].at;
        timers.delete(next[0]);
        next[1].fn();
      }
      time = end;
    },
    timers,
  };
}
test("nine-row fallback keeps requested semantics and rejects unknown names", () => {
  for (const name of Object.keys(definitions))
    assert.equal(resolve(pack, name).name, name);
  assert.equal(resolve(pack, "UseUp").resolved, "failed");
  assert.equal(resolve(pack, "UseUp").loop, false);
  assert.equal(resolve(pack, "LongBreak").resolved, "waiting");
  assert.equal(resolve(pack, "LongBreak").loop, true);
  assert.equal(resolve(pack, "EndBreak").resolved, "jumping");
  assert.throws(() => resolve(pack, "unregistered"));
  const custom = new ClipResources({
    id: "custom",
    clips: { ...clips, "use-up": clips.idle },
  });
  assert.equal(resolve(custom, "UseUp").resolved, "use-up");
  assert.equal(resolve(custom, "UseUp").loop, false);
});
test("player arbitration, repeat, current base and owned cancellation prevent replay", () => {
  const c = clock(),
    p = new PetPlayer(pack, c);
  const running = p.request("Query");
  c.advance(50);
  assert.equal(p.request("Query"), running);
  assert.equal(p.active.startedAt, 1000000);
  p.request("Clicked", "user");
  assert.equal(p.request("Failed"), null);
  p.cancel(running);
  assert.equal(p.active.name, "Clicked");
  p.setBase("LongBreak");
  c.advance(1000);
  assert.equal(p.snapshot().name, "LongBreak");
  assert.equal(p.active, null);
  p.beginDrag();
  assert.equal(p.request("DoubleClicked", "user"), null);
  p.drag(-1);
  assert.equal(p.snapshot().name, "DragLeft");
  p.drag(0);
  assert.equal(p.snapshot().name, "LongBreak");
  assert.equal(p.request("Failed"), null);
  p.endDrag();
  p.request("Failed");
  p.setVisible(false);
  assert.equal(p.active, null);
  assert.equal(p.request("Clicked", "user"), null);
  p.setVisible(true);
  assert.equal(p.snapshot().name, "LongBreak");
  p.dispose();
});
function observation() {
  const c = clock(),
    p = new PetPlayer(pack, c),
    m = new EventEmitter(),
    defs = ["a", "b"].map((id) => ({
      id,
      windows: [
        {
          id: "5h",
          durationMs: 18000000,
          pauseWhenFull: true,
          resetMode: "fixed",
        },
      ],
    })),
    events = new QuotaAnimations(m, p, defs, { ...c, longBreakMinutes: 180 });
  const batch = (
    a = 50,
    b = 50,
    { ids = ["a", "b"], error = false, identity = "account-a" } = {},
  ) => {
    m.emit("query-started");
    m.emit("query-finished", {
      providerIds: ids,
      snapshot: {
        policy: { providers: { a: true, b: true } },
        providers: defs.map((d, i) => ({
          id: d.id,
          connected: true,
          accountKey: i ? "account-b" : identity,
          error: error && i ? "offline" : null,
          windows: [
            {
              windowId: "5h",
              remainingPercent: i ? b : a,
              resetAt: c.now() + 10000,
            },
          ],
        })),
      },
    });
  };
  return { c, p, m, events, batch };
}
test("whole enabled set enters break only on complete queried proof; refill does not end break", () => {
  const { c, p, batch, events } = observation();
  batch();
  c.advance(3 * 3600000);
  assert.equal(p.base, "Idle");
  batch(50, 50, { ids: ["a"] });
  assert.equal(p.base, "Idle");
  batch();
  assert.equal(p.base, "LongBreak");
  batch(100, 100);
  assert.equal(p.base, "LongBreak");
  batch(5, 100);
  assert.equal(p.base, "Idle");
  assert.equal(p.active.name, "EndBreak");
  c.advance(2000);
  batch(5, 100);
  assert.equal(p.active.name, "UseUp");
  events.dispose();
  p.dispose();
});
test("failure branch excludes EndBreak and UseUp, but successful partial consumption updates base", () => {
  const { c, p, batch, events } = observation();
  batch();
  c.advance(3 * 3600000);
  batch();
  assert.equal(p.base, "LongBreak");
  batch(50, 50, { error: true });
  assert.equal(p.base, "LongBreak");
  assert.equal(p.active.name, "Failed");
  batch(4, 50, { error: true });
  assert.equal(p.base, "Idle");
  assert.equal(p.active.name, "Failed");
  assert.equal(events.since, null);
  c.advance(4 * 3600000);
  batch(4, 50);
  assert.equal(p.base, "Idle");
  c.advance(3 * 3600000);
  batch(4, 50);
  assert.equal(p.base, "LongBreak");
  events.dispose();
  p.dispose();
});
test("identity and scope resets never emit EndBreak; local rollovers do not observe consumption", () => {
  const { c, p, m, batch, events } = observation();
  batch();
  c.advance(3 * 3600000);
  batch();
  assert.equal(p.base, "LongBreak");
  batch(2, 50, { identity: "different" });
  assert.equal(p.base, "Idle");
  assert.equal(p.active.name, "UseUp");
  m.emit("observation-reset");
  assert.equal(events.since, null);
  assert.equal(events.previous.size, 0);
  assert.equal(p.base, "Idle");
  c.advance(10000000);
  assert.equal(p.base, "Idle");
  events.dispose();
  p.dispose();
});
test("partial observations cannot start the whole-system inactivity baseline", () => {
  const { c, p, batch, events } = observation();
  batch(50, 50, { ids: ["a"] });
  c.advance(4 * 3600000);
  batch(40, 50, { ids: ["a"] });
  assert.equal(events.since, null);
  c.advance(4 * 3600000);
  batch(40, 50);
  assert.equal(p.base, "Idle");
  assert.equal(events.since, c.now());
  events.dispose();
  p.dispose();
});
test("an explicit account-changed failure invalidates break even without a readable new identity", () => {
  const { c, p, m, batch, events } = observation();
  batch();
  c.advance(3 * 3600000);
  batch();
  assert.equal(p.base, "LongBreak");
  m.emit("query-finished", {
    providerIds: ["a"],
    snapshot: {
      policy: { providers: { a: true, b: true } },
      providers: [
        {
          id: "a",
          connected: false,
          error: "changed",
          failureKind: "account-changed",
          windows: [],
        },
      ],
    },
  });
  assert.equal(p.base, "Idle");
  assert.equal(p.active.name, "Failed");
  assert.equal(events.since, null);
  events.dispose();
  p.dispose();
});
test("query completion cannot cancel a user animation and hidden results are not replayed", () => {
  const { c, p, m, batch, events } = observation();
  m.emit("query-started");
  p.request("Clicked", "user");
  m.emit("query-finished", { providerIds: [], snapshot: {} });
  assert.equal(p.active.name, "Clicked");
  c.advance(1000);
  assert.equal(p.active, null);
  p.setVisible(false);
  batch(3, 3);
  p.setVisible(true);
  assert.equal(p.active, null);
  events.dispose();
  p.dispose();
});
test("random attempts reschedule after busy skip, interruption, hidden and wake", () => {
  const c = clock(),
    p = new PetPlayer(pack, c),
    settings = { ...defaults, randomMinMinutes: 1, randomMaxMinutes: 1 };
  const r = new RandomActions(p, settings, { ...c, random: () => 0 });
  p.request("Query");
  c.advance(60000);
  assert.equal(p.active.name, "Query");
  p.cancel(p.active.token);
  c.advance(60000);
  assert.equal(p.active.name, "Random1");
  assert.equal(p.active.source, "random");
  p.request("DoubleClicked", "user");
  c.advance(60000);
  assert.equal(p.active.source, "random");
  p.setVisible(false);
  r.schedule();
  assert.equal(r.timer, null);
  p.setVisible(true);
  r.schedule();
  c.advance(59999);
  assert.equal(p.active, null);
  c.advance(1);
  assert.equal(p.active.source, "random");
  r.dispose();
  p.dispose();
});
test("single/double click, drag control and long press are mutually exclusive", () => {
  const c = clock(),
    p = new PetPlayer(pack, c);
  let moves = 0,
    saves = 0;
  const pointer = new PetPointer(p, {
    ...c,
    move: () => moves++,
    persist: () => saves++,
  });
  const q = { x: 0, y: 0 };
  pointer.down(q);
  c.advance(20);
  pointer.up(q);
  assert.equal(p.active, null);
  c.advance(500);
  assert.equal(p.active.name, "Clicked");
  c.advance(1000);
  pointer.down(q);
  pointer.up(q);
  c.advance(100);
  pointer.down(q);
  pointer.up(q);
  assert.equal(p.active.name, "DoubleClicked");
  c.advance(1000);
  assert.equal(p.active, null);
  pointer.down(q);
  pointer.motion({ x: 10, y: 0 });
  assert.equal(p.active.name, "DragRight");
  assert.equal(p.request("Failed"), null);
  c.advance(120);
  assert.equal(p.active, null);
  assert.equal(p.dragging, true);
  pointer.up({ x: 10, y: 0 });
  c.advance(1000);
  assert.equal(p.active, null);
  assert.equal(saves, 1);
  assert.ok(moves > 0);
  pointer.down(q);
  c.advance(600);
  pointer.up(q);
  c.advance(1000);
  assert.equal(p.active, null);
  pointer.cancel();
  p.dispose();
});
test("click and double-click independently restart shared fallback art and keep random scheduling alive", () => {
  for (const [sample, randomName, userName] of [
    [0, "Random1", "Clicked"],
    [0.75, "Random2", "DoubleClicked"],
  ]) {
    const c = clock(),
      p = new PetPlayer(pack, c),
      r = new RandomActions(
        p,
        { ...defaults, randomMinMinutes: 1, randomMaxMinutes: 1 },
        { ...c, random: () => sample },
      );
    c.advance(60000);
    assert.equal(p.active.name, randomName);
    const { startedAt, token } = p.active;
    const resolved = p.snapshot().clip.resolved;
    c.advance(100);
    p.request(userName, "user");
    assert.equal(p.active.name, userName);
    assert.equal(p.active.source, "user");
    assert.notEqual(p.active.token, token);
    assert.equal(p.active.startedAt, startedAt + 100);
    assert.equal(p.snapshot().clip.resolved, resolved);
    const duration = p.snapshot().clip.durationMs;
    c.advance(duration);
    assert.equal(p.active, null);
    c.advance(60000 - duration);
    assert.equal(p.active.name, randomName);
    assert.equal(p.active.source, "random");
    r.dispose();
    p.dispose();
  }
});
test("second press reserves double-click decision and never emits the first wave while held", () => {
  const c = clock(),
    p = new PetPlayer(pack, c),
    pointer = new PetPointer(p, c),
    q = { x: 0, y: 0 };
  pointer.down(q);
  pointer.up(q);
  c.advance(450);
  pointer.down(q);
  c.advance(100);
  assert.equal(p.active, null);
  pointer.up(q);
  assert.equal(p.active.name, "DoubleClicked");
  pointer.cancel();
  p.dispose();
});
test("animation configuration validates ranges and survives fresh config instance", () => {
  assert.throws(() => validatePet({ ...defaults, randomMinMinutes: 31 }));
  assert.throws(() => validatePet({ ...defaults, scale: 0 }));
  assert.throws(() => validatePet({ ...defaults, longBreakMinutes: 0 }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-pet-config-"));
  try {
    const config = createConfig(dir),
      pet = {
        ...defaults,
        selectedId: "nappy-owl",
        position: { x: -100, y: 20 },
        scale: 1.5,
        randomEnabled: false,
      };
    config.save({ pet });
    assert.deepEqual(createConfig(dir).read().pet, pet);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("overlapping actual requests create one batch; cooldown and disabled attempts create none", async () => {
  const c = clock(),
    resolvers = {},
    loaders = ["a", "b"].map((id) => ({
      id,
      defaultEnabled: true,
      load: () => new Promise((r) => (resolvers[id] = r)),
    })),
    m = new UsageMonitor(loaders, {
      ...c,
      policy: { intervalMinutes: 0, providers: { a: true, b: true } },
    });
  const starts = [],
    ends = [];
  m.on("query-started", (b) => starts.push(b));
  m.on("query-finished", (b) => ends.push(b));
  m.start();
  const first = m.refresh({ providerIds: ["a"] }),
    shared = m.refresh({ providerIds: ["a", "b"] });
  await Promise.resolve();
  assert.equal(starts.length, 1);
  resolvers.a({ usage: { windows: [] } });
  await Promise.resolve();
  assert.equal(ends.length, 0);
  resolvers.b({ usage: { windows: [] } });
  await Promise.all([first, shared]);
  assert.equal(ends.length, 1);
  assert.deepEqual(ends[0].providerIds, ["a", "b"]);
  await m.refresh();
  assert.equal(starts.length, 1);
  m.configure({ intervalMinutes: 0, providers: { a: false, b: false } });
  await m.refresh();
  assert.equal(starts.length, 1);
  m.stop();
});
