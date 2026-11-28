const windows = (pauseWhenFull = false) => [
  {
    id: "5h",
    labelKey: "period.fiveHour",
    shortLabelKey: "period.shortFiveHour",
    durationMs: 300 * 60000,
    resetMode: "fixed",
    pauseWhenFull,
  },
  {
    id: "week",
    labelKey: "period.week",
    shortLabelKey: "period.shortWeek",
    durationMs: 10080 * 60000,
    resetMode: "fixed",
    pauseWhenFull,
  },
];
const definitions = [
  {
    id: "codex",
    nameKey: "provider.codex",
    defaultEnabled: true,
    icon: {
      type: "image",
      dark: "openai-blossom-white-64.png",
      light: "openai-blossom-black-64.png",
    },
    windows: windows(true),
  },
  {
    id: "agy",
    nameKey: "provider.agy",
    defaultEnabled: false,
    icon: { type: "letter", text: "A", color: "#5FD1BF" },
    windows: windows(true),
  },
  {
    id: "geminiWeb",
    nameKey: "provider.geminiWeb",
    defaultEnabled: false,
    connection: { pairing: true },
    icon: { type: "star", color: "#AB80D7" },
    windows: windows(),
  },
];
module.exports = { definitions };
