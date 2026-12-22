const { EventEmitter } = require("node:events");
const { t, getLocale } = require("./i18n");
const { normalizePolicy, COOLDOWN_MS } = require("./usage-policy");
const { AdaptiveQuery } = require("./adaptive-query");

// The sole entry point for automatic, manual, reconnect and taskbar quota requests.
class UsageMonitor extends EventEmitter {
  constructor(
    loaders,
    {
      policy,
      savedState = {},
      savedAdaptive = {},
      persistAdaptive = () => {},
      persist = () => {},
      abort = () => {},
      now = Date.now,
      random = Math.random,
      setTimer = setTimeout,
      clearTimer = clearTimeout,
      log = () => {},
    } = {},
  ) {
    super();
    Object.assign(this, {
      loaders,
      persist,
      persistAdaptive,
      abort,
      now,
      random,
      setTimer,
      clearTimer,
      log,
    });
    this.policy = normalizePolicy(policy, loaders);
    this.adaptive = new AdaptiveQuery();
    this.observationVersion = 0;
    this.currentIntervalMinutes = Number.isSafeInteger(
      savedAdaptive?.currentIntervalMinutes,
    )
      ? Math.max(
          this.policy.minIntervalMinutes,
          Math.min(
            this.policy.maxIntervalMinutes,
            savedAdaptive.currentIntervalMinutes,
          ),
        )
      : this.policy.minIntervalMinutes;
    this.rows = new Map();
    this.pending = new Map();
    this.batch = null;
    this.batchSerial = 0;
    this.querySerial = 0;
    this.epochs = new Map();
    this.metadata = new Map();
    this.running = false;
    this.nextAt = null;
    this.lastSuccessAt = null;
    this.timer = null;
    for (const loader of loaders) {
      const old = savedState[loader.id] || {};
      this.metadata.set(loader.id, {
        lastAttempt: Number.isFinite(old.lastAttempt)
          ? Math.min(this.now(), Math.max(0, old.lastAttempt))
          : null,
        paused: ["auth", "permission"].includes(old.paused) ? old.paused : null,
        backoffUntil: Number.isFinite(old.backoffUntil)
          ? Math.min(this.now() + 86400000, old.backoffUntil)
          : 0,
        failures: Number.isSafeInteger(old.failures)
          ? Math.max(0, Math.min(old.failures, 10))
          : 0,
      });
      loader.enable?.(this.isEnabled(loader.id));
      this.rows.set(loader.id, this.empty(loader));
    }
  }

  isEnabled(id) {
    return this.policy.providers[id] === true;
  }
  empty({ id, label }) {
    const disabled = !this.isEnabled(id),
      paused = this.metadata.get(id)?.paused || null;
    return {
      id,
      label,
      disabled,
      paused,
      connected: false,
      loading: false,
      accounts: [],
      windows: [],
      status: disabled
        ? "disabled"
        : paused === "permission"
          ? "forbidden"
          : paused
            ? "expired"
            : "idle",
      error: disabled
        ? t("query.disabled")
        : paused
          ? t("query.error." + paused)
          : null,
      updatedAt: null,
    };
  }
  snapshot() {
    return {
      providers: [...this.rows.values()].map((row) => ({
        ...row,
        countdownAfterRefresh: this.policy.countdownAfterRefresh[row.id],
        lastAttempt: this.metadata.get(row.id)?.lastAttempt,
        cooldownUntil: Math.max(
          (this.metadata.get(row.id)?.lastAttempt ?? -Infinity) + COOLDOWN_MS,
          this.metadata.get(row.id)?.backoffUntil || 0,
        ),
      })),
      policy: this.policy,
      intervalMinutes: this.baseInterval(),
      intervalMs: this.baseInterval() * 60000,
      nextAt: this.nextAt,
      lastSuccessAt: this.lastSuccessAt,
    };
  }
  baseInterval() {
    return this.policy.autoMode === "off"
      ? 0
      : this.policy.autoMode === "adaptive"
        ? this.currentIntervalMinutes
        : this.policy.intervalMinutes;
  }
  resetAdaptive() {
    this.adaptive.reset();
    this.observationVersion++;
  }
  saveAdaptive() {
    this.persistAdaptive({
      currentIntervalMinutes: this.currentIntervalMinutes,
    });
  }
  publish() {
    this.emit("update", this.snapshot());
  }
  save() {
    this.persist(
      Object.fromEntries(
        [...this.metadata].map(([id, value]) => [id, { ...value }]),
      ),
    );
  }

