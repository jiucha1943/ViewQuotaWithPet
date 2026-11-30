const test = require("node:test"),
  assert = require("node:assert/strict");
const { slots, baseClips } = require("../src/pets/contract"),
  {
    ClipRegistry,
    clipRegistry,
    ClipResources,
  } = require("../src/pets/clip-resources"),
  { definitions, resolveAnimation } = require("../src/pets/animations"),
  { PetPlayer } = require("../src/pets/player");
const clips = baseClips("base.png");
test("registry fixes nine null roots; extensions must point to an earlier registered name", () => {
  const registry = new ClipRegistry();
  assert.deepEqual(
    registry.entries(),
    slots.map((name) => [name, null]),
  );
  registry.register("use-up", "failed").register("use-up-critical", "use-up");
  for (const args of [
    ["use-up", "failed"],
    ["failed", null],
    ["other", null],
    ["self", "self"],
    ["future", "not-yet"],
    ["UpperCase", "failed"],
    ["bad--name", "failed"],
  ])
    assert.throws(() => registry.register(...args));
  const entries = registry.entries();
  entries[0][1] = "use-up";
  assert.equal(registry.parent("idle"), null);
  assert.equal(registry.has("future"), false);
});
test("resource lookup chooses exact, closest available ancestor, then root along one chain", () => {
  const registry = new ClipRegistry()
    .register("use-up", "failed")
    .register("use-up-critical", "use-up");
  const pack = { id: "plain", clips };
  const root = new ClipResources(pack, registry);
  assert.deepEqual(root.findExit("use-up-critical").path, [
    "use-up-critical",
    "use-up",
    "failed",
  ]);
  assert.equal(root.findExit("use-up-critical").resolved, "failed");
  const intermediate = new ClipResources(
    { ...pack, clips: { ...clips, "use-up": clips.jumping } },
    registry,
  );
  assert.equal(intermediate.findExit("use-up-critical").resolved, "use-up");
  const exact = new ClipResources(
    {
      ...pack,
      clips: {
        ...clips,
        "use-up": clips.jumping,
        "use-up-critical": clips.waving,
      },
    },
    registry,
  );
  assert.equal(exact.findExit("use-up-critical").resolved, "use-up-critical");
  assert.deepEqual(exact.findExit("use-up-critical").path, ["use-up-critical"]);
  assert.equal(root.findExit("UseUp"), null);
  assert.equal(root.findExit(null), null);
  assert.equal(root.findExit("unknown"), null);
});
test("resource collections require all roots, reject unregistered clips and do not carry playback policy", () => {
  const missing = { ...clips };
  delete missing.review;
  assert.throws(
    () => new ClipResources({ clips: missing }),
    /Missing base clip/,
  );
  assert.throws(
    () => new ClipResources({ clips: { ...clips, unknown: clips.idle } }),
    /Unregistered/,
  );
  const source = {
      ...clips,
      idle: {
        ...clips.idle,
        frames: clips.idle.frames.map((f) => ({ ...f })),
        loop: false,
      },
    },
    resources = new ClipResources({ id: "test", clips: source });
  assert.equal(Object.hasOwn(resources.findExit("idle"), "loop"), false);
  source.idle.frames[0] = { ...source.idle.frames[0], durationMs: 9999 };
  assert.equal(resources.findExit("idle").frames[0].durationMs, 280);
});

test("behavior clips use independent targets and the registered random chains select the closest resource", () => {
  assert.equal(clipRegistry.entries().length, 20);
  assert.equal(Object.keys(definitions).length, 13);
  const generic = new ClipResources({ id: "generic", clips });
  for (const [name, expected] of [
    ["Greeting", ["greeting", "waving"]],
    ["Clicked", ["clicked", "waving"]],
    ["DoubleClicked", ["double-clicked", "jumping"]],
    ["Query", ["query", "review"]],
    ["Random1", ["random1", "clicked", "waving"]],
    ["Random2", ["random2", "double-clicked", "jumping"]],
    ["EndBreak", ["end-break", "jumping"]],
  ])
    assert.deepEqual(resolveAnimation(generic, name).path, expected);
  assert.equal(resolveAnimation(generic, "Query").loop, true);
  for (const oldName of ["Waving", "Jumping", "Running"])
    assert.throws(
      () => resolveAnimation(generic, oldName),
      /Unknown animation/,
    );

  const intermediate = new ClipResources({
    id: "intermediate",
    clips: { ...clips, clicked: clips.failed, "double-clicked": clips.review },
  });
  assert.deepEqual(resolveAnimation(intermediate, "Random1").path, [
    "random1",
    "clicked",
  ]);
  assert.deepEqual(resolveAnimation(intermediate, "Random2").path, [
    "random2",
    "double-clicked",
  ]);
  assert.equal(resolveAnimation(intermediate, "Greeting").resolved, "waving");
  assert.equal(resolveAnimation(intermediate, "EndBreak").resolved, "jumping");

  const specific = new ClipResources({
    id: "specific",
    clips: {
      ...clips,
      clicked: clips.failed,
      "double-clicked": clips.review,
      greeting: clips.idle,
      query: clips.running,
      random1: clips.jumping,
      random2: clips.waiting,
    },
  });
  for (const name of [
    "Greeting",
    "Clicked",
    "DoubleClicked",
    "Query",
    "Random1",
    "Random2",
  ])
    assert.equal(
      resolveAnimation(specific, name).resolved,
      definitions[name].clip,
    );
});
test("animation definitions keep loop, default and drag rules independent of selected fallback", () => {
  const resources = new ClipResources({ id: "generic", clips });
  for (const [name, definition] of Object.entries(definitions)) {
    const clip = resolveAnimation(resources, name);
    assert.equal(clip.requested, definition.clip);
    assert.equal(clip.loop, definition.loop);
    assert.ok(clip.durationMs > 0);
  }
  assert.equal(resolveAnimation(resources, "UseUp").loop, false);
  assert.equal(resolveAnimation(resources, "LongBreak").loop, true);
  assert.equal(definitions.DragRight.drag, true);
  assert.equal(definitions.LongBreak.base, true);
  assert.throws(
    () => resolveAnimation(resources, "Review"),
    /Unknown animation/,
  );
});
test("switching resources re-resolves exact clips and missing requests leave active playback intact", () => {
  const first = new ClipResources({ id: "first", clips }),
    second = new ClipResources({
      id: "second",
      clips: { ...clips, "use-up": clips.waving },
    });
  const player = new PetPlayer(first);
  player.setBase("LongBreak");
  player.setResources(second);
  player.request("UseUp");
  assert.equal(player.snapshot().clip.resolved, "use-up");
  assert.equal(player.snapshot().clip.durationMs, 700);
  const token = player.active.token;
  assert.throws(() => player.request("NoSuchAnimation"));
  assert.equal(player.active.token, token);
  assert.throws(
    () => player.setResources({ id: "broken", findExit: () => null }),
    /Missing animation clip/,
  );
  assert.equal(player.resources.id, "second");
  assert.equal(player.active.token, token);
  player.setResources(first);
  assert.equal(player.base, "LongBreak");
  assert.equal(player.active, null);
  player.request("UseUp");
  assert.equal(player.snapshot().clip.resolved, "failed");
  player.dispose();
});
