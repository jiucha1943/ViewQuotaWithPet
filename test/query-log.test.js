const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { QueryLog } = require("../src/query-log");
const { UsageMonitor } = require("../src/usage-scheduler");
const { createConfig } = require("../src/config");
const { createRuntime } = require("../src/runtime");
const { createBuiltins } = require("../src/providers/builtin");
const { QueryError } = require("../src/usage-policy");
function fixture(t, options = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-logs-"));
  const log = new QueryLog(home, options);
  t.after(async () => {
    await log.flush();
    fs.rmSync(home, { recursive: true, force: true });
  });
  const files = () =>
    fs
      .readdirSync(log.directory)
      .filter((n) => n.endsWith(".jsonl"))
      .sort();
  const records = () =>
    files().flatMap((n) =>
      fs
        .readFileSync(path.join(log.directory, n), "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
    );
  return { home, log, files, records };
}
const entry = (id, event = "query-start") => ({
  event,
  queryId: id,
  providerId: "geminiWeb",
  source: "manual",
});

test("query logs serialize concurrent writes and only persist allowlisted diagnostics", async (t) => {
  const f = fixture(t);
  for (let i = 1; i <= 40; i++)
    f.log.record({
      ...entry(i),
      email: "private@example.test",
      token: "secret",
      message: "raw private error",
      diagnostics: {
        stage: "usage-info",
        reason: "missing-usage-info",
        httpStatus: 200,
        hasGated: true,
        format: "missing",
        poolCount: 2,
        raw: "secret",
        url: "https://private.example",
        reasonText: "secret",
      },
    });
  await f.log.flush();
  const rows = f.records();
  assert.deepEqual(
    rows.map((r) => r.queryId),
    Array.from({ length: 40 }, (_, i) => i + 1),
  );
  assert.ok(
    rows.every(
      (r) => r.session === rows[0].session && r.diagnostics.httpStatus === 200,
    ),
  );
  assert.doesNotMatch(
    JSON.stringify(rows),
    /private|secret|token|email|raw|url|reasonText/,
  );
});

test("logs rotate into bounded complete JSONL files and retain the newest records", async (t) => {
  const f = fixture(t, { limits: { fileBytes: 500, files: 3 } });
  for (let i = 1; i <= 40; i++) {
    f.log.record(entry(i));
    await f.log.flush();
  }
  assert.equal(f.files().length, 3);
  for (const file of f.files())
    assert.ok(fs.statSync(path.join(f.log.directory, file)).size <= 500);
  assert.equal(f.records().at(-1).queryId, 40);
  assert.ok(f.records()[0].queryId > 1);
});

test("startup and day changes prune expired logs, preserve the 7-day boundary and ignore other files", async (t) => {
  let at = new Date(2026, 11, 8, 12).getTime();
  const f = fixture(t, { enabled: false, now: () => at });
  fs.mkdirSync(f.log.directory, { recursive: true });
  for (const name of [
    "query-2026-12-01-001.jsonl",
    "query-2026-12-02-001.jsonl",
    "notes.jsonl",
    "query-2026-99-99-001.jsonl",
  ])
    fs.writeFileSync(path.join(f.log.directory, name), "");
  await f.log.flush();
  assert.ok(!f.files().includes("query-2026-12-01-001.jsonl"));
  assert.ok(f.files().includes("query-2026-12-02-001.jsonl"));
  f.log.setEnabled(true);
  f.log.record(entry(1));
  await f.log.flush();
  at = new Date(2026, 11, 9, 12).getTime();
  f.log.record(entry(2));
  await f.log.flush();
  assert.ok(!f.files().includes("query-2026-12-02-001.jsonl"));
  await f.log.clear();
  assert.deepEqual(fs.readdirSync(f.log.directory).sort(), [
    "notes.jsonl",
    "query-2026-99-99-001.jsonl",
  ]);
});

test("disable preserves old logs, clearing is an ordered barrier, and recording resumes afterward", async (t) => {
  const f = fixture(t);
  f.log.record(entry(1));
  await f.log.flush();
  f.log.setEnabled(false);
  assert.equal(f.log.record(entry(2)), false);
  assert.equal(f.records().length, 1);
  f.log.setEnabled(true);
  f.log.record(entry(3));
  const clearing = f.log.clear();
  const duplicateClear = f.log.clear();
  assert.equal(f.log.record(entry(4)), false);
  await Promise.all([clearing, duplicateClear]);
  assert.deepEqual(f.records(), []);
  f.log.record(entry(5));
  await f.log.flush();
  assert.equal(f.records()[0].queryId, 5);
});

test("a partial last line after interruption is repaired without damaging complete records", async (t) => {
  const f = fixture(t, { enabled: false });
  fs.mkdirSync(f.log.directory, { recursive: true });
  const d = new Date(),
    day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  fs.writeFileSync(
    path.join(f.log.directory, `query-${day}-001.jsonl`),
    '{"previous":true}\n{"partial":',
  );
  f.log.setEnabled(true);
  f.log.record(entry(1));
  await f.log.flush();
  assert.equal(f.records()[0].previous, true);
  assert.equal(f.records()[1].queryId, 1);
});

test("a blocked disk reports an issue without rejecting queries, and the pending queue is bounded", async (t) => {
  const f = fixture(t, { enabled: false });
  fs.writeFileSync(path.join(f.home, "logs"), "blocked");
  f.log.setEnabled(true);
  f.log.record(entry(1));
  await f.log.flush();
  assert.equal(f.log.snapshot().issue, true);
  const log = new QueryLog(f.home, { enabled: false, limits: { queue: 2 } });
  await log.flush();
  log.enabled = true;
  let release;
  log.tail = new Promise((resolve) => {
    release = resolve;
  });
  assert.equal(log.record(entry(1)), true);
  assert.equal(log.record(entry(2)), true);
  assert.equal(log.record(entry(3)), false);
  assert.equal(log.snapshot().dropped, 1);
  release();
  await log.flush();
});

test("scheduler logs real success, failure and cancellation, without duplicate or cooldown records", async () => {
  let at = 100000,
    resolve;
  const rows = [];
  const monitor = new UsageMonitor(
    [
      {
        id: "geminiWeb",
        defaultEnabled: true,
        load: () =>
          new Promise((r) => {
            resolve = r;
          }),
      },
    ],
    { now: () => at, log: (row) => rows.push(row) },
  );
  monitor.start();
  const first = monitor.refresh(),
    merged = monitor.refresh();
  await Promise.resolve();
  resolve({
    accounts: [],
    usage: { windows: [] },
    diagnostics: { stage: "quota-pools", format: "gated" },
  });
  await Promise.all([first, merged]);
  await monitor.refresh();
  assert.equal(rows.length, 2);
  assert.equal(rows[1].outcome, "success");
  at += 30000;
  const failed = monitor.refresh();
  await Promise.resolve();
  resolve({
    failure: {
      kind: "parse",
      diagnostics: { stage: "usage-info", httpStatus: 200 },
    },
    usage: { windows: [], error: "private error" },
  });
  await failed;
  assert.equal(rows[3].kind, "parse");
  assert.equal(rows[3].diagnostics.httpStatus, 200);
  at += 30000;
  const cancelled = monitor.refresh();
  await Promise.resolve();
  monitor.configure({ providers: { geminiWeb: false } });
  resolve({ usage: { windows: [] } });
  await cancelled;
  assert.equal(rows[5].outcome, "cancelled");
  monitor.stop();
  assert.equal(rows[0].queryId, rows[1].queryId);
});

test("Gemini diagnostic metadata crosses runtime and log boundaries without leaking remote data", async (t) => {
  const f = fixture(t),
    config = createConfig(f.home);
  assert.equal(config.read().queryLogging, true);
  config.save({ queryLogging: false });
  assert.equal(createConfig(f.home).read().queryLogging, false);
  config.save({
    usageQuery: {
      providers: { codex: false, agy: false, geminiWeb: true },
      intervalMinutes: 0,
    },
  });
  const bridge = {
    setEnabled() {},
    dispose() {},
    query: async () => {
      throw new QueryError("parse", "SECRET", {
        diagnostics: {
          stage: "usage-info",
          reason: "missing-usage-info",
          httpStatus: 200,
          raw: "SECRET",
          hasGated: true,
        },
      });
    },
  };
  const runtime = createRuntime(createBuiltins({ bridge }), config, {
    log: (row) => f.log.record(row),
  });
  runtime.monitor.start();
  await runtime.monitor.refresh();
  await runtime.dispose();
  await f.log.flush();
  const end = f.records().find((r) => r.event === "query-end");
  assert.equal(end.kind, "parse");
  assert.equal(end.diagnostics.stage, "usage-info");
  assert.equal(end.diagnostics.httpStatus, 200);
  assert.doesNotMatch(JSON.stringify(f.records()), /SECRET/);
});