  configure(policy) {
    const next = normalizePolicy(policy, this.loaders),
      previous = this.policy;
    this.policy = next;
    let reschedule = [
      "autoMode",
      "intervalMinutes",
      "jitterPercent",
      "minIntervalMinutes",
      "maxIntervalMinutes",
    ].some((key) => next[key] !== previous[key]);
    if (reschedule) {
      if (next.autoMode !== previous.autoMode)
        this.currentIntervalMinutes = next.minIntervalMinutes;
      this.currentIntervalMinutes = Math.max(
        next.minIntervalMinutes,
        Math.min(next.maxIntervalMinutes, this.currentIntervalMinutes),
      );
      this.resetAdaptive();
      this.saveAdaptive();
    }
    for (const loader of this.loaders) {
      if (previous.providers[loader.id] === next.providers[loader.id]) continue;
      this.emit("observation-reset");
      this.resetAdaptive();
      reschedule = true;
      this.epochs.set(loader.id, (this.epochs.get(loader.id) || 0) + 1);
      loader.enable?.(this.isEnabled(loader.id));
      this.rows.set(loader.id, this.empty(loader));
    }
    if (reschedule) this.schedule();
    this.publish();
  }
  invalidate(id) {
    const loader = this.loaders.find((loader) => loader.id === id);
    if (!loader) return;
    this.emit("observation-reset");
    this.resetAdaptive();
    this.epochs.set(id, (this.epochs.get(id) || 0) + 1);
    loader.invalidate?.();
    this.rows.set(id, this.empty(loader));
    this.publish();
  }

