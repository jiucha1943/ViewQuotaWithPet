const { display, timestamp } = require("./quota");

// Only actual successful responses enter this baseline. Never use locally
// rounded percentages, moving countdowns or estimated refills as observations.
class AdaptiveQuery {
  constructor() {
    this.previous = new Map();
  }
  reset() {
    this.previous.clear();
  }
  observation(loader, row, now) {
    const windows = row.windows || [],
      identity = row.accountKey || row.source?.key;
    if (
      !identity ||
      !row.connected ||
      row.error ||
      row.failureKind ||
      row.paused ||
      !windows.length ||
      windows.some(
        (w) =>
          w.parseError ||
          !Number.isFinite(w.remainingPercent) ||
          w.remainingPercent < 0 ||
          w.remainingPercent > 100,
      )
    )
      return null;
    if (loader.windows?.length) {
      if (
        loader.windows.some(
          (def) =>
            display(
              windows.find((w) => w.windowId === def.id),
              def,
              row,
              now,
            ).status !== "ready",
        )
      )
        return null;
    } else if (windows.some((w) => timestamp(w.resetAt) == null)) return null;
    const values = new Map(
      windows.map((w) => [w.windowId, w.remainingPercent]),
    );
    if (values.size !== windows.length) return null;
    return { identity, values };
  }
  evaluate(observations, eligible, automaticOnly) {
    // Identity/window-set changes invalidate the whole comparison scope.
    const changedScope = [...observations].some(([id, current]) => {
      const old = this.previous.get(id);
      return (
        current &&
        old &&
        (old.identity !== current.identity ||
          old.values.size !== current.values.size ||
          [...current.values.keys()].some((key) => !old.values.has(key)))
      );
    });
    if (changedScope) this.reset();
    let consumed = false;
    let unchanged = automaticOnly && eligible.length > 0;
    for (const id of eligible) {
      const current = observations.get(id),
        old = this.previous.get(id);
      if (!current || !old) unchanged = false;
      else
        for (const [key, amount] of current.values) {
          const before = old.values.get(key);
          if (amount < before) consumed = true;
          if (amount !== before) unchanged = false;
        }
    }
    for (const [id, current] of observations) {
      if (current) this.previous.set(id, current);
      // A failure is not an observation. Retain the last successful identity
      // and values so recovery can still detect an account/window-set change.
    }
    return consumed ? "consumed" : unchanged ? "unchanged" : "keep";
  }
}
module.exports = { AdaptiveQuery };
