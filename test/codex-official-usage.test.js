const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough, Writable } = require("node:stream");
const {
  CodexOfficialUsage,
  normalizeOfficialLimits,
} = require("../src/codex-official-usage");

function fakeServer(respond) {
  const messages = [];
  let child;
  const spawnImpl = (command, args, options) => {
    assert.equal(command, "fixture.exe");
    assert.deepEqual(args, ["app-server", "--listen", "stdio://"]);
    assert.equal(options.windowsHide, true);
    child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.exitCode = null;
    child.kill = () => {
      child.killed = true;
      child.exitCode = 0;
      child.emit("close", 0);
    };
    child.stdin = new Writable({
      write(chunk, _encoding, callback) {
        for (const line of chunk.toString().trim().split("\n")) {
          const message = JSON.parse(line);
          messages.push(message);
          if (message.id == null) continue;
          const reply = respond(message, messages);
          if (reply !== undefined)
            queueMicrotask(() =>
              child.stdout.write(
                JSON.stringify({ id: message.id, ...reply }) + "\n",
              ),
            );
        }
        callback();
      },
      final(callback) {
        child.exitCode = 0;
        queueMicrotask(() => child.emit("close", 0));
        callback();
      },
    });
    return child;
  };
  return {
    spawnImpl,
    messages,
    get child() {
      return child;
    },
  };
}
const account = {
  type: "chatgpt",
  email: "fixture@example.test",
  planType: "plus",
};
const limits = {
  rateLimitsByLimitId: {
    codex: {
      primary: {
        usedPercent: 23,
        windowDurationMins: 300,
        resetsAt: 2000000000,
      },
    },
  },
};
function respond(message) {
  if (message.method === "initialize") return { result: {} };
  if (message.method === "account/read") return { result: { account } };
  return { result: limits };
}
test("official quota client sends only account reads, no token HTTP, login, turns or resets", async () => {
  const server = fakeServer(respond);
  const client = new CodexOfficialUsage({
    command: "fixture.exe",
    spawnImpl: server.spawnImpl,
  });
  const data = await client.query();
  assert.equal(data.account.email, account.email);
  assert.equal(normalizeOfficialLimits(data.payload)[0].usedPercent, 23);
  assert.deepEqual(
    server.messages.map((row) => row.method),
    [
      "initialize",
      "initialized",
      "account/read",
      "account/rateLimits/read",
      "account/read",
    ],
  );
  assert.ok(
    server.messages
      .filter((row) => row.method === "account/read")
      .every((row) => row.params.refreshToken === false),
  );
  assert.equal(server.child.exitCode, 0);
});
test("no login, unsupported methods and RPC authentication failures are classified without starting login", async () => {
  for (const mode of ["missing", "unsupported", "expired", "apiKey"]) {
    const server = fakeServer((message) => {
      if (message.method === "account/read" && mode === "missing")
        return { result: { account: null } };
      if (message.method === "account/read" && mode === "apiKey")
        return { result: { account: { type: "apiKey" } } };
      if (message.method === "account/rateLimits/read")
        return {
          error:
            mode === "unsupported"
              ? { code: -32601 }
              : { code: -32000, message: "401 Unauthorized" },
        };
      return respond(message);
    });
    await assert.rejects(
      new CodexOfficialUsage({
        command: "fixture.exe",
        spawnImpl: server.spawnImpl,
      }).query(),
      (error) =>
        error.kind ===
        (["unsupported", "apiKey"].includes(mode) ? "unavailable" : "auth"),
    );
    assert.ok(
      !server.messages.some((row) =>
        /login|turn\/|thread\/|consume/.test(row.method),
      ),
    );
  }
});
test("an account change during the query discards its quota", async () => {
  let reads = 0;
  const server = fakeServer((message) =>
    message.method === "account/read"
      ? {
          result: {
            account:
              ++reads === 1
                ? account
                : { ...account, email: "other@example.test" },
          },
        }
      : respond(message),
  );
  await assert.rejects(
    new CodexOfficialUsage({
      command: "fixture.exe",
      spawnImpl: server.spawnImpl,
    }).query(),
    (error) => error.kind === "account-changed",
  );
});
test("cancellation stops a stuck RPC and waits for process cleanup", async () => {
  const server = fakeServer(() => undefined),
    controller = new AbortController();
  const job = new CodexOfficialUsage({
    command: "fixture.exe",
    spawnImpl: server.spawnImpl,
  }).query({ signal: controller.signal });
  controller.abort();
  await assert.rejects(job, (error) => error.kind === "aborted");
  assert.equal(server.child.killed, true);
});
test("a non-responsive official child times out without remaining in the background", async () => {
  const server = fakeServer(() => undefined);
  await assert.rejects(
    new CodexOfficialUsage({
      command: "fixture.exe",
      spawnImpl: server.spawnImpl,
      timeoutMs: 10,
    }).query(),
    (error) => error.kind === "network",
  );
  assert.equal(server.child.killed, true);
});
test("multi-bucket quota preserves window durations, scopes and unknown/missing percentages", () => {
  const data = normalizeOfficialLimits({
    rateLimits: limits.rateLimitsByLimitId.codex,
    rateLimitsByLimitId: {
      codex: {
        primary: { usedPercent: 7, windowDurationMins: 10080 },
        secondary: { usedPercent: null, windowDurationMins: 300 },
      },
      spark: {
        limitName: "Spark",
        primary: { usedPercent: 105, windowDurationMins: 300 },
      },
    },
  });
  assert.equal(data.length, 3);
  assert.equal(data[0].usedPercent, 7);
  assert.equal(data[1].usedPercent, null);
  assert.match(data[0].label, /주간|每周/);
  assert.match(data[2].label, /Spark/);
  assert.equal(data[1].parseError, true);
  assert.equal(data[2].parseError, true);
});

