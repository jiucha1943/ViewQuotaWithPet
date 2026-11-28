(function (root, factory) {
  const value = factory();
  if (typeof module === "object" && module.exports) module.exports = value;
  else root.petContract = value;
})(typeof globalThis === "object" ? globalThis : this, () => {
  const slots = [
    "idle",
    "running-right",
    "running-left",
    "waving",
    "jumping",
    "failed",
    "waiting",
    "running",
    "review",
  ];
  const counts = [6, 8, 8, 4, 5, 8, 6, 6, 6];
  const timings = [
    [280, 110, 110, 140, 140, 320],
    [120, 120, 120, 120, 120, 120, 120, 220],
    [120, 120, 120, 120, 120, 120, 120, 220],
    [140, 140, 140, 280],
    [140, 140, 140, 140, 280],
    [140, 140, 140, 140, 140, 140, 140, 240],
    [150, 150, 150, 150, 150, 260],
    [120, 120, 120, 120, 120, 220],
    [150, 150, 150, 150, 150, 280],
  ];
  const fallback = {
    Idle: "idle",
    DragRight: "running-right",
    DragLeft: "running-left",
    Waving: "waving",
    Jumping: "jumping",
    Failed: "failed",
    Running: "running",
    UseUp: "failed",
    LongBreak: "waiting",
    EndBreak: "jumping",
  };
  const loops = new Set([
    "Idle",
    "LongBreak",
    "DragRight",
    "DragLeft",
    "Running",
  ]);
  function baseClips(sheet, frameCounts = counts) {
    return Object.fromEntries(
      slots.map((name, row) => [
        name,
        {
          sheet,
          frames: Array.from({ length: frameCounts[row] }, (_, col) => ({
            x: col * 192,
            y: row * 208,
            width: 192,
            height: 208,
            durationMs:
              col === frameCounts[row] - 1
                ? timings[row].at(-1)
                : timings[row][Math.min(col, timings[row].length - 2)],
          })),
        },
      ]),
    );
  }
  function resolve(pack, name) {
    if (!Object.hasOwn(fallback, name))
      throw Error("Unknown animation: " + name);
    const clip = pack.extensions?.[name] || pack.clips[fallback[name]];
    if (!clip) throw Error("Missing animation: " + name);
    return {
      ...clip,
      name,
      resolved: pack.extensions?.[name] ? name : fallback[name],
      loop: loops.has(name),
      durationMs: clip.frames.reduce((n, f) => n + f.durationMs, 0),
    };
  }
  return { slots, counts, timings, fallback, loops, baseClips, resolve };
});
