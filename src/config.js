const fs = require("node:fs"),
  path = require("node:path");
const { normalizePolicy } = require("./usage-policy");
const { normalizePet } = require("./pets/config");
const { normalizeDisplay } = require("./quota-display");
const { localeOptions } = require("./i18n");
function createConfig(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, "settings.json");
  let value;
  try {
    value = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) value = {};
  } catch {
    value = {};
  }
  const policy =
    value.usageQuery && typeof value.usageQuery === "object"
      ? value.usageQuery
      : {};
  const normalized = normalizePolicy(policy);
  normalized.providers = {
    ...normalized.providers,
    ...Object.fromEntries(
      Object.entries(policy.providers || {}).filter(
        ([id, enabled]) =>
          /^[a-z][A-Za-z0-9-]{0,63}$/.test(id) && typeof enabled === "boolean",
      ),
    ),
  };
  value = {
    locale: "system",
    taskbarUsageVisible: true,
    openAtLogin: false,
    ...value,
    locale: localeOptions.includes(value.locale) ? value.locale : "system",
    queryLogging: value.queryLogging !== false,
    usageQuery: normalized,
    pet: normalizePet(value.pet),
    quotaDisplay: normalizeDisplay(value.quotaDisplay),
  };
  function save(patch) {
    const next = { ...value, ...patch };
    const temp = file + ".tmp";
    fs.writeFileSync(temp, JSON.stringify(next, null, 2), { mode: 0o600 });
    fs.renameSync(temp, file);
    value = next;
    return value;
  }
  return {
    read: () => structuredClone(value),
    save,
    loadPair() {
      try {
        return JSON.parse(
          fs.readFileSync(
            path.join(directory, "gemini-web-bridge.json"),
            "utf8",
          ),
        );
      } catch {
        return null;
      }
    },
    savePair(pair) {
      const file = path.join(directory, "gemini-web-bridge.json"),
        temp = file + ".tmp";
      fs.writeFileSync(temp, JSON.stringify(pair), { mode: 0o600 });
      fs.renameSync(temp, file);
    },
  };
}
module.exports = { createConfig };
