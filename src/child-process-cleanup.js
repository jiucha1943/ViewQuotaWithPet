const { execFile } = require("node:child_process");
// Only terminate a child created by this process, including its Windows descendants.
function terminateChild(child) {
  if (!child || (child.exitCode !== null && child.exitCode !== undefined))
    return;
  if (process.platform === "win32" && child.pid) {
    execFile(
      "taskkill.exe",
      ["/pid", String(child.pid), "/T", "/F"],
      { windowsHide: true, timeout: 3000 },
      () => {},
    );
  } else child.kill();
}
module.exports = { terminateChild };