  async refresh(options = {}) {
    if (!this.running) return this.snapshot();
    if (typeof options === "boolean") options = { source: "manual" };
    const { source = "manual", providerIds, recover = false } = options;
    if (source === "startup" && !this.policy.queryOnStartup)
      return this.snapshot();
    if (source === "automatic" && (!this.running || !this.baseInterval()))
      return this.snapshot();
    let started = false;
    const jobs = this.loaders
      .filter((loader) => !providerIds || providerIds.includes(loader.id))
      .map((loader) => {
        const { id, label } = loader;
        if (!this.isEnabled(id)) return undefined;
        if (this.pending.has(id)) return this.pending.get(id);
        const meta = this.metadata.get(id),
          now = this.now();
        if (meta.paused && !recover) return undefined;
        const until = Math.max(
          (meta.lastAttempt ?? -Infinity) + COOLDOWN_MS,
          meta.backoffUntil,
        );
        if (now < until) {
          if (source !== "automatic") {
            this.rows.set(id, {
              ...this.rows.get(id),
              notice: t("query.cooldownUntil", [
                new Date(until).toLocaleTimeString(getLocale()),
              ]),
            });
          }
          return undefined;
        }
        if (recover) {
          loader.invalidate?.();
        }
        started = true;
        this.cancelTimer();
        meta.lastAttempt = now;
        if (recover) meta.paused = null;
        const epoch = this.epochs.get(id) || 0;
        if (!this.batch) {
          this.batch = {
            id: ++this.batchSerial,
            participants: new Map(),
            observations: new Map(),
            automaticOnly: source === "automatic",
            version: this.observationVersion,
            eligible: this.loaders
              .filter(
                (l) => this.isEnabled(l.id) && !this.metadata.get(l.id)?.paused,
              )
              .map((l) => l.id),
          };
          this.emit("query-started", { id: this.batch.id });
        }
        const batch = this.batch;
        batch.automaticOnly &&= source === "automatic";
        batch.participants.set(id, epoch);
        this.rows.set(id, {
          ...this.rows.get(id),
          loading: true,
          paused: null,
          notice: null,
        });
        this.save();
        const trace = { queryId: ++this.querySerial, providerId: id, source };
        let outcome = "cancelled",
          kind = "aborted",
          diagnostics;
        const record = (entry) => {
          try {
            this.log({ ...trace, ...entry });
          } catch {}
        };
        record({ event: "query-start" });
        const job = Promise.resolve()
          .then(() => loader.load())
          .then((result) => {
            if (
              (this.epochs.get(id) || 0) !== epoch ||
              !this.isEnabled(id) ||
              !this.running
            )
              return;
            const account = result.accounts?.find(
              (row) => row.active && row.hasAuth !== false,
            );
            const source = result.source || null;
            const windows = result.usage?.windows || [];
            const failure = result.failure;
            const error = result.usage?.error || null;
            kind =
              failure?.kind ||
              (windows.some((w) => w.parseError)
                ? "parse"
                : error
                  ? "unavailable"
                  : undefined);
            outcome = kind ? "failure" : "success";
            if (kind === "account-changed") this.resetAdaptive();
            diagnostics = failure?.diagnostics || result.diagnostics;
            const completedAt = this.now();
            if (!failure && !error) this.lastSuccessAt = completedAt;
            const old = this.rows.get(id);
            const canKeep =
              Boolean(account) &&
              account.key === old.accountKey &&
              !["auth", "permission", "account-changed", "parse"].includes(
                failure?.kind,
              );
            if (failure?.kind === "auth" || failure?.kind === "permission")
              meta.paused = failure.kind;
            if (failure && ["rate-limit", "network"].includes(failure.kind)) {
              meta.failures = Math.min(meta.failures + 1, 10);
              meta.backoffUntil =
                this.now() +
                Math.max(
                  Math.min(60000 * 2 ** (meta.failures - 1), 1800000),
                  failure.retryAfterMs || 0,
                );
            } else if (!failure) {
              meta.failures = 0;
              meta.backoffUntil = 0;
            }
            this.rows.set(id, {
              id,
              label,
              disabled: false,
              loading: false,
              paused: meta.paused,
              notice: null,
              connected: Boolean(account || source) && !meta.paused,
              accounts: account ? [account] : [],
              source,
              accountKey: account?.key || null,
              account: account?.email || account?.label || null,
              plan: account?.plan || result.plan || "",
              status:
                meta.paused === "permission"
                  ? "forbidden"
                  : meta.paused
                    ? "expired"
                    : result.provider?.status ||
                      (account ? "connected" : "unverified"),
              windows: !error ? windows : [],
              stale: Boolean(error && canKeep && old.windows.length),
              error,
              failureKind: failure?.kind || null,
              updatedAt: !error ? completedAt : canKeep ? old.updatedAt : null,
            });
          })
          .catch(() => {
            if (
              (this.epochs.get(id) || 0) !== epoch ||
              !this.isEnabled(id) ||
              !this.running
            )
              return;
            outcome = "failure";
            kind = "network";
            this.rows.set(id, {
              ...this.empty(loader),
              error: t("query.error.network"),
            });
          })
          .finally(() => {
            batch.observations.set(
              id,
              (this.epochs.get(id) || 0) === epoch &&
                this.isEnabled(id) &&
                outcome === "success"
                ? this.adaptive.observation(
                    loader,
                    {
                      ...this.rows.get(id),
                      countdownAfterRefresh:
                        this.policy.countdownAfterRefresh[id],
                    },
                    this.now(),
                  )
                : null,
            );
            record({
              event: "query-end",
              outcome,
              kind,
              diagnostics,
              durationMs: this.now() - now,
            });
            if (this.pending.get(id) === job) this.pending.delete(id);
            this.save();
            this.publish();
            if (this.pending.size === 0 && this.batch) {
              const batch = this.batch;
              this.batch = null;
              if (this.running && batch.version === this.observationVersion) {
                const change = this.adaptive.evaluate(
                  batch.observations,
                  batch.eligible,
                  batch.automaticOnly,
                );
                if (this.policy.autoMode === "adaptive") {
                  if (change === "consumed")
                    this.currentIntervalMinutes = Math.max(
                      this.policy.minIntervalMinutes,
                      Math.ceil(this.currentIntervalMinutes / 2),
                    );
                  else if (change === "unchanged")
                    this.currentIntervalMinutes = Math.min(
                      this.policy.maxIntervalMinutes,
                      Math.ceil(this.currentIntervalMinutes * 1.5),
                    );
                  this.saveAdaptive();
                }
              }
              if (this.running) this.schedule();
              this.publish();
              if (this.running)
                this.emit("query-finished", {
                  id: batch.id,
                  providerIds: [...batch.participants]
                    .filter(
                      ([key, version]) =>
                        this.isEnabled(key) &&
                        (this.epochs.get(key) || 0) === version,
                    )
                    .map(([key]) => key),
                  snapshot: this.snapshot(),
                });
            }
          });
        this.pending.set(id, job);
        return job;
      });
    this.publish();
    await Promise.all(jobs);
    if (started || source === "automatic") {
      if (!this.pending.size && this.nextAt === null) this.schedule();
      this.publish();
    }
    return this.snapshot();
  }
  reconnect(id) {
    if (!this.loaders.some((loader) => loader.id === id))
      return Promise.reject(new Error(t("monitor.invalidAction")));
    this.emit("observation-reset");
    this.resetAdaptive();
    return this.refresh({
      source: "reconnect",
      providerIds: [id],
      recover: true,
    });
  }
  cancelTimer() {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    this.nextAt = null;
  }
  schedule() {
    this.cancelTimer();
    if (
      !this.running ||
      !this.baseInterval() ||
      !this.loaders.some(
        (loader) =>
          this.isEnabled(loader.id) && !this.metadata.get(loader.id)?.paused,
      )
    )
      return;
    const span = Math.floor(
      (this.baseInterval() * 60 * this.policy.jitterPercent) / 100,
    );
    const jitter =
      Math.floor(
        Math.min(1 - Number.EPSILON, Math.max(0, this.random())) *
          (span * 2 + 1),
      ) - span;
    this.nextAt =
      this.now() +
      Math.max(COOLDOWN_MS, this.baseInterval() * 60000 + jitter * 1000);
    const earliest = Math.min(
      ...this.loaders
        .filter((l) => this.isEnabled(l.id) && !this.metadata.get(l.id)?.paused)
        .map((l) => {
          const meta = this.metadata.get(l.id);
          return Math.max(
            this.now(),
            (meta.lastAttempt ?? -Infinity) + COOLDOWN_MS,
            meta.backoffUntil || 0,
          );
        }),
    );
    this.nextAt = Math.max(this.nextAt, earliest);
    const due = this.nextAt;
    const arm = () => {
      if (!this.running || this.nextAt !== due) return;
      if (this.now() < due) {
        this.timer = this.setTimer(arm, Math.min(due - this.now(), 2147483647));
        this.timer.unref?.();
      } else {
        this.timer = null;
        this.nextAt = null;
        void this.refresh({ source: "automatic" });
      }
    };
    arm();
  }
  resume() {
    this.schedule();
    this.publish();
  }
  // Called once by the app after UI initialization, independently of periodic polling.
  refreshOnStartup() {
    if (!this.running || this.startupRequested)
      return Promise.resolve(this.snapshot());
    this.startupRequested = true;
    return this.refresh({ source: "startup" });
  }
  start() {
    if (this.running) return;
    this.running = true;
    this.schedule();
    this.publish();
  }
  stop() {
    this.running = false;
    this.cancelTimer();
    this.abort();
    for (const [id, row] of this.rows)
      if (row.loading) this.rows.set(id, { ...row, loading: false });
    this.publish();
  }
}
module.exports = { UsageMonitor };
