const { t } = require("../i18n");
const { validateResult } = require("../quota");
const { QueryError } = require("../usage-policy");
class ProviderRegistry {
  constructor() {
    this.adapters = [];
  }
  register(adapter) {
    if (
      !adapter ||
      !/^[a-z][A-Za-z0-9-]{0,63}$/.test(adapter.id) ||
      this.adapters.some((p) => p.id === adapter.id) ||
      typeof adapter.query !== "function" ||
      typeof adapter.parse !== "function" ||
      !Array.isArray(adapter.windows) ||
      adapter.windows.length < 1 ||
      adapter.windows.length > 128
    )
      throw Error("Invalid provider definition");
    const ids = new Set();
    for (const w of adapter.windows) {
      if (
        !w.id ||
        ids.has(w.id) ||
        !w.labelKey ||
        !w.shortLabelKey ||
        !Number.isFinite(w.durationMs) ||
        w.durationMs <= 0 ||
        !["fixed", "none"].includes(w.resetMode) ||
        (w.pauseWhenFull !== undefined && typeof w.pauseWhenFull !== "boolean")
      )
        throw Error("Invalid quota window");
      ids.add(w.id);
    }
    const parse = adapter.parse;
    this.adapters.push({
      ...adapter,
      get label() {
        return t(adapter.nameKey);
      },
      parse(raw) {
        try {
          return validateResult(parse(raw), adapter);
        } catch (e) {
          if (e.kind) throw e;
          throw new QueryError("parse");
        }
      },
    });
    return this;
  }
  definitions() {
    return this.adapters.map(
      ({ id, nameKey, defaultEnabled, icon, connection, windows }) => ({
        id,
        nameKey,
        label: t(nameKey),
        defaultEnabled,
        icon,
        connection,
        windows: windows.map((w) => ({
          ...w,
          label: t(w.labelKey),
          shortLabel: t(w.shortLabelKey),
        })),
      }),
    );
  }
}
module.exports = { ProviderRegistry };
