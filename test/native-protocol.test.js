const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { spawn } = require("node:child_process"),
  { createInterface } = require("node:readline");
test(
  "native UTF-8 pipe recovers, supports arbitrary periods and switches between attached and topmost floating surfaces",
  { skip: process.platform !== "win32", timeout: 28000 },
  async () => {
    let source = fs.readFileSync(
      path.join(__dirname, "../src/windows-taskbar-host.cs"),
      "utf8",
    );
    source = source
      .replace(
        "widget = new QuotaTaskbar(parent, wantFloating);",
        "widget = new QuotaTaskbar(parent, wantFloating); widget.SuppressShowing=true;",
      )
      .replace(
        'IntPtr parent = FindWindow("Shell_TrayWnd", null);',
        "IntPtr parent = TestParent;",
      )
      .replace(
        "  [STAThread] public static void Run()",
        "  public static IntPtr TestParent;\n  [STAThread] public static void Run()",
      );
    const script =
      "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::InputEncoding=[Text.UTF8Encoding]::new($false);[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing,System.Web.Extensions,UIAutomationClient,UIAutomationTypes,WindowsBase -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::ReadLine())));$quotaPipeParent=New-Object Windows.Forms.Form;$quotaPipeParent.ClientSize=New-Object Drawing.Size(1200,40);[QuotaTaskbar]::TestParent=$quotaPipeParent.Handle;[QuotaTaskbar]::Run();$quotaPipeParent.Dispose()";
    const child = spawn(
      path.join(
        process.env.SystemRoot,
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
    let diagnostics = "";
    child.stderr.on("data", (data) => (diagnostics += data));
    const events = [],
      lines = createInterface({ input: child.stdout });
    lines.on("line", (line) => {
      try {
        events.push(JSON.parse(line));
      } catch {}
    });
    const exit = new Promise((resolve) => child.once("close", resolve));
    async function until(check, timeoutMs = 5000) {
      const deadline = performance.now() + timeoutMs;
      while (performance.now() < deadline) {
        if (check()) return;
        if (child.exitCode !== null)
          throw Error(
            "Native host exited before the expected event: " + diagnostics,
          );
        await new Promise((r) => setTimeout(r, 25));
      }
      throw Error("Native protocol timeout " + diagnostics);
    }
    const row = (i) => ({
      providerId: "customVendor",
      period: "period" + i,
      label: "自定义厂商 · 中文周期" + i,
      windowLabel: "W" + i,
      remainingPercent: 60,
      timePercent: 50,
      countdown: "4h 0m",
    });
    const state = (rows) => ({
      visible: true,
      rows,
      strings: {
        hint: "中文查询提示",
        remaining: "剩余 {0}%",
        unavailable: "不可用",
        loading: "查询中",
      },
    });
    try {
      child.stdin.write(Buffer.from(source).toString("base64") + "\n");
      child.stdin.write(JSON.stringify(state([row(1)])) + "\n");
      // Cold C# compilation on a shared Windows runner can exceed five seconds.
      // Keep subsequent pipe/interaction deadlines short once the host is ready.
      await until(() => events.some((e) => e.type === "attached"), 15000);
      assert.ok(events.some((e) => e.attached && e.child && e.rendered));
      child.stdin.write(JSON.stringify({ rows: [null] }) + "\n");
      await until(() => events.some((e) => e.type === "input-error"));
      const count = events.length;
      child.stdin.write(
        JSON.stringify(state([row(1), row(2), { ...row(3), loading: true }])) +
          "\n",
      );
      await until(() => events.slice(count).some((e) => e.type === "attached"));
      let after = events.length;
      child.stdin.write(
        JSON.stringify({
          ...state([row(1), row(2)]),
          mode: "floating",
          floatingPosition: { x: 100, y: 100 },
        }) + "\n",
      );
      await until(() =>
        events.slice(after).some((e) => e.type === "attached" && e.floating),
      );
      const floating = events
        .slice(after)
        .find((e) => e.type === "attached" && e.floating);
      assert.equal(floating.attached, false);
      assert.equal(floating.child, false);
      assert.equal(floating.parent, 0);
      assert.equal(floating.topmost, true);
      assert.equal(floating.noActivate, true);
      assert.equal(floating.layout, "full");
      assert.equal(floating.rendered, true);
      assert.equal(floating.visible, false);
      after = events.length;
      child.stdin.write(
        JSON.stringify({ ...state([row(1)]), mode: "compact" }) + "\n",
      );
      await until(() =>
        events.slice(after).some((e) => e.attached && e.layout === "compact"),
      );
      assert.ok(events.slice(after).some((e) => e.child && !e.floating));
      after = events.length;
      child.stdin.write(
        JSON.stringify({ ...state([row(1)]), mode: "invalid" }) + "\n",
      );
      await until(() =>
        events.slice(after).some((e) => e.type === "input-error"),
      );
      assert.equal(diagnostics, "");
    } finally {
      child.stdin.end();
      const timer = setTimeout(() => child.kill(), 2000);
      await exit;
      clearTimeout(timer);
      lines.close();
    }
  },
);
