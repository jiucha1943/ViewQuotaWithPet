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
  // Fixed v3 extension default, independent of base-row timings and fallbacks.
  const extensionFrameDurationMs = 155;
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
  Object.freeze(slots);
  Object.freeze(counts);
  for (const row of timings) Object.freeze(row);
  Object.freeze(timings);
  return { slots, counts, timings, baseClips, extensionFrameDurationMs };
});
