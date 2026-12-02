// Fixed diagnostic vocabulary. Never copy remote text, URLs, headers or objects.
const stages = new Set([
  "usage-page",
  "query-bundle",
  "quota-request",
  "response-json",
  "usage-info",
  "quota-pools",
  "bridge-report",
  "bridge-state",
  "adapter-query",
  "adapter-parse",
]);
const reasons = new Set([
  "http",
  "redirect",
  "response-too-large",
  "missing-bundle",
  "missing-query-id",
  "invalid-json",
  "missing-usage-info",
  "missing-or-duplicate-pool",
  "invalid-percentage",
  "invalid-reset",
  "invalid-report",
  "unpaired",
  "offline",
  "timeout",
  "request-failed",
]);
function diagnosticSummary(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out = {};
  if (stages.has(value.stage)) out.stage = value.stage;
  if (reasons.has(value.reason)) out.reason = value.reason;
  if (["gated", "legacy", "missing"].includes(value.format))
    out.format = value.format;
  if (
    Number.isInteger(value.httpStatus) &&
    value.httpStatus >= 100 &&
    value.httpStatus <= 599
  )
    out.httpStatus = value.httpStatus;
  for (const key of ["payloadCount", "poolCount"])
    if (Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= 10000)
      out[key] = value[key];
  for (const key of ["hasViewer", "hasGated", "hasLegacy", "hasGraphQLErrors"])
    if (typeof value[key] === "boolean") out[key] = value[key];
  return out;
}
module.exports = { diagnosticSummary };