test("official periods follow numeric duration even when primary is weekly, independent of labels", () => {
  const data = normalizeOfficialLimits({
    rateLimitsByLimitId: {
      codex: {
        limitId: "codex",
        limitName: "任意翻译",
        primary: { usedPercent: 41, windowDurationMins: 10080 },
        secondary: { usedPercent: 12, windowDurationMins: 300 },
      },
      spark: { primary: { usedPercent: 99, windowDurationMins: 300 } },
    },
  });
  assert.deepEqual(
    data.map((g) => [g.bucketId, g.period, g.windowMinutes, g.parseError]),
    [
      ["codex", "week", 10080, false],
      ["codex", "5h", 300, false],
      ["spark", "5h", 300, false],
    ],
  );
  assert.equal(
    normalizeOfficialLimits({
      rateLimits: { primary: { usedPercent: 2, windowDurationMins: 300 } },
    })[0].bucketId,
    "codex",
  );
  assert.deepEqual(
    normalizeOfficialLimits({ rateLimits: { primary: null, secondary: null } }),
    [],
  );
  assert.deepEqual(
    normalizeOfficialLimits({ rateLimits: null, rateLimitsByLimitId: null }),
    [],
  );
  for (const input of [
    null,
    {},
    { rateLimits: [] },
    { rateLimits: 0 },
    { rateLimitsByLimitId: [] },
    { rateLimits: { fiveHour: {} } },
    {
      rateLimitsByLimitId: {
        renamedBase: { primary: { usedPercent: 1, windowDurationMins: 300 } },
      },
    },
  ]) {
    assert.throws(
      () => normalizeOfficialLimits(input),
      (error) => error.kind === "parse",
    );
  }
  for (const minutes of [undefined, null, "300", 299, 43200]) {
    const gauge = normalizeOfficialLimits({
      rateLimits: { primary: { usedPercent: 5, windowDurationMins: minutes } },
    })[0];
    assert.equal(gauge.period, "unknown");
    assert.equal(gauge.parseError, true);
  }
  assert.equal(
    normalizeOfficialLimits({
      rateLimits: {
        primary: { usedPercent: 5, windowDurationMins: 300, resetsAt: 1e100 },
      },
    })[0].parseError,
    true,
  );
});
