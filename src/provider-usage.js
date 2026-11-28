const { t } = require("./i18n");
const { QueryError } = require("./usage-policy");
const { spawn } = require("node:child_process");
const { providerCliEnv } = require("./providers/cli-env");
const { probeAgyModelCatalog } = require("./providers/agy-cli");
const { terminateChild } = require("./child-process-cleanup");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const cache = new Map();
const agyPreflights = new Set();
let agyPreflightEpoch = 0;

class HttpError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function clampPercent(value) {
  return Math.min(100, Math.max(0, Math.round(value)));
}

function tokenKey(provider, token) {
  const digest = crypto
    .createHash("sha256")
    .update(String(token || "none"))
    .digest("hex")
    .slice(0, 16);
  return `${provider}:${digest}`;
}

async function cached(
  key,
  load,
  { ttl = 60000, force = false, rememberAuthFailure = false } = {},
) {
  const old = cache.get(key);
  if (rememberAuthFailure && old?.pending) return old.value;
  if (!force && old && (old.authFailed || Date.now() - old.at < ttl))
    return old.value;
  const value = Promise.resolve().then(load);
  const entry = { at: Date.now(), value, pending: true };
  cache.set(key, entry);
  try {
    return await value;
  } catch (error) {
    if (rememberAuthFailure && error.status === 401) entry.authFailed = true;
    else if (cache.get(key) === entry) cache.delete(key);
    throw error;
  } finally {
    entry.pending = false;
  }
}

function clearUsageCache(provider = null) {
  if (!provider || provider === "agy") {
    agyPreflights.clear();
    agyPreflightEpoch++;
  }
  for (const key of cache.keys()) {
    if (!provider || key.startsWith(`${provider}:`)) cache.delete(key);
  }
}

const compactName = (value) => value.toLowerCase().replace(/\s+/g, "");
const AGY_SIGNED_OUT =
  /\b401\b|\bunauthorized\b|token (?:has )?expired|authentication required|unauthenticated|not (?:logged|signed)[- ]?in|\bplease (?:sign|log)[- ]?in\b|\b(?:sign|log)[- ]?in (?:first|required)\b/i;
const ANSI_ESCAPE = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const AGY_CLI_TIMEOUT_MS = 25000;
const AGY_MAX_OUTPUT_BYTES = 1024 * 1024;
const AGY_CACHE_TTL_MS = 5 * 60 * 1000;

function parseAgyUsage(text) {
  const gauges = [];
  const plain = String(text || "").replace(ANSI_ESCAPE, "");
  for (const line of plain.split(/\r?\n/)) {
    const columns = line.trim().split(line.includes("\t") ? /\t+/ : /\s{2,}/);
    const match =
      columns.length >= 3 && columns.length <= 4 ? [line, ...columns] : null;
    if (!match) {
      // A changed target row must not disappear behind another model's valid quota.
      if (/^\s*gemini\s*models\b/i.test(line)) throw new QueryError("parse");
      continue;
    }
    if (gauges.length >= 128) throw new QueryError("parse");
    const groupName = match[1].trim();
    let windowName = match[2].trim().replace(/\s+Remaining$/i, "");
    if (
      groupName &&
      windowName.toLowerCase().startsWith(`${groupName.toLowerCase()} `)
    ) {
      windowName = windowName.slice(groupName.length + 1);
    }
    const groupId =
      compactName(groupName) === "geminimodels"
        ? "gemini-models"
        : compactName(groupName);
    const windowId = compactName(windowName);
    const period =
      windowId === "fivehourlimit"
        ? "5h"
        : windowId === "weeklylimit"
          ? "week"
          : "unknown";
    const label = [groupName, windowName].filter(Boolean).join(" · ");
    const remaining = /^\d+(?:\.\d+)?%$/.test(match[3])
      ? Number(match[3].slice(0, -1))
      : NaN;
    const validPercent =
      Number.isFinite(remaining) && remaining >= 0 && remaining <= 100;
    // Skip table headers; retain malformed quota rows as explicit errors.
    if (!validPercent && groupId !== "gemini-models" && !match[3].includes("%"))
      continue;
    gauges.push({
      label: label || t("period.quota"),
      providerId: "agy",
      groupId,
      period,
      parseError: !validPercent || period === "unknown",
      usedPercent: validPercent ? 100 - remaining : null,
      resetText: (match[4] || "").trim(),
    });
  }
  return gauges;
}

