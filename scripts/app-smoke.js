const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function capture(window) {
  let failure;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      window.webContents.invalidate();
      await pause(150);
      return await window.webContents.capturePage(undefined, {
        stayHidden: true,
        stayAwake: true,
      });
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}
async function until(check) {
  for (let i = 0; i < 150; i++) {
    if (await check()) return;
    await pause(30);
  }
  throw Error("UI timed out");
}
async function run({
  app,
  openSettings,
  openPopup,
  snapshot,
  config,
  registry,
  runtime,
  bridge,
  getWindows,
}) {
  const output = path.join(
    app.isPackaged
      ? process.env.VIEWQUOTA_HOME
      : path.resolve(__dirname, "../tmp"),
    "smoke",
  );
  fs.mkdirSync(output, { recursive: true });
  const checks = [],
    errors = [];
  try {
    assert.equal(
      runtime.monitor.snapshot().providers.some((p) => p.lastAttempt != null),
      false,
    );
    checks.push("smoke startup made no credential or quota calls");
    for (const adapter of registry.adapters) {
      adapter.query = async () => {
        await pause(30);
        return {
          account:
            adapter.id === "geminiWeb"
              ? null
              : {
                  key: "fixture-" + adapter.id,
                  email: "fixture@example.test",
                  hasAuth: true,
                },
          source:
            adapter.id === "geminiWeb"
              ? {
                  label: "隔离浏览器",
                  key: "fixture-browser",
                  accountVerified: false,
                }
              : null,
          windows: adapter.windows.map((w, i) => ({
            windowId: w.id,
            remainingPercent: i ? 38 : 62,
            resetAt: Date.now() + (i ? 3 * 86400000 : 2 * 3600000),
          })),
        };
      };
      adapter.parse = (raw) => raw;
    }
    openSettings("usage");
    await until(
      () => getWindows().settingsWindow?.webContents.isLoading() === false,
    );
    const win = getWindows().settingsWindow;
    win.webContents.on("console-message", (_event, _level, message) => {
      if (/error|refused|violat/i.test(message)) errors.push(message);
    });
    await until(async () =>
      win.webContents.executeJavaScript(
        'Boolean(document.querySelector("#query-interval"))',
      ),
    );
    assert.equal(
      await win.webContents.executeJavaScript(
        'document.querySelectorAll(".card").length',
      ),
      3,
    );
    checks.push("settings lists exactly three registered providers");
    await win.webContents.executeJavaScript(
      'document.querySelector("#query-interval").value="30";document.querySelector("#save-query-schedule").click()',
    );
    await until(() => config.read().usageQuery.intervalMinutes === 30);
    checks.push("settings saves interval through trusted IPC");
    await win.webContents.executeJavaScript(
      'document.querySelector("#query-interval").value="7";document.querySelector("#query-jitter").value="2";document.querySelector("#save-query-schedule").click()',
    );
    await until(
      () =>
        config.read().usageQuery.intervalMinutes === 7 &&
        config.read().usageQuery.jitterMinutes === 2,
    );
    checks.push("whole-minute interval and custom jitter persist");
    await win.webContents.executeJavaScript(
      'document.querySelector("#query-jitter").value="8";document.querySelector("#save-query-schedule").click()',
    );
    await until(async () =>
      win.webContents.executeJavaScript(
        'document.querySelector("#message").textContent.includes("偏移")',
      ),
    );
    assert.equal(config.read().usageQuery.jitterMinutes, 2);
    checks.push("offset larger than active interval is rejected");

    config.save({
      usageQuery: {
        ...runtime.monitor.policy,
        providers: Object.fromEntries(
          registry.adapters.map((a) => [a.id, true]),
        ),
      },
    });
    runtime.monitor.configure(config.read().usageQuery);
    const job = runtime.monitor.refresh();
    assert.ok(runtime.monitor.snapshot().providers.every((p) => p.loading));
    await job;
    await until(async () =>
      win.webContents.executeJavaScript(
        'document.querySelector("#cards").textContent.includes("62%")',
      ),
    );
    const text = await win.webContents.executeJavaScript(
      "document.body.textContent",
    );
    assert.ok(!text.includes("Grok") && !text.includes("Claude"));
    assert.ok(text.includes("62%") && text.includes("38%"));
    checks.push(
      "mock quotas reach real settings renderer without removed providers",
    );
    for (const id of ["codex", "agy"]) {
      const row = runtime.monitor.rows.get(id);
      runtime.monitor.rows.set(id, {
        ...row,
        windows: row.windows.map((w) => ({
          ...w,
          remainingPercent: 100,
          resetAt: null,
        })),
      });
    }
    runtime.monitor.publish();
    await until(async () =>
      win.webContents.executeJavaScript(
        'document.body.textContent.includes("额度已满，等待使用后开始计时")',
      ),
    );
    assert.equal(
      await win.webContents.executeJavaScript(
        'document.body.textContent.includes("Invalid Date")',
      ),
      false,
    );
    checks.push(
      "full quota idle state renders without an invented reset timestamp",
    );
    await pause(100);
    fs.writeFileSync(
      path.join(output, "usage.png"),
      (await capture(win)).toPNG(),
    );
    await win.webContents.executeJavaScript('location.hash="connections"');
    await until(async () =>
      win.webContents.executeJavaScript(
        'document.body.textContent.includes("生成浏览器配对码")',
      ),
    );
    fs.writeFileSync(
      path.join(output, "connections.png"),
      (await capture(win)).toPNG(),
    );
    checks.push("connection and pairing controls render");
    openPopup();
    await until(() => getWindows().popup?.webContents.isLoading() === false);
    const popup = getWindows().popup;
    await until(async () =>
      popup.webContents.executeJavaScript(
        'document.querySelectorAll(".window").length===6',
      ),
    );
    checks.push("quota popup renders all registered windows");
    fs.writeFileSync(
      path.join(output, "popup.png"),
      (await capture(popup)).toPNG(),
    );
    await win.webContents.executeJavaScript('location.hash="general"');
    await until(async () =>
      win.webContents.executeJavaScript(
        'Boolean(document.querySelector("select"))',
      ),
    );
    checks.push("general settings and localization render");
    await bridge.start();
    const ticket = await bridge.beginPairing();
    assert.equal(ticket.port, bridge.port);
    assert.ok(ticket.code);
    checks.push("isolated loopback bridge and pairing ticket available");
    assert.ok(runtime.monitor.snapshot().nextAt);
    assert.equal(config.read().usageQuery.intervalMinutes, 7);
    checks.push("query completion schedules next query and settings persist");
    assert.deepEqual(errors, []);
    checks.push("no CSP or renderer errors observed");
    fs.writeFileSync(
      path.join(output, "report.json"),
      JSON.stringify({ ok: true, checks, errors }, null, 2),
    );
    console.log(JSON.stringify({ ok: true, checks, output }));
    app.quit();
  } catch (e) {
    fs.writeFileSync(
      path.join(output, "report.json"),
      JSON.stringify({ ok: false, checks, error: e.stack, errors }, null, 2),
    );
    console.error(e);
    await runtime.dispose();
    app.exit(1);
  }
}
module.exports = { run };
