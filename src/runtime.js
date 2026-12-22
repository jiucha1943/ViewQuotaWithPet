const { CurrentAccountMonitor } = require("./current-account-monitor");
const { UsageMonitor } = require("./usage-scheduler");
const { clearUsageCache } = require("./provider-usage");
function createRuntime(registry, config, { log = () => {} } = {}) {
  const accounts = new CurrentAccountMonitor(registry.adapters, {
    clearCache: clearUsageCache,
  });
  const loaders = registry.adapters.map((a) => ({
    id: a.id,
    label: a.label,
    defaultEnabled: a.defaultEnabled,
    windows: a.windows,
    enable: (value) => accounts.setEnabled(a.id, value),
    invalidate: () => accounts.invalidate(a.id),
    load: () => accounts.load(a.id),
  }));
  const settings = config.read();
  const monitor = new UsageMonitor(loaders, {
    log,
    policy: settings.usageQuery,
    savedState: settings.usageQueryState,
    savedAdaptive: settings.usageQueryAdaptiveState,
    persistAdaptive: (value) => config.save({ usageQueryAdaptiveState: value }),
    persist: (value) => config.save({ usageQueryState: value }),
    abort: () => {
      for (const entry of accounts.pending.values()) entry.controller.abort();
    },
  });
  return {
    monitor,
    accounts,
    async dispose() {
      monitor.stop();
      await accounts.dispose();
    },
  };
}
module.exports = { createRuntime };
