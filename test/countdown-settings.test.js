const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { definitions } = require("../src/provider-definitions");
const { normalizePolicy, validatePolicy } = require("../src/usage-policy");
const { UsageMonitor } = require("../src/usage-scheduler");
const { createConfig } = require("../src/config");
const { display } = require("../src/quota");
const { taskbarRows } = require("../src/windows-taskbar");
const { parseGauges } = require("../src/providers/builtin");
const { normalizeOfficialLimits } = require("../src/codex-official-usage");
const { parseAgyUsage } = require("../src/provider-usage");
const { exportExtension } = require("../src/extension-directory");
const now = Date.parse("2026-12-08T00:00:00Z");

test("per-connection clock defaults, persistence, validation and immediate snapshot update", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-clock-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const config = createConfig(home),
    policy = config.read().usageQuery;
  assert.deepEqual(policy.countdownAfterRefresh, {
    codex: false,
    agy: true,
    geminiWeb: true,
  });
  const next = validatePolicy({
    ...policy,
    countdownAfterRefresh: { codex: true, agy: false, geminiWeb: false },
  });
  config.save({ usageQuery: next });
  assert.deepEqual(
    createConfig(home).read().usageQuery.countdownAfterRefresh,
    next.countdownAfterRefresh,
  );
  for (const invalid of [null, [], true, { agy: "true" }])
    assert.throws(() =>
      validatePolicy({ ...policy, countdownAfterRefresh: invalid }),
    );
  const monitor = new UsageMonitor(definitions, { policy });
  monitor.configure(next);
  assert.deepEqual(
    monitor.snapshot().providers.map((r) => r.countdownAfterRefresh),
    [true, false, false],
  );
  monitor.stop();
  assert.equal(
    normalizePolicy({ countdownAfterRefresh: { agy: "bad" } })
      .countdownAfterRefresh.agy,
    true,
  );
});

test("both clock choices override provider defaults, including local rollover and missing deadlines", () => {
  for (const provider of definitions)
    for (const def of provider.windows) {
      const input = { remainingPercent: 100, resetAt: now + 600000 };
      assert.equal(
        display(input, def, { countdownAfterRefresh: false }, now)
          .countdownPaused,
        true,
      );
      assert.equal(
        display(input, def, { countdownAfterRefresh: true }, now).countdown,
        "10m",
      );
      assert.equal(
        display(input, def, { countdownAfterRefresh: true }, now + 60000)
          .countdown,
        "9m",
      );
      const expired = { remainingPercent: 50, resetAt: now - 1 };
      assert.equal(
        display(expired, def, { countdownAfterRefresh: false }, now)
          .countdownPaused,
        true,
      );
      assert.equal(
        display(expired, def, { countdownAfterRefresh: true }, now)
          .remainingPercent,
        100,
      );
      assert.equal(
        display(
          { remainingPercent: 100 },
          def,
          { countdownAfterRefresh: true },
          now,
        ).status,
        "unavailable",
      );
    }
});

test("tiny consumption survives official/CLI parsing and counts while rounded display is 100%", () => {
  const codex = parseGauges(
    {
      gauges: normalizeOfficialLimits({
        rateLimits: {
          primary: {
            usedPercent: 0.001,
            windowDurationMins: 300,
            resetsAt: (now + 600000) / 1000,
          },
        },
      }),
    },
    "codex",
  );
  const agy = parseGauges(
    {
      gauges: parseAgyUsage(
        "Gemini Models  Five Hour Limit  99.999%  2026-12-08T00:10:00Z",
      ),
    },
    "agy",
  );
  for (const [provider, parsed] of [
    [definitions[0], codex],
    [definitions[1], agy],
  ]) {
    const raw = parsed.windows[0];
    assert.ok(raw.remainingPercent < 100 && raw.remainingPercent > 99.99);
    const row = {
      id: provider.id,
      windows: parsed.windows,
      countdownAfterRefresh: false,
    };
    const value = display(raw, provider.windows[0], row, now);
    assert.equal(value.remainingPercent, 100);
    assert.equal(value.countdownPaused, undefined);
    assert.equal(value.countdown, "10m");
    assert.equal(
      taskbarRows({ providers: [row] }, [provider], now)[0].countdown,
      "10m",
    );
  }
});

test("exported unpacked extension survives portable extraction removal and keeps a stable path", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-ext-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, "extraction"),
    home = path.join(root, "home");
  fs.mkdirSync(path.join(source, "_locales/en"), { recursive: true });
  fs.writeFileSync(path.join(source, "manifest.json"), '{"version":"0.1.5"}');
  fs.writeFileSync(path.join(source, "_locales/en/messages.json"), "{}");
  const dest = exportExtension(source, home),
    manifest = path.join(dest, "manifest.json");
  const modified = fs.statSync(manifest).mtimeMs;
  assert.equal(exportExtension(source, home), dest);
  assert.equal(fs.statSync(manifest).mtimeMs, modified);
  fs.writeFileSync(path.join(source, "manifest.json"), '{"version":"0.1.6"}');
  assert.equal(exportExtension(source, home), dest);
  assert.equal(JSON.parse(fs.readFileSync(manifest)).version, "0.1.6");
  fs.rmSync(source, { recursive: true });
  assert.ok(fs.existsSync(path.join(dest, "_locales/en/messages.json")));
});
