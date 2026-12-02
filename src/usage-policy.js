const { t } = require("./i18n");
const { definitions } = require("./provider-definitions");
const { diagnosticSummary } = require("./query-diagnostics");
const COOLDOWN_MS = 30000;
const MAX_MINUTES = Math.floor(Number.MAX_SAFE_INTEGER / 60000);
const validMinutes = (value) =>
  Number.isSafeInteger(value) && value >= 0 && value <= MAX_MINUTES;
function normalizePolicy(value = {}, providers = definitions) {
  const minutes = validMinutes(value.intervalMinutes)
    ? value.intervalMinutes
    : 0;
  const requestedJitter = validMinutes(value.jitterMinutes)
    ? value.jitterMinutes
    : 5;
  return {
    intervalMinutes: minutes,
    jitterMinutes:
      minutes > 0 ? Math.min(requestedJitter, minutes) : requestedJitter,
    queryOnStartup: value.queryOnStartup !== false,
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
    providers.some((p) => typeof value.providers?.[p.id] !== "boolean")
  )
    throw new Error(t("query.invalidPolicy"));
  const jitter =
    value.jitterMinutes === undefined
      ? Math.min(5, value.intervalMinutes || 5)
      : value.jitterMinutes;
  if (
    !validMinutes(jitter) ||
    (value.intervalMinutes > 0 && jitter > value.intervalMinutes)
  )
    throw new Error(t("query.invalidJitter"));
  return normalizePolicy({ ...value, jitterMinutes: jitter }, providers);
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