async function readAuthenticatedAgyUsage(
  commandPath,
  needsShell,
  probeModels,
  runCli,
  signal,
  preflightKey,
) {
  signal?.throwIfAborted();
  // AGY 1.5.x can launch a URL opener even in print mode if the session
  // expires between "models" and "/usage". Limit helper lookup for this
  // child, while preserving native credential storage and the real account.
  const env = { ...providerCliEnv("agy", process.env) };
  for (const key of Object.keys(env)) {
    if (key.toUpperCase() === "PATH" || key.toUpperCase() === "BROWSER")
      delete env[key];
  }
  env.PATH = "";
  let helperDir;
  try {
    if (process.platform === "win32") {
      env.NoDefaultCurrentDirectoryInExePath = "1";
    } else {
      const credentialTool =
        process.platform === "darwin"
          ? "/usr/bin/security"
          : "/usr/bin/secret-tool";
      if (fs.existsSync(credentialTool)) {
        helperDir = await fs.promises.mkdtemp(
          path.join(os.tmpdir(), "viewquota-agy-"),
        );
        await fs.promises.symlink(
          credentialTool,
          path.join(helperDir, path.basename(credentialTool)),
        );
        env.PATH = helperDir;
      }
    }
    // Keep a first-use compatibility check, not a second CLI process on every
    // refresh. This is not cached authentication: /usage still authenticates on
    // every request and failures invalidate this account/binary-specific check.
    if (!agyPreflights.has(preflightKey)) {
      const epoch = agyPreflightEpoch;
      const catalog = await probeModels(
        commandPath,
        needsShell,
        undefined,
        env,
        signal,
      );
      signal?.throwIfAborted();
      if (catalog.authenticationRequired)
        throw new HttpError(t("agy.loginRequired"), 401);
      if (catalog.status === 403)
        throw new HttpError(t("query.error.permission"), 403);
      if (catalog.status === 429)
        throw new HttpError(t("query.error.rate-limit"), 429);
      if (!catalog.models.length) throw new Error(t("agy.modelsUnavailable"));
      if (epoch === agyPreflightEpoch) {
        if (agyPreflights.size >= 64)
          agyPreflights.delete(agyPreflights.values().next().value);
        agyPreflights.add(preflightKey);
      }
    }
    return await runCli(commandPath, needsShell, env, signal);
  } finally {
    if (helperDir)
      await fs.promises.rm(helperDir, { recursive: true, force: true });
  }
}

function readAgyQuota(commandPath, needsShell, env, signal) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let timer;
    const abort = () => {
      terminateChild(child);
      finish({
        code: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        error: Object.assign(new Error("Cancelled"), { name: "AbortError" }),
      });
    };
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      resolve(result);
    };
    let child;
    if (signal?.aborted) {
      abort();
      return;
    }
    try {
      child = spawn(
        needsShell ? `"${commandPath}"` : commandPath,
        ["-p", "/usage"],
        {
          env,
          shell: Boolean(needsShell),
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
    } catch (error) {
      resolve({ code: null, stdout: "", stderr: "", timedOut: false, error });
      return;
    }
    signal?.addEventListener("abort", abort, { once: true });
    timer = setTimeout(() => {
      timedOut = true;
      terminateChild(child);
    }, AGY_CLI_TIMEOUT_MS);
    if (typeof timer.unref === "function") timer.unref();
    child.stdout?.on("data", (chunk) => {
      if (stdout.length < AGY_MAX_OUTPUT_BYTES)
        stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk) => {
      if (stderr.length < AGY_MAX_OUTPUT_BYTES)
        stderr += chunk.toString("utf8");
    });
    child.once("error", (error) =>
      finish({ code: null, stdout, stderr, timedOut, error }),
    );
    child.once("close", (code) =>
      finish({ code, stdout, stderr, timedOut, error: null }),
    );
  });
}

async function fetchAntigravityUsage({
  commandPath,
  needsShell = false,
  force = false,
  accountHint = "",
  probeModels = probeAgyModelCatalog,
  runCli = readAgyQuota,
  ttl = AGY_CACHE_TTL_MS,
  signal,
} = {}) {
  if (!commandPath) {
    throw new Error(t("agy.cliMissing"));
  }
  const key = tokenKey("agy", accountHint || commandPath);
  let version = "unresolved";
  try {
    const stat = fs.statSync(commandPath);
    version = [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(
      ":",
    );
  } catch {}
  const preflightKey = JSON.stringify([key, commandPath, version]);
  return cached(
    key,
    async () => {
      try {
        const result = await readAuthenticatedAgyUsage(
          commandPath,
          needsShell,
          probeModels,
          runCli,
          signal,
          preflightKey,
        );
        signal?.throwIfAborted();
        if (result?.error) {
          throw new Error(t("agy.startFailed"));
        }
        const combined = `${result?.stdout || ""}\n${result?.stderr || ""}`;
        if (AGY_SIGNED_OUT.test(combined)) {
          throw new HttpError(t("agy.loginRequired"), 401);
        }
        if (/\b403\b|\bforbidden\b/i.test(combined))
          throw new HttpError(t("query.error.permission"), 403);
        if (/\b429\b|too many requests/i.test(combined))
          throw new HttpError(t("query.error.rate-limit"), 429);
        if (result?.timedOut || result?.code !== 0) {
          throw new Error(t("agy.queryFailed"));
        }
        return { provider: "agy", output: result.stdout };
      } catch (error) {
        agyPreflights.delete(preflightKey);
        throw error;
      }
    },
    { ttl, force, rememberAuthFailure: true },
  );
}

module.exports = {
  clearUsageCache,
  fetchAntigravityUsage,
  parseAgyUsage,
};
