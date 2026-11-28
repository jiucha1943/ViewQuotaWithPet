const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  { EventEmitter } = require("node:events"),
  { PassThrough, Writable } = require("node:stream");
const {
    validateDisplay,
    normalizeDisplay,
    modes,
  } = require("../src/quota-display"),
  { createConfig } = require("../src/config"),
  { createTaskbar } = require("../src/windows-taskbar");
test("display choices migrate old settings and persist explicit floating choice and position", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quota-display-"));
  try {
    fs.writeFileSync(
      path.join(dir, "settings.json"),
      JSON.stringify({ taskbarUsageVisible: false }),
    );
    const c = createConfig(dir);
    assert.deepEqual(c.read().quotaDisplay, {
      mode: "auto",
      floatingPosition: null,
    });
    assert.equal(c.read().taskbarUsageVisible, false);
    for (const mode of modes) {
      const display = validateDisplay({
        mode,
        floatingPosition: { x: -500, y: 20 },
      });
      c.save({ quotaDisplay: display });
      assert.deepEqual(createConfig(dir).read().quotaDisplay, display);
    }
    for (const invalid of [
      null,
      [],
      { mode: "adaptive" },
      { mode: "floating", floatingPosition: { x: 1.5, y: 0 } },
      { mode: "floating", floatingPosition: { x: 1e9, y: 0 } },
      { unknown: true },
    ])
      assert.throws(() => validateDisplay(invalid));
    assert.equal(normalizeDisplay({ mode: "invalid" }).mode, "auto");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("one native host switches display modes without quota reads; floating inputs and position are routed separately", () => {
  const sent = [],
    positions = [],
    statuses = [];
  let spawns = 0,
    clicks = 0,
    contexts = 0;
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.kill = () => {};
  child.stdin = new Writable({
    write(chunk, encoding, next) {
      sent.push(chunk.toString());
      next();
    },
  });
  const widget = createTaskbar({
    definitions: [],
    platform: "win32",
    spawnProcess: () => {
      spawns++;
      return child;
    },
    onClick: () => clicks++,
    onContextMenu: () => contexts++,
    onFloatingPosition: (p) => positions.push(p),
    onStatus: (s) => statuses.push(s),
  });
  const emit = (message) => child.stdout.write(JSON.stringify(message) + "\n");
  try {
    for (const mode of modes)
      widget.setDisplay({ mode, floatingPosition: null });
    assert.equal(spawns, 1);
    assert.equal(JSON.parse(sent.at(-1)).mode, "floating");
    emit({ type: "click", attached: true });
    assert.equal(clicks, 0);
    const floating = {
      attached: false,
      floating: true,
      parent: 0,
      child: false,
    };
    emit({ ...floating, type: "attached" });
    assert.ok(statuses.includes("floating"));
    emit({ ...floating, type: "click" });
    emit({
      ...floating,
      type: "contextmenu",
      x: 10,
      y: 20,
      width: 588,
      height: 40,
    });
    assert.equal(clicks, 1);
    assert.equal(contexts, 1);
    emit({ ...floating, type: "position", x: -300, y: 40 });
    emit({ ...floating, type: "position", x: 1e15, y: 40 });
    assert.deepEqual(positions, [{ x: -300, y: 40 }]);
    widget.setDisplay({ mode: "auto", floatingPosition: positions[0] });
    emit({ ...floating, type: "click" });
    assert.equal(clicks, 1);
    emit({ type: "click", attached: true, child: true });
    assert.equal(clicks, 2);
    assert.equal(spawns, 1);
    assert.throws(() => widget.setDisplay({ mode: "invalid" }));
  } finally {
    widget.dispose();
    child.emit("close", 0);
    child.stdout.destroy();
    child.stderr.destroy();
  }
});
