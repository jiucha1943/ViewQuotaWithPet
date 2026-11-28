const { spawn } = require("node:child_process");
const { providerCliEnv } = require("./cli-env");
const { terminateChild } = require("../child-process-cleanup");

function parseAgyModels(output) {
  return String(output)
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .split(/\r?\n/)
    .flatMap((line) => {
      const match = line
        .trim()
        .match(/^([A-Za-z0-9][A-Za-z0-9._:/-]{1,63})(?:[ \t]+(.+))?$/);
      return match && /[-.\d]/.test(match[1]) ? [{ id: match[1] }] : [];
    });
}
function probeAgyModelCatalog(
  commandPath,
  needsShell,
  timeoutMs = 15000,
  env = providerCliEnv("agy"),
  signal,
) {
  return new Promise((resolve) => {
    let child;
    let settled = false;
    let output = "";
    let stderr = "";
    let quietTimer = null;
    const abort = () => finish(false);
    const finish = (ok = true) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      signal?.removeEventListener("abort", abort);
      if (quietTimer) clearTimeout(quietTimer);
      terminateChild(child);
      const models = ok ? parseAgyModels(output) : [];
      const combined = output + "\n" + stderr;
      resolve({
        models,
        authenticationRequired:
          /\b401\b|\bunauthorized\b|token (?:has )?expired|please (?:sign|log)[- ]?in|not (?:authenticated|logged[- ]?in|signed[- ]?in)|authentication required|log in to/i.test(
            combined,
          ),
        status: /\b403\b|\bforbidden\b/i.test(combined)
          ? 403
          : /\b429\b|too many requests/i.test(combined)
            ? 429
            : null,
      });
    };
    const hardTimer = setTimeout(() => finish(false), timeoutMs);
    if (signal?.aborted) {
      finish(false);
      return;
    }
    signal?.addEventListener("abort", abort, { once: true });
    if (typeof hardTimer.unref === "function") hardTimer.unref();
    try {
      child = spawn(needsShell ? `"${commandPath}"` : commandPath, ["models"], {
        env,
        shell: Boolean(needsShell),
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      finish(false);
      return;
    }
    child.on("error", () => finish(false));
    child.on("close", (code) => finish(code === 0));
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + String(chunk)).slice(-8192);
    });
    child.stdout.on("data", (chunk) => {
      output += String(chunk);
      if (Buffer.byteLength(output) > 1024 * 1024) {
        output = "";
        finish(false);
        return;
      }
      if (quietTimer) clearTimeout(quietTimer);
      // agy 1.1.10은 목록을 모두 출력한 뒤에도 파이프를 오래 열어두는
      // 경우가 있어, 마지막 출력 후 짧은 정적 구간을 완료로 봅니다.
      quietTimer = setTimeout(finish, 350);
    });
  });
}
module.exports = { probeAgyModelCatalog, parseAgyModels };
