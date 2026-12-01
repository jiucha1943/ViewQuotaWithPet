const catalogs = {
  "zh-CN": {
    ...require("./locales/zh-CN.json"),
    ...require("./locales/ui.zh-CN.json"),
    ...require("./locales/pets.zh-CN.json"),
  },
  en: {
    ...require("./locales/en.json"),
    ...require("./locales/ui.en.json"),
    ...require("./locales/pets.en.json"),
  },
  ko: {
    ...require("./locales/ko.json"),
    ...require("./locales/ui.ko.json"),
    ...require("./locales/pets.ko.json"),
  },
};
const localeOptions = ["system", ...Object.keys(catalogs)];
let locale = "zh-CN";
function t(key, values = []) {
  const value = catalogs[locale][key] ?? catalogs.en[key] ?? key;
  return value.replace(/\{(\w+)\}/g, (all, k) =>
    values[k] === undefined ? all : String(values[k]),
  );
}
function resolveLocale(value, systemLocale = "en") {
  const requested = value === "system" ? systemLocale : value;
  const language = String(requested || "en")
    .replaceAll("_", "-")
    .split("-")[0]
    .toLowerCase();
  return language === "zh" ? "zh-CN" : language === "ko" ? "ko" : "en";
}
function setLocale(
  value,
  systemLocale = Intl.DateTimeFormat().resolvedOptions().locale,
) {
  locale = resolveLocale(value, systemLocale);
  return locale;
}
module.exports = {
  t,
  setLocale,
  resolveLocale,
  localeOptions,
  getLocale: () => locale,
  snapshot: () => ({ locale, resources: catalogs[locale] }),
};
