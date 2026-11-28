const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { createConfig } = require("../src/config");
test("configuration and pairing survive restart, tolerate malformed settings, never contain provider tokens", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-config-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let config = createConfig(dir);
  assert.deepEqual(config.read().usageQuery.providers, {
    codex: true,
    agy: false,
    geminiWeb: false,
  });
  config.save({
    usageQuery: {
      queryOnStartup: false,
      intervalMinutes: 30,
      jitterMinutes: 2,
      providers: {
        codex: true,
        agy: true,
        geminiWeb: false,
        customVendor: false,
      },
    },
    locale: "zh-CN",
  });
  config.savePair({
    origin: "fixture-extension",
    secretHash: "local-pairing-hash",
  });
  config = createConfig(dir);
  assert.equal(config.read().usageQuery.queryOnStartup, false);
  assert.equal(config.read().usageQuery.intervalMinutes, 30);
  assert.equal(config.read().usageQuery.jitterMinutes, 2);
  assert.equal(config.read().usageQuery.providers.customVendor, false);
  assert.equal(config.loadPair().secretHash, "local-pairing-hash");
  for (const malformed of ["null", "[]", "bad json"]) {
    fs.writeFileSync(path.join(dir, "settings.json"), malformed);
    assert.equal(createConfig(dir).read().usageQuery.intervalMinutes, 0);
  }
  assert.ok(!JSON.stringify(config.read()).includes("access_token"));
});
