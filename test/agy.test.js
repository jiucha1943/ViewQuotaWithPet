const test = require("node:test"),
  assert = require("node:assert/strict");
const {
    fetchAntigravityUsage,
    clearUsageCache,
    parseAgyUsage,
  } = require("../src/provider-usage"),
  { createBuiltins } = require("../src/providers/builtin");
const usage =
  "Gemini Models\tFive Hour Limit\t65%\t2026-11-28T04:00:00Z\nGemini Models\tWeekly Limit\t88%\t2026-12-01T00:00:00Z";
test("AGY transport reuses only account/CLI-scoped preflight and returns raw output to pure parser", async () => {
  clearUsageCache();
  let models = 0,
    calls = 0;
  const options = {
    commandPath: "fixture.exe",
    accountHint: "account-a",
    force: true,
    probeModels: async () => {
      models++;
      return { models: [{ id: "gemini-3" }] };
    },
    runCli: async (_cmd, _shell, env) => {
      calls++;
      assert.equal(env.PATH, "");
      assert.equal(env.AGY_CLI_DISABLE_AUTO_UPDATE, "true");
      return { code: 0, stdout: usage };
    },
  };
  await fetchAntigravityUsage(options);
  const raw = await fetchAntigravityUsage(options);
  assert.equal(models, 1);
  assert.equal(calls, 2);
  assert.equal(raw.output, usage);
  assert.equal(parseAgyUsage(raw.output)[0].usedPercent, 35);
  await fetchAntigravityUsage({ ...options, accountHint: "account-b" });
  assert.equal(models, 2);
  clearUsageCache("agy");
  await fetchAntigravityUsage(options);
  assert.equal(models, 3);
  clearUsageCache();
});
for (const [status, kind] of [
  [401, "authenticationRequired"],
  [403, "status"],
  [429, "status"],
])
  test("AGY preflight failure " + status, async () => {
    clearUsageCache();
    let calls = 0;
    await assert.rejects(
      fetchAntigravityUsage({
        commandPath: "fixture.exe",
        force: true,
        probeModels: async () =>
          kind === "authenticationRequired"
            ? { authenticationRequired: true, models: [] }
            : { status, models: [] },
        runCli: async () => {
          calls++;
        },
      }),
      (e) => e.status === status,
    );
    assert.equal(calls, 0);
    clearUsageCache();
  });
test("AGY cancellation cannot proceed to usage after preflight", async () => {
  const controller = new AbortController();
  clearUsageCache();
  let calls = 0;
  await assert.rejects(
    fetchAntigravityUsage({
      commandPath: "fixture.exe",
      force: true,
      signal: controller.signal,
      probeModels: async () => {
        controller.abort();
        return { models: [{ id: "gemini-3" }] };
      },
      runCli: async () => {
        calls++;
      },
    }),
    (e) => e.name === "AbortError",
  );
  assert.equal(calls, 0);
  clearUsageCache();
});
test("AGY adapter rereads identity twice, discards changed account and closes helper sessions", async () => {
  let read = 0,
    closed = 0,
    change = false;
  const registry = createBuiltins({
    bridge: {},
    resolveCommand: () => "fixture.exe",
    store: {
      openSession: async () => ({
        readIdentity: async () => ({
          key: change && ++read % 2 === 0 ? "changed" : "account",
          email: "fixture@example.test",
        }),
        close: async () => {
          closed++;
        },
      }),
      dispose() {},
    },
    agyUsage: async () => ({ output: usage }),
  });
  const adapter = registry.adapters.find((a) => a.id === "agy");
  const data = adapter.parse(
    await adapter.query({ signal: new AbortController().signal }),
  );
  assert.equal(data.windows[0].remainingPercent, 65);
  assert.equal(closed, 1);
  change = true;
  read = 0;
  await assert.rejects(
    adapter.query({ signal: new AbortController().signal }),
    (e) => e.kind === "account-changed",
  );
  assert.equal(closed, 2);
  assert.throws(
    () => adapter.parse({ output: "Gemini Models changed format" }),
    (e) => e.kind === "parse",
  );
});
