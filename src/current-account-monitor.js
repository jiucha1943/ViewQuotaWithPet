const { t } = require("./i18n");
const { classifyError } = require("./usage-policy");
const { diagnosticSummary } = require("./query-diagnostics");

function publicAccount(account) {
  return {
    key: account.key,
    label: account.label || t("monitor.unknownAccount"),
    email: account.email || null,
    plan: account.plan || account.planType || null,
    active: true,
    hasAuth: true,
  };
}

class CurrentAccountMonitor {
  constructor(adapters, { clearCache = () => {} } = {}) {
    this.adapters = adapters;
    this.providers = adapters.map((adapter) => ({
      id: adapter.id,
      get label() {
        return adapter.label;
      },
      fixedDisabled: adapter.fixedDisabled,
    }));
    this.clearCache = clearCache;
    this.enabled = new Map();
    this.epochs = new Map();
    this.pending = new Map();
    this.results = new Map();
  }
  has(id) {
    return this.adapters.some((adapter) => adapter.id === id);
  }
  empty(id) {
    const adapter = this.adapters.find((item) => item.id === id);
    const enabled =
      !this.disposed &&
      this.enabled.get(id) === true &&
      !adapter?.fixedDisabled;
    const error = enabled ? null : t("query.disabled");
    return {
      accounts: [],
      provider: {
        id,
        label: adapter?.label || id,
        accounts: [],
        status: enabled ? "idle" : "disabled",
        error,
      },
      usage: { id, label: adapter?.label || id, windows: [], error },
      disabled: !enabled,
    };
  }
  setEnabled(id, enabled) {
    const adapter = this.adapters.find((item) => item.id === id);
    const next = Boolean(enabled) && !adapter?.fixedDisabled;
    if (this.enabled.get(id) === next) return;
    this.pending.get(id)?.controller.abort();
    this.epochs.set(id, (this.epochs.get(id) || 0) + 1);
    this.enabled.set(id, next);
    this.results.delete(id);
    this.clearCache(id);
    adapter?.setEnabled?.(next);
  }
  invalidate(id) {
    this.pending.get(id)?.controller.abort();
    this.epochs.set(id, (this.epochs.get(id) || 0) + 1);
    this.results.delete(id);
    this.clearCache(id);
    this.adapters.find((adapter) => adapter.id === id)?.invalidate?.();
  }
  load(id) {
    if (!this.has(id))
      return Promise.reject(new Error(t("monitor.invalidAction")));
    if (this.disposed || !this.enabled.get(id))
      return Promise.resolve(this.empty(id));
    if (this.pending.has(id)) return this.pending.get(id).job;
    const adapter = this.adapters.find((item) => item.id === id),
      epoch = this.epochs.get(id);
    const controller = new AbortController();
    const entry = { controller };
    entry.job = Promise.resolve()
      .then(async () => {
        let result;
        let stage = "adapter-query";
        try {
          controller.signal.throwIfAborted();
          const raw = await adapter.query({ signal: controller.signal });
          stage = "adapter-parse";
          const data = adapter.parse(raw);
          const rows = data.account?.hasAuth
            ? [publicAccount(data.account)]
            : [];
          result = {
            diagnostics: diagnosticSummary(data.diagnostics),
            accounts: rows,
            source: data.source || null,
            plan: data.plan || "",
            provider: {
              id,
              label: adapter.label,
              accounts: rows,
              status: data.source ? "source-connected" : "connected",
              error: null,
            },
            usage: {
              id,
              label: adapter.label,
              windows: data.windows || [],
              error: null,
            },
          };
        } catch (failure) {
          const error = classifyError(failure);
          adapter.onFailure?.(error);
          const rows = failure.account?.hasAuth
            ? [publicAccount(failure.account)]
            : [];
          result = {
            accounts: rows,
            provider: {
              id,
              label: adapter.label,
              accounts: rows,
              status:
                error.kind === "auth"
                  ? "expired"
                  : rows.length
                    ? "connected"
                    : "unverified",
              error: error.message,
            },
            usage: {
              id,
              label: adapter.label,
              windows: [],
              error: error.message,
              authRequired: error.kind === "auth",
            },
            failure: {
              kind: error.kind,
              retryAfterMs: error.retryAfterMs || 0,
              diagnostics: { stage, ...diagnosticSummary(error.diagnostics) },
            },
          };
        }
        if (epoch !== this.epochs.get(id) || controller.signal.aborted)
          return this.empty(id);
        this.results.set(id, result);
        return result;
      })
      .finally(() => {
        if (this.pending.get(id) === entry) this.pending.delete(id);
      });
    this.pending.set(id, entry);
    return entry.job;
  }
  dispose() {
    this.disposed = true;
    for (const { controller } of this.pending.values()) controller.abort();
    this.clearCache();
    return Promise.allSettled(
      this.adapters.map((adapter) => adapter.dispose?.()),
    );
  }
}
module.exports = { CurrentAccountMonitor, publicAccount };
