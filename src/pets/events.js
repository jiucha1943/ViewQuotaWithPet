const quota = require("../quota");
class QuotaAnimations {
  constructor(
    monitor,
    player,
    definitions,
    { longBreakMinutes = 180, now = Date.now } = {},
  ) {
    Object.assign(this, {
      monitor,
      player,
      definitions,
      longBreakMinutes,
      now,
    });
    this.previous = new Map();
    this.since = null;
    this.runningToken = null;
    this.started = () => {
      this.runningToken = player.request("Running", "event");
    };
    this.finished = (batch) => this.observe(batch);
    this.invalidated = () => this.reset();
    monitor.on("query-started", this.started);
    monitor.on("query-finished", this.finished);
    monitor.on("observation-reset", this.invalidated);
  }
  reset() {
    this.previous.clear();
    this.since = null;
    this.player.setBase("Idle");
  }
  observe({ providerIds, snapshot }) {
    this.player.cancel(this.runningToken);
    this.runningToken = null;
    if (!providerIds.length) return;
    const enabled = this.definitions.filter(
      (d) => snapshot.policy.providers[d.id],
    );
    if (!enabled.length) {
      this.reset();
      return;
    }
    let failed = false,
      consumed = false,
      low = false,
      identityChanged = false;
    const updates = [];
    for (const def of enabled) {
      if (!providerIds.includes(def.id)) continue;
      const row = snapshot.providers.find((r) => r.id === def.id);
      const identity = row?.accountKey || row?.source?.key || "";
      const old = this.previous.get(def.id);
      if (row?.failureKind === "account-changed") identityChanged = true;
      if (old && identity && old.identity !== identity) identityChanged = true;
      const values = new Map();
      let valid = Boolean(
        row && !row.error && !row.paused && !row.loading && row.connected,
      );
      for (const window of def.windows) {
        const raw = row?.windows?.find((w) => w.windowId === window.id);
        const amount = raw?.remainingPercent;
        const okay =
          Boolean(row?.connected) &&
          quota.display(raw, window, row || {}, this.now()).status ===
            "ready" &&
          Number.isFinite(amount) &&
          amount >= 0 &&
          amount <= 100;
        if (!okay) {
          valid = false;
          continue;
        }
        values.set(window.id, amount);
        if (amount < 10) low = true;
      }
      if (!valid) failed = true;
      updates.push({ id: def.id, identity, values, valid });
    }
    if (identityChanged) this.reset();
    for (const update of updates) {
      const old = this.previous.get(update.id);
      if (old?.identity === update.identity) {
        for (const [key, value] of update.values)
          if (old.values.has(key) && value < old.values.get(key))
            consumed = true;
      }
      // Retain successful window observations even if another window failed.
      if (!update.identity && old) continue;
      this.previous.set(update.id, {
        identity: update.identity,
        values: new Map([
          ...(old?.identity === update.identity ? old.values : []),
          ...update.values,
        ]),
      });
    }
    const wasBreak = this.player.base === "LongBreak";
    if (consumed) {
      if (this.since !== null) this.since = this.now();
      this.player.setBase("Idle");
    }
    const complete =
      !failed && enabled.every((d) => providerIds.includes(d.id));
    if (failed) this.since = null;
    else if (complete) {
      if (this.since === null) this.since = this.now();
      if (!consumed && this.now() - this.since >= this.longBreakMinutes * 60000)
        this.player.setBase("LongBreak");
    }
    if (failed) this.player.request("Failed", "event");
    else if (wasBreak && consumed) this.player.request("EndBreak", "event");
    else if (low) this.player.request("UseUp", "event");
  }
  configure(value) {
    this.longBreakMinutes = value.longBreakMinutes;
  }
  dispose() {
    this.monitor.off("query-started", this.started);
    this.monitor.off("query-finished", this.finished);
    this.monitor.off("observation-reset", this.invalidated);
  }
}
module.exports = { QuotaAnimations };
