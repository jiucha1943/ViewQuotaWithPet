const path = require("node:path");
function cliCandidates(providerId, platform, env, home) {
  const pathApi = platform === "win32" ? path.win32 : path;
  if (providerId === "codex") {
    if (platform === "win32") return [];
    return [
      pathApi.join(home, ".local", "bin", "codex"),
      "/opt/homebrew/bin/codex",
      "/usr/local/bin/codex",
    ];
  }
  if (providerId === "agy") {
    if (platform === "win32") {
      return [
        pathApi.join(env.LOCALAPPDATA || "", "agy", "bin", "agy.exe"),
        pathApi.join(env.LOCALAPPDATA || "", "Antigravity", "agy.exe"),
      ].filter((candidate) => candidate && !candidate.startsWith(pathApi.sep));
    }
    return [
      pathApi.join(home, ".local", "bin", "agy"),
      "/opt/homebrew/bin/agy",
      "/usr/local/bin/agy",
    ];
  }
  return [];
}
function resolveCli(
  id,
  home = require("node:os").homedir(),
  env = process.env,
) {
  const fs = require("node:fs");
  for (const candidate of cliCandidates(id, process.platform, env, home))
    if (fs.existsSync(candidate)) return candidate;
  try {
    const output = require("node:child_process").execFileSync(
      process.platform === "win32" ? "where.exe" : "which",
      [id],
      {
        env,
        encoding: "utf8",
        windowsHide: true,
        timeout: 3000,
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    return (
      require("../command-resolution").selectCommandPath(
        output,
        process.platform,
      ) || null
    );
  } catch {
    return null;
  }
}
module.exports = { cliCandidates, resolveCli };
