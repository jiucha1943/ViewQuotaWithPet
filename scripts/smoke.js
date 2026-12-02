// Run with Node. Both configuration and all responses are isolated from real accounts.
const { spawn } = require("node:child_process"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "viewquota-smoke-"));
// Keep the existing Chinese regression deterministic on every host language.
fs.writeFileSync(
  path.join(home, "settings.json"),
  JSON.stringify({ locale: "zh-CN" }),
);
const executable = process.env.VIEWQUOTA_SMOKE_EXE || require("electron");
const args = process.env.VIEWQUOTA_SMOKE_EXE
  ? ["--smoke"]
  : [path.resolve(__dirname, ".."), "--smoke"];
if (process.env.VIEWQUOTA_SMOKE_SCALE) {
  const scale = Number(process.env.VIEWQUOTA_SMOKE_SCALE);
  if (![1, 1.25, 1.5, 1.75, 2].includes(scale))
    throw Error("Unsupported smoke display scale");
  args.push("--force-device-scale-factor=" + scale);
}
const env = { ...process.env, VIEWQUOTA_HOME: home };
// Optional external test artwork is never a dependency of a clean checkout.
if (env.VIEWQUOTA_IMPORT_FIXTURE) {
  const fixture = path.resolve(env.VIEWQUOTA_IMPORT_FIXTURE);
  if (!fs.existsSync(fixture) || !fs.statSync(fixture).isFile())
    throw Error("VIEWQUOTA_IMPORT_FIXTURE must point to an existing pet ZIP");
  env.VIEWQUOTA_IMPORT_FIXTURE = fixture;
}
delete env.ELECTRON_RUN_AS_NODE;
function launch(phase) {
  return new Promise((resolve) => {
    const child = spawn(executable, args, {
      env: { ...env, VIEWQUOTA_SMOKE_PHASE: phase },
      windowsHide: true,
      stdio: "inherit",
    });
    const timer = setTimeout(() => {
      child.kill();
      process.exitCode = 1;
      resolve(1);
    }, 45000);
    child.on("error", (e) => {
      console.error(e);
      clearTimeout(timer);
      process.exitCode = 1;
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code ?? 1);
    });
  });
}
(async () => {
  let code = await launch("initial");
  const reportDirectory = process.env.VIEWQUOTA_SMOKE_EXE
    ? path.join(home, "smoke")
    : path.resolve(__dirname, "../tmp/smoke");
  if (!code) {
    const report = JSON.parse(
      fs.readFileSync(path.join(reportDirectory, "report.json"), "utf8"),
    );
    if (!report.ok) throw Error("Application smoke report failed");
  }
  if (!code && fs.existsSync(path.join(home, "pet-restart.json"))) {
    code = await launch("restart");
    if (!code) {
      const report = JSON.parse(
        fs.readFileSync(
          path.join(reportDirectory, "pet-restart-report.json"),
          "utf8",
        ),
      );
      if (!report.ok) throw Error("Restart smoke report failed");
    }
  }
  if (!code) {
    const settingsFile = path.join(home, "settings.json");
    const settings = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
    fs.writeFileSync(
      settingsFile,
      JSON.stringify({ ...settings, locale: "en" }),
    );
    for (const locale of ["en", "ko"]) {
      code = await launch("locale-" + locale);
      if (code) break;
      const report = JSON.parse(
        fs.readFileSync(
          path.join(reportDirectory, "locale-" + locale + "-report.json"),
          "utf8",
        ),
      );
      if (!report.ok || report.locale !== locale)
        throw Error("Localized UI smoke failed: " + locale);
    }
  }
  console.log("Isolated profile: " + home);
  process.exitCode = code;
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
