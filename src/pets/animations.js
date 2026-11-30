(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.petAnimations = factory();
})(globalThis, () => {
  // Playback rules belong to business animations, never to fallback clips.
  const definitions = Object.freeze(
    Object.fromEntries(
      Object.entries({
        Idle: { clip: "idle", loop: true, base: true },
        DragRight: { clip: "drag-right", loop: true, drag: true },
        DragLeft: { clip: "drag-left", loop: true, drag: true },
        Greeting: { clip: "greeting", loop: false },
        Clicked: { clip: "clicked", loop: false },
        DoubleClicked: { clip: "double-clicked", loop: false },
        Failed: { clip: "failed", loop: false },
        Query: { clip: "query", loop: true },
        Random1: { clip: "random1", loop: false },
        Random2: { clip: "random2", loop: false },
        UseUp: { clip: "use-up", loop: false },
        LongBreak: { clip: "long-break", loop: true, base: true },
        EndBreak: { clip: "end-break", loop: false },
      }).map(([name, value]) => [name, Object.freeze(value)]),
    ),
  );
  function getAnimation(name) {
    if (!Object.hasOwn(definitions, name))
      throw Error("Unknown animation: " + name);
    return definitions[name];
  }
  function resolveAnimation(resources, name) {
    const animation = getAnimation(name),
      clip = resources.findExit(animation.clip);
    if (!clip) throw Error("Missing animation clip: " + animation.clip);
    return { ...clip, name, loop: animation.loop };
  }
  return { definitions, getAnimation, resolveAnimation };
});
