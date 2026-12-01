const defaults = Object.freeze({
  visible: true,
  scale: 1,
  selectedId: "builtin",
  position: null,
  longBreakMinutes: 180,
  randomEnabled: true,
  randomMinMinutes: 10,
  randomMaxMinutes: 30,
});
function validatePet(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !Object.hasOwn(defaults, k))
  )
    throw Error("pet.invalid");
  const v = { ...defaults, ...value };
  if (v.selectedId === "qingya") v.selectedId = "builtin";
  if (
    typeof v.visible !== "boolean" ||
    typeof v.randomEnabled !== "boolean" ||
    !Number.isFinite(v.scale) ||
    v.scale < 0.5 ||
    v.scale > 2 ||
    !/^[a-z0-9][a-z0-9-]{0,63}$/.test(v.selectedId)
  )
    throw Error("pet.invalid");
  for (const key of [
    "longBreakMinutes",
    "randomMinMinutes",
    "randomMaxMinutes",
  ])
    if (!Number.isSafeInteger(v[key]) || v[key] < 1 || v[key] > 525600)
      throw Error("pet.invalid");
  if (v.randomMaxMinutes < v.randomMinMinutes) throw Error("pet.invalid");
  if (
    v.position !== null &&
    (!v.position ||
      !Number.isSafeInteger(v.position.x) ||
      !Number.isSafeInteger(v.position.y) ||
      Math.abs(v.position.x) > 100000 ||
      Math.abs(v.position.y) > 100000)
  )
    throw Error("pet.invalid");
  return v;
}
function normalizePet(value) {
  try {
    return validatePet(value || {});
  } catch {
    return { ...defaults };
  }
}
module.exports = { defaults, validatePet, normalizePet };
