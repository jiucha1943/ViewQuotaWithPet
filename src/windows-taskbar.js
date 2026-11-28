const fs = require("node:fs"),
  path = require("node:path"),
  { spawn } = require("node:child_process"),
  { createInterface } = require("node:readline");
const { display } = require("./quota"),
  { t } = require("./i18n");
function taskbarRows(snapshot, definitions, now = Date.now()) {
  return definitions.flatMap((def) => {
    const row = snapshot?.providers?.find((p) => p.id === def.id);
    if (!row || row.disabled) return [];
    const icon = def.icon || {};
    const read = (name) => {
      try {
        return fs
          .readFileSync(
            path.join(__dirname, "assets/agent-icons", path.basename(name)),
          )
          .toString("base64");
      } catch {
        return null;
      }
    };
    return def.windows.map((w) => {
      const value = display(
        row.windows?.find((x) => x.windowId === w.id),
        w,
        row,
        now,
      );
      return {
        label: `${def.label} · ${w.label}`,
        providerId: def.id,
        period: w.id,
        windowLabel: w.shortLabel,
        iconKind: icon.type || "letter",
        iconText: icon.text || t("taskbar.fallback"),
        iconColor: icon.color || null,
        darkIcon: icon.dark ? read(icon.dark) : null,
        lightIcon: icon.light ? read(icon.light) : null,
        remainingPercent: value.remainingPercent,
        timePercent: value.timePercent,
        countdown: value.countdown,
        loading: value.status === "loading",
        parseError: value.status === "error",
      };
    });
  });
}
function createTaskbar({
  definitions,
  onClick,
  onContextMenu = () => {},
  onStatus = () => {},
  visible = true,
  spawnProcess = spawn,
  now = Date.now,
  platform = process.platform,
}) {
  let child,
    stopped = false,
    closing = false,
    retry,
    snapshot = { providers: [] },
    last = "",
    failures = 0;
  const state = {
    visible,
    offset: 0,
    rows: [],
    strings: {
      hint: t("taskbar.hint"),
      remaining: t("taskbar.remaining"),
      unavailable: t("taskbar.unavailable"),
      loading: t("taskbar.loading"),
    },
  };
  function send() {
    if (child?.stdin.writable) child.stdin.write(JSON.stringify(state) + "\n");
  }
  function tick() {
    if (stopped || !state.visible) return;
    const rows = taskbarRows(snapshot, definitions, now()),
      key = JSON.stringify(rows);
    if (key !== last) {
      last = key;
      state.rows = rows;
      send();
    }
  }
  function launch() {
    if (stopped || child || !state.visible || platform !== "win32") return;
    const script =
      "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; [Console]::InputEncoding=[Text.UTF8Encoding]::new($false); [Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing,System.Web.Extensions -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine()))); [QuotaTaskbar]::Run()";
    child = spawnProcess(
      path.join(
        process.env.SystemRoot || "C:\\Windows",
        "System32/WindowsPowerShell/v1.0/powershell.exe",
      ),
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-Sta",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ],
      { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
    );
    child.stdin.on("error", () => {});
    child.on("error", () => onStatus("unavailable"));
    child.stderr.on("data", () => onStatus("host-error"));
    const lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      try {
        const e = JSON.parse(line);
        if (e.type === "input-error") {
          onStatus("input-error");
          return;
        }
        if (!e.attached) return;
        if (e.type === "attached") {
          failures = 0;
          onStatus("attached");
        }
        if (e.type === "click") onClick();
        if (
          e.type === "contextmenu" &&
          [e.x, e.y, e.width, e.height].every(Number.isFinite)
        )
          onContextMenu(e);
      } catch {}
    });
    child.once("close", () => {
      lines.close();
      child = null;
      const intentional = closing;
      closing = false;
      if (!stopped && state.visible) {
        if (intentional) launch();
        else if (++failures <= 3) retry = setTimeout(launch, failures * 2000);
      }
    });
    child.stdin.write(
      fs
        .readFileSync(path.join(__dirname, "windows-taskbar-host.cs"))
        .toString("base64") + "\n",
    );
    send();
  }
  const timer = setInterval(tick, 1000);
  timer.unref();
  launch();
  return {
    update(value) {
      snapshot = value;
      tick();
    },
    setVisible(value) {
      state.visible = value;
      if (!value) {
        clearTimeout(retry);
        if (child) {
          closing = true;
          child.stdin.end();
        }
      } else {
        tick();
        launch();
      }
    },
    dispose() {
      stopped = true;
      clearTimeout(retry);
      clearInterval(timer);
      const host = child;
      if (host) {
        host.stdin.end();
        const timer = setTimeout(() => host.kill(), 2000);
        timer.unref();
        host.once("close", () => clearTimeout(timer));
      }
    },
    get rows() {
      return state.rows;
    },
  };
}
module.exports = { taskbarRows, createTaskbar };
