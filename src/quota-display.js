const modes = Object.freeze(["auto", "full", "compact", "floating"]);
function validateDisplay(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !["mode", "floatingPosition"].includes(k))
  )
    throw Error("settings.invalidQuotaDisplay");
  const result = { mode: "auto", floatingPosition: null, ...value },
    p = result.floatingPosition;
  if (
    !modes.includes(result.mode) ||
    (p !== null &&
      (!p ||
        !Number.isSafeInteger(p.x) ||
        !Number.isSafeInteger(p.y) ||
        Math.abs(p.x) > 100000 ||
        Math.abs(p.y) > 100000))
  )
    throw Error("settings.invalidQuotaDisplay");
  return result;
}
function normalizeDisplay(value) {
  try {
    return validateDisplay(value || {});
  } catch {
    return { mode: "auto", floatingPosition: null };
  }
}
module.exports = { modes, validateDisplay, normalizeDisplay };
