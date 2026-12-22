// Shared pure quota contract and presentation: no I/O and no mutation of query results.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.quota = factory();
})(typeof window === "object" ? window : globalThis, function () {
  function countdown(ms) {
    const m = Math.floor(ms / 60000);
    if (m < 1) return "<1m";
    if (m >= 1440)
      return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
    if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
    return `${m}m`;
  }
  function timestamp(value) {
    if (typeof value === "number")
      return Number.isFinite(value) && value > 0 && value <= 8640000000000000
        ? value
        : null;
    if (
      typeof value !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(
        value,
      )
    )
      return null;
    const n = Date.parse(value);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  function validateResult(result, definition) {
    if (
      !result ||
      !Array.isArray(result.windows) ||
      result.windows.length > 128
    )
      throw Error("parse");
    const ids = new Set(definition.windows.map((w) => w.id)),
      seen = new Set();
    for (const w of result.windows) {
      if (!w || !ids.has(w.windowId) || seen.has(w.windowId))
        throw Error("parse");
      seen.add(w.windowId);
      if (
        w.remainingPercent != null &&
        (typeof w.remainingPercent !== "number" ||
          !Number.isFinite(w.remainingPercent) ||
          w.remainingPercent < 0 ||
          w.remainingPercent > 100)
      )
        throw Error("parse");
      if (w.resetAt != null && timestamp(w.resetAt) == null)
        throw Error("parse");
    }
    return {
      ...result,
      windows: result.windows.map((w) => ({
        ...w,
        resetAt: timestamp(w.resetAt),
      })),
    };
  }
  function display(window, definition, row = {}, now = Date.now()) {
    const empty = {
      status: "unavailable",
      remainingPercent: null,
      resetAt: null,
      timePercent: null,
      countdown: null,
    };
    if (row.loading) return { ...empty, status: "loading" };
    if (row.failureKind === "parse" || window?.parseError)
      return { ...empty, status: "error" };
    if (row.disabled || row.paused || row.error || !window) return empty;
    const percent = window.remainingPercent,
      reset = timestamp(window.resetAt),
      duration = definition.durationMs;
    if (
      typeof percent !== "number" ||
      !Number.isFinite(percent) ||
      percent < 0 ||
      percent > 100
    )
      return percent == null ? empty : { ...empty, status: "error" };
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(now))
      return empty;
    const fullAndPaused = () => ({
      status: "ready",
      remainingPercent: 100,
      resetAt: null,
      timePercent: 100,
      countdown: countdown(duration),
      countdownPaused: true,
    });
    // Full quota is a provider-declared idle display state, not an active deadline.
    // Compare the source value before rounding (99.6% must keep counting).
    const pauseWhenFull =
      typeof row.countdownAfterRefresh === "boolean"
        ? !row.countdownAfterRefresh
        : definition.pauseWhenFull;
    if (pauseWhenFull && percent === 100) return fullAndPaused();
    if (reset == null || reset - now > duration) return empty;
    if (now >= reset && definition.resetMode !== "fixed") return empty;
    const cycles = now >= reset ? Math.floor((now - reset) / duration) + 1 : 0,
      deadline = reset + cycles * duration;
    if (pauseWhenFull && cycles > 0) return fullAndPaused();
    return {
      status: "ready",
      remainingPercent: cycles ? 100 : Math.round(percent),
      resetAt: deadline,
      timePercent: Math.max(
        0,
        Math.min(100, ((deadline - now) / duration) * 100),
      ),
      countdown: countdown(deadline - now),
    };
  }
  return { countdown, timestamp, validateResult, display };
});
