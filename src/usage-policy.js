const { t } = require("./i18n");
const { definitions } = require("./provider-definitions");
const { diagnosticSummary } = require("./query-diagnostics");
const COOLDOWN_MS = 30000;
// Leave headroom for a +99% offset and a valid absolute timer timestamp.
const MAX_MINUTES = Math.floor(8640000000000000 / 4 / 60000);
const validMinutes = (value) =>
  Number.isSafeInteger(value) && value >= 0 && value <= MAX_MINUTES;
function normalizePolicy(value = {}, providers = definitions) {
  const minutes = validMinutes(value.intervalMinutes)
    ? value.intervalMinutes
    : 0;
  const autoMode = ["off", "fixed", "adaptive"].includes(value.autoMode)
    ? value.autoMode
    : minutes > 0
      ? "fixed"
      : "off";
  const min =
    validMinutes(value.minIntervalMinutes) && value.minIntervalMinutes > 0
      ? value.minIntervalMinutes
      : 1;
  const max =
    validMinutes(value.maxIntervalMinutes) && value.maxIntervalMinutes >= min
      ? value.maxIntervalMinutes
      : Math.max(120, min);
  // Migrate absolute offsets once; explicit percentage always wins on reload.
  const legacyJitter = validMinutes(value.jitterMinutes)
    ? value.jitterMinutes
    : value.autoMode === undefined && value.jitterPercent === undefined
      ? 5
      : null;
  const jitterPercent =
    Number.isInteger(value.jitterPercent) &&
    value.jitterPercent >= 0 &&
    value.jitterPercent <= 99
      ? value.jitterPercent
      : minutes > 0 && legacyJitter !== null
        ? Math.min(99, Math.round((legacyJitter / minutes) * 100))
        : 20;
  return {
    intervalMinutes: minutes,
    autoMode,
    minIntervalMinutes: min,
    maxIntervalMinutes: max,
    jitterPercent,
    queryOnStartup: value.queryOnStartup !== false,
    countdownAfterRefresh: Object.fromEntries(
      providers.map((p) => [
        p.id,
        typeof value.countdownAfterRefresh?.[p.id] === "boolean"
          ? value.countdownAfterRefresh[p.id]
          : !(
              p.windows ||
              definitions.find((d) => d.id === p.id)?.windows ||
              []
            ).some((w) => w.pauseWhenFull),
      ]),
    ),
    providers: Object.fromEntries(
      providers.map((p) => [
        p.id,
        typeof value.providers?.[p.id] === "boolean"
          ? value.providers[p.id]
          : p.defaultEnabled === true,
      ]),
    ),
  };
}
function validatePolicy(value, providers = definitions) {
  if (
    !value ||
    !validMinutes(value.intervalMinutes) ||
    typeof value.queryOnStartup !== "boolean" ||
    providers.some((p) => typeof value.providers?.[p.id] !== "boolean") ||
    (value.countdownAfterRefresh !== undefined &&
      (!value.countdownAfterRefresh ||
        typeof value.countdownAfterRefresh !== "object" ||
        Array.isArray(value.countdownAfterRefresh) ||
        Object.values(value.countdownAfterRefresh).some(
          (v) => typeof v !== "boolean",
        )))
  )
    throw new Error(t("query.invalidPolicy"));
  if (
    value.jitterPercent !== undefined &&
    (!Number.isInteger(value.jitterPercent) ||
      value.jitterPercent < 0 ||
      value.jitterPercent > 99)
  )
    throw new Error(t("query.invalidJitter"));
  if (
    value.autoMode !== undefined &&
    !["off", "fixed", "adaptive"].includes(value.autoMode)
  )
    throw new Error(t("query.invalidPolicy"));
  if (
    (value.autoMode === "fixed" && value.intervalMinutes < 1) ||
    ["minIntervalMinutes", "maxIntervalMinutes"].some(
      (key) =>
        value[key] !== undefined &&
        (!validMinutes(value[key]) || value[key] < 1),
    )
  )
    throw new Error(t("query.invalidBounds"));
  const normalized = normalizePolicy(value, providers);
  if (
    value.maxIntervalMinutes !== undefined &&
    value.maxIntervalMinutes < normalized.minIntervalMinutes
  )
    throw new Error(t("query.invalidBounds"));
  return normalized;
}
class QueryError extends Error {
  constructor(kind, message, { retryAfterMs = 0, diagnostics } = {}) {
    super(message || t("query.error." + kind));
    this.kind = kind;
    this.retryAfterMs = retryAfterMs;
    this.diagnostics = diagnosticSummary(diagnostics);
  }
}
function classifyError(error) {
  if (error?.kind) return error;
  if (error?.name === "AbortError") return new QueryError("aborted");
  const status = Number(
      error?.status || error?.data?.status || error?.data?.statusCode,
    ),
    msg = String(error?.message || "");
  if (
    status === 401 ||
    /\b401\b|unauthenticated|authentication required|not logged in|not signed in|token (?:has )?expired/i.test(
      msg,
    )
  )
    return new QueryError("auth");
  if (status === 403 || /\b403\b|forbidden/i.test(msg))
    return new QueryError("permission");
  if (status === 429 || /\b429\b|too many requests/i.test(msg)) {
    const wait = Number(error.retryAfterMs || error.data?.retryAfterMs || 0);
    return new QueryError("rate-limit", null, {
      retryAfterMs: Number.isFinite(wait)
        ? Math.max(0, Math.min(wait, 86400000))
        : 0,
    });
  }
  return new QueryError("network");
}
module.exports = {
  COOLDOWN_MS,
  normalizePolicy,
  validatePolicy,
  QueryError,
  classifyError,
};
