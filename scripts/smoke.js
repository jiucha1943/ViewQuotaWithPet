// Run with Node. Both configuration and all responses are isolated from real accounts.
const { spawn } = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-smoke-"));
const executable = process.env.VIEWQUOTA_SMOKE_EXE || require("electron");
const args = process.env.VIEWQUOTA_SMOKE_EXE
  ? ["--smoke"]
  : [path.resolve(__dirname, ".."), "--smoke"];
const env = { ...process.env, VIEWQUOTA_HOME: home };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(executable, args, {
  env,
  windowsHide: true,
  stdio: "inherit",
});
const timer = setTimeout(() => {
  child.kill();
  process.exitCode = 1;
}, 45000);
child.on("error", (e) => {
  console.error(e);
  clearTimeout(timer);
  process.exitCode = 1;
});
child.on("close", (code) => {
  clearTimeout(timer);
  console.log("Isolated profile: " + home);
  process.exitCode = code || 0;
});
