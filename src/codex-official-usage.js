const { spawn, execFile } = require("node:child_process");
const { createInterface } = require("node:readline");
const { createHash } = require("node:crypto");
const { resolveCli } = require("./providers/cli-paths");
const { commandNeedsShell } = require("./command-resolution");
const { rateWindowLabel } = require("./codex-usage-label");
const { QueryError, classifyError } = require("./usage-policy");
const { t } = require("./i18n");

function accountIdentity(account) {
  return JSON.stringify([
    account?.type,
    account?.id,
    account?.accountId,
    account?.email,
    account?.planType,
  ]);
}
function publicCodexAccount(account) {
  return {
    key: createHash("sha256").update(accountIdentity(account)).digest("hex"),
    hasAuth: true,
    email: account.email || null,
    plan: account.planType || null,
    label: account.email || t("monitor.unknownAccount"),
  };
}
function normalizeOfficialLimits(data) {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !["rateLimits", "rateLimitsByLimitId"].some((key) =>
      Object.hasOwn(data, key),
    )
  )
    throw new QueryError("parse");
  if (
    data.rateLimitsByLimitId != null &&
    (typeof data.rateLimitsByLimitId !== "object" ||
      Array.isArray(data.rateLimitsByLimitId))
  )
    throw new QueryError("parse");
  if (
    data.rateLimits != null &&
    (typeof data.rateLimits !== "object" || Array.isArray(data.rateLimits))
  )
    throw new QueryError("parse");
  const buckets = Object.entries(data.rateLimitsByLimitId || {});
  if (!buckets.length && data.rateLimits)
    buckets.push([data.rateLimits.limitId || "codex", data.rateLimits]);
  if (buckets.length && !buckets.some(([id]) => id === "codex"))
    throw new QueryError("parse");
  return buckets.flatMap(([id, bucket]) => {
    if (
      !bucket ||
      typeof bucket !== "object" ||
      Array.isArray(bucket) ||
      !["primary", "secondary"].some((key) => Object.hasOwn(bucket, key))
    )
      throw new QueryError("parse");
    return ["primary", "secondary"].flatMap((key) => {
      const window = bucket?.[key];
      if (window == null) return [];
      const minutes = window.windowDurationMins;
      const period =
        minutes === 300 ? "5h" : minutes === 10080 ? "week" : "unknown";
      const validPercent =
        typeof window.usedPercent === "number" &&
        Number.isFinite(window.usedPercent) &&
        window.usedPercent >= 0 &&
        window.usedPercent <= 100;
      const validReset =
        window.resetsAt == null ||
        (Number.isFinite(window.resetsAt) &&
          window.resetsAt >= 0 &&
          window.resetsAt <= 8640000000000);
      const scope = bucket.limitName || (id !== "codex" ? id : null);
      return [
        {
          label: rateWindowLabel({
            window_minutes: window.windowDurationMins,
            window_key: key,
            scope,
          }),
          providerId: "codex",
          bucketId: id,
          windowMinutes: minutes,
          period,
          parseError:
            !validPercent ||
            !validReset ||
            period === "unknown" ||
            (bucket.limitId != null && bucket.limitId !== id),
          usedPercent: validPercent ? window.usedPercent : null,
          resetText:
            validReset && window.resetsAt > 0
              ? new Date(window.resetsAt * 1000).toISOString()
              : "",
        },
      ];
    });
  });
}

// This client only permits account reads. It never starts a login, thread, turn or quota reset.
class CodexOfficialUsage {
  constructor({
    command,
    env = process.env,
    home = require("node:os").homedir(),
    spawnImpl = spawn,
    timeoutMs = 20000,
  } = {}) {
    Object.assign(this, { command, env, home, spawnImpl, timeoutMs });
  }

