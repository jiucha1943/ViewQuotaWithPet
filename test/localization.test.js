const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const i18n = require("../src/i18n");
const root = path.resolve(__dirname, "..");
const read = (file) =>
  JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const placeholders = (text) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("English and Korean contain every source key with matching placeholders and no untranslated Chinese messages", () => {
  for (const prefix of ["", "ui.", "pets."]) {
    const source = read(`src/i18n/locales/${prefix}zh-CN.json`);
    for (const locale of ["en", "ko"]) {
      const translated = read(`src/i18n/locales/${prefix}${locale}.json`);
      assert.deepEqual(
        Object.keys(translated).sort(),
        Object.keys(source).sort(),
      );
      for (const [key, value] of Object.entries(translated)) {
        assert.equal(typeof value, "string", key);
        assert.ok(value.trim(), key);
        assert.deepEqual(
          placeholders(value),
          placeholders(source[key]),
          `${locale}/${key}`,
        );
        if (key !== "settings.chinese")
          assert.doesNotMatch(value, /\p{Script=Han}/u, `${locale}/${key}`);
      }
    }
  }
  const source = read(
    "browser-extension/gemini-web/_locales/zh_CN/messages.json",
  );
  for (const locale of ["en", "ko"]) {
    const translated = read(
      `browser-extension/gemini-web/_locales/${locale}/messages.json`,
    );
    assert.deepEqual(
      Object.keys(translated).sort(),
      Object.keys(source).sort(),
    );
    for (const [key, value] of Object.entries(translated)) {
      assert.ok(value.message.trim(), key);
      assert.deepEqual(
        placeholders(value.message),
        placeholders(source[key].message),
      );
      assert.doesNotMatch(value.message, /\p{Script=Han}/u, `${locale}/${key}`);
    }
  }
});

test("system language resolves regional variants and falls back to English", () => {
  for (const [system, expected] of [
    ["zh-CN", "zh-CN"],
    ["zh-TW", "zh-CN"],
    ["en-GB", "en"],
    ["ko-KR", "ko"],
    ["KO_kr", "ko"],
    ["ja-JP", "en"],
    ["", "en"],
  ])
    assert.equal(i18n.resolveLocale("system", system), expected);
  assert.equal(i18n.resolveLocale("ko", "zh-CN"), "ko");
  assert.equal(i18n.resolveLocale("en", "ko-KR"), "en");
});

test("selected catalogs translate query errors, placeholders and animations consistently", (t) => {
  t.after(() => i18n.setLocale("zh-CN"));
  const { QueryError } = require("../src/usage-policy");
  for (const [locale, marker] of [
    ["zh-CN", "查询"],
    ["en", "query"],
    ["ko", "조회"],
  ]) {
    i18n.setLocale(locale);
    const { resources } = i18n.snapshot();
    assert.equal(i18n.getLocale(), locale);
    assert.equal(
      new QueryError("network").message,
      resources["query.error.network"],
    );
    assert.ok(i18n.t("query.error.network").toLowerCase().includes(marker));
    assert.equal(
      i18n.t("usage.remaining", [37]),
      resources["usage.remaining"].replace("{0}", "37"),
    );
    assert.notEqual(i18n.t("pet.action.Greeting"), "pet.action.Greeting");
    assert.equal(i18n.t("unknown.test.key"), "unknown.test.key");
  }
});

test("language preference survives restart and invalid preferences normalize to system", (t) => {
  const { createConfig } = require("../src/config");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-language-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const locale of i18n.localeOptions) {
    createConfig(dir).save({ locale });
    assert.equal(createConfig(dir).read().locale, locale);
  }
  createConfig(dir).save({ locale: "invalid" });
  assert.equal(createConfig(dir).read().locale, "system");
});
