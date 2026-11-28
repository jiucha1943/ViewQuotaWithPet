const resources = {
  ...require("./locales/zh-CN.json"),
  ...require("./locales/ui.zh-CN.json"),
  ...require("./locales/pets.zh-CN.json"),
};
let locale = "zh-CN";
function t(key, values = []) {
  const value = resources[key] ?? key;
  return value.replace(/\{(\w+)\}/g, (all, k) =>
    values[k] === undefined ? all : String(values[k]),
  );
}
function setLocale(value) {
  locale = "zh-CN";
  return locale;
}
module.exports = {
  t,
  setLocale,
  getLocale: () => locale,
  snapshot: () => ({ locale, resources }),
};
