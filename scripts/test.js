// Explicit discovery excludes the ignored legacy project.
const fs = require("node:fs"),
  path = require("node:path"),
  { spawnSync } = require("node:child_process");
const files = fs
  .readdirSync(path.join(__dirname, "../test"))
  .filter((name) => name.endsWith(".test.js"))
  .map((name) => path.join(__dirname, "../test", name));
const result = spawnSync(
  process.execPath,
  ["--test", "--test-timeout=30000", ...files],
  { stdio: "inherit" },
);
process.exitCode = result.status ?? 1;
