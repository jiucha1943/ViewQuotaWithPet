const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
test("runtime localization references resolve and removed provider code is absent", () => {
  const files = [];
  function scan(dir) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name);
      if (item.isDirectory()) scan(file);
      else files.push(file);
    }
  }
  scan(path.resolve(__dirname, "../src"));
  const resources = {
    ...require("../src/i18n/locales/zh-CN.json"),
    ...require("../src/i18n/locales/ui.zh-CN.json"),
    ...require("../src/i18n/locales/pets.zh-CN.json"),
  };
  for (const file of files.filter((file) => file.endsWith(".js"))) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/\bt\(["']([\w.-]+)["']/g))
      if (!match[1].endsWith("."))
        assert.ok(resources[match[1]], file + ": " + match[1]);
    assert.doesNotMatch(
      source,
      /claude|grok|CodexWatcher|activity-bubble|codepet-codex-proxy/i,
    );
  }
});