  async query({ signal } = {}) {
    if (signal?.aborted) throw new QueryError("aborted");
    const command = this.command || resolveCli("codex", this.home, this.env);
    if (!command)
      throw new QueryError("unavailable", t("monitor.cliMissing", ["Codex"]));
    const shell = commandNeedsShell(command);
    const child = this.spawnImpl(
      shell ? `"${command}"` : command,
      ["app-server", "--listen", "stdio://"],
      {
        env: this.env,
        windowsHide: true,
        shell,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    const pending = new Map();
    let sequence = 0,
      closed = false,
      failed = null;
    const fail = (error) => {
      failed = error;
      for (const waiter of pending.values()) waiter.reject(error);
      pending.clear();
    };
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      if (line.length > 1024 * 1024) {
        fail(new QueryError("unavailable"));
        return;
      }
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (message.method && message.id != null) {
        // Reject unexpected requests rather than performing auth or approvals for the server.
        child.stdin.write(
          JSON.stringify({
            id: message.id,
            error: { code: -32601, message: "Method not supported" },
          }) + "\n",
        );
        return;
      }
      const waiter = pending.get(message.id);
      if (!waiter) return;
      pending.delete(message.id);
      if (message.error) {
        const unsupported = message.error.code === -32601;
        waiter.reject(
          unsupported
            ? new QueryError("unavailable", t("query.codexUnsupported"))
            : classifyError(message.error),
        );
      } else waiter.resolve(message.result);
    });
    child.stderr.on("data", () => {}); // Drain diagnostics without retaining credential-bearing output.
    child.stdin.on("error", () => fail(new QueryError("unavailable")));
    child.once("error", () => fail(new QueryError("unavailable")));
    child.once("close", () => {
      closed = true;
      fail(new QueryError("unavailable"));
    });
    const terminate = () => {
      if (closed) return;
      if (process.platform === "win32" && child.pid) {
        execFile(
          "taskkill.exe",
          ["/pid", String(child.pid), "/T", "/F"],
          { windowsHide: true, timeout: 3000 },
          () => {},
        );
      } else child.kill();
    };
    const abort = () => {
      fail(new QueryError("aborted"));
      terminate();
    };
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(() => {
      fail(new QueryError("network"));
      terminate();
    }, this.timeoutMs);
    const request = (method, params) => {
      if (failed) return Promise.reject(failed);
      if (
        !["initialize", "account/read", "account/rateLimits/read"].includes(
          method,
        )
      )
        return Promise.reject(new QueryError("unavailable"));
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        child.stdin.write(JSON.stringify({ id, method, params }) + "\n");
      });
    };
    let before;
    try {
      await request("initialize", {
        clientInfo: {
          name: "viewquota_quota",
          title: "ViewQuotaWithPet",
          version: require("../package.json").version,
        },
      });
      child.stdin.write(
        JSON.stringify({ method: "initialized", params: {} }) + "\n",
      );
      before = (await request("account/read", { refreshToken: false })).account;
      if (!before) throw new QueryError("auth");
      if (/apikey|bedrock/i.test(before.type || ""))
        throw new QueryError("unavailable", t("query.codexSubscriptionOnly"));
      const data = await request("account/rateLimits/read");
      const after = (await request("account/read", { refreshToken: false }))
        .account;
      if (!after || accountIdentity(before) !== accountIdentity(after))
        throw new QueryError("account-changed");
      return { account: publicCodexAccount(after), payload: data };
    } catch (error) {
      if (
        before &&
        !signal?.aborted &&
        !failed &&
        error.kind !== "account-changed"
      ) {
        try {
          const after = (await request("account/read", { refreshToken: false }))
            .account;
          if (after && accountIdentity(before) === accountIdentity(after))
            error.account = publicCodexAccount(after);
        } catch {}
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
      lines.close();
      child.stdin.end();
      if (!closed)
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            terminate();
            resolve();
          }, 2000);
          child.once("close", () => {
            clearTimeout(timer);
            resolve();
          });
        });
    }
  }
}
module.exports = {
  CodexOfficialUsage,
  normalizeOfficialLimits,
  accountIdentity,
};
