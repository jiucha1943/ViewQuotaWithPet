const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { definitions, resolveAnimation } = require("../src/pets/animations");
// Store-only ZIP fixtures exercise the actual importer and managed-copy reader.
function petZip(entries) {
  const crc32 = require("yauzl/crc32"),
    local = [],
    central = [];
  let offset = 0;
  for (const [name, bytes] of entries) {
    const n = Buffer.from(name),
      data = Buffer.from(bytes),
      crc = crc32(data),
      head = Buffer.alloc(30),
      dir = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50);
    head.writeUInt16LE(20, 4);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(n.length, 26);
    local.push(head, n, data);
    dir.writeUInt32LE(0x02014b50);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(n.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, n);
    offset += head.length + n.length + data.length;
  }
  const directory = Buffer.concat(central),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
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
  queryLog,
  pets,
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
    errors = [],
    skipped = [];
  try {
    const displayScale =
      require("electron").screen.getPrimaryDisplay().scaleFactor;
    if (process.env.VIEWQUOTA_SMOKE_SCALE)
      assert.equal(displayScale, Number(process.env.VIEWQUOTA_SMOKE_SCALE));
    let petWin = getWindows().petWindow;
    await until(() => petWin.webContents.isLoading() === false);
    const painted = async (window) =>
      window.webContents.executeJavaScript(
        `(()=>{const c=document.querySelector('canvas');if(!c||!c.width)return false;const a=c.getContext('2d').getImageData(0,0,c.width,c.height).data;return a.some((v,i)=>i%4===3&&v>0);})()`,
      );
    await until(() => painted(petWin));
    if (process.env.VIEWQUOTA_SMOKE_PHASE?.startsWith("locale-")) {
      const locale = process.env.VIEWQUOTA_SMOKE_PHASE.slice(7);
      const resources = snapshot().i18n.resources;
      assert.equal(snapshot().i18n.locale, locale);
      assert.equal(config.read().locale, locale);
      for (const adapter of registry.adapters) {
        adapter.query = async () => ({
          source: {
            key: "mock",
            label: "Smoke browser",
            accountVerified: false,
          },
          windows: adapter.windows.map((w) => ({
            windowId: w.id,
            remainingPercent: 62,
            resetAt: Date.now() + Math.min(w.durationMs, 3600000),
          })),
        });
        adapter.parse = (raw) => raw;
      }
      for (const meta of runtime.monitor.metadata.values())
        Object.assign(meta, {
          lastAttempt: null,
          backoffUntil: 0,
          paused: null,
        });
      runtime.monitor.configure({
        ...runtime.monitor.policy,
        autoMode: "off",
        intervalMinutes: 0,
        queryOnStartup: false,
        providers: Object.fromEntries(
          registry.adapters.map((p) => [p.id, true]),
        ),
      });
      await runtime.monitor.refresh();
      openSettings("general");
      await until(
        () => getWindows().settingsWindow?.webContents.isLoading() === false,
      );
      const win = getWindows().settingsWindow;
      await until(() =>
        win.webContents.executeJavaScript(
          "Boolean(document.querySelector('#interface-language'))",
        ),
      );
      assert.deepEqual(
        await win.webContents.executeJavaScript(
          "[...document.querySelector('#interface-language').options].map(o=>o.value)",
        ),
        ["system", "zh-CN", "en", "ko"],
      );
      for (const section of ["general", "usage", "connections", "pets"]) {
        await win.webContents.executeJavaScript(
          "location.hash=" + JSON.stringify(section),
        );
        await until(() =>
          win.webContents.executeJavaScript(
            `document.querySelector('#title').textContent===t('nav.${section}')`,
          ),
        );
        assert.equal(
          await win.webContents.executeJavaScript(
            "document.documentElement.lang",
          ),
          locale,
        );
        assert.equal(
          await win.webContents.executeJavaScript(
            "document.querySelector('#title').textContent",
          ),
          resources["nav." + section],
        );
        assert.equal(
          await win.webContents.executeJavaScript(
            "document.documentElement.scrollWidth<=innerWidth",
          ),
          true,
        );
        if (section === "pets") await until(() => painted(win));
        fs.writeFileSync(
          path.join(output, `locale-${locale}-${section}.png`),
          (await capture(win)).toPNG(),
        );
      }
      checks.push(
        "persisted language renders all four settings pages without horizontal overflow",
      );
      assert.equal(
        await win.webContents.executeJavaScript(
          "document.querySelector('#pet-action').options.length",
        ),
        13,
      );
      openPopup();
      await until(() => getWindows().popup?.webContents.isLoading() === false);
      const popup = getWindows().popup;
      await until(() =>
        popup.webContents.executeJavaScript(
          "Boolean(document.querySelector('#last-success-query'))",
        ),
      );
      assert.ok(
        await popup.webContents.executeJavaScript(
          "document.querySelector('#last-success-query').textContent===t('usage.lastSuccess',[date(state.monitor.lastSuccessAt)])",
        ),
      );
      assert.deepEqual(
        await popup.webContents.executeJavaScript(
          "[...document.querySelectorAll('#cards h2')].map(n=>n.textContent)",
        ),
        snapshot().definitions.map((p) => p.label),
      );
      assert.ok(
        await popup.webContents.executeJavaScript(
          "document.querySelector('#schedule').getBoundingClientRect().bottom<=innerHeight",
        ),
      );
      fs.writeFileSync(
        path.join(output, `locale-${locale}-popup.png`),
        (await capture(popup)).toPNG(),
      );
      checks.push(
        "provider names, periods, dates and fixed popup footer use the selected language",
      );
      const imageFailure = await win.webContents.executeJavaScript(`(async()=>{
        const OriginalImage=window.Image;try{
          window.Image=class{set src(value){queueMicrotask(()=>this.onerror());}};
          await run(()=>new PetCanvas(document.createElement('canvas')).load({images:{broken:'invalid'}}));
          return document.querySelector('#message').textContent;
        }finally{window.Image=OriginalImage;}
      })()`);
      assert.equal(imageFailure, resources["pet.imageDecodeFailed"]);
      checks.push("image loading failure displays the selected language");
      const attempts = runtime.monitor
        .snapshot()
        .providers.map((p) => p.lastAttempt);
      const next = locale === "en" ? "ko" : "zh-CN";
      await win.webContents.executeJavaScript("location.hash='general'");
      await until(() =>
        win.webContents.executeJavaScript(
          "Boolean(document.querySelector('#interface-language'))",
        ),
      );
      await win.webContents.executeJavaScript(
        `document.querySelector('#interface-language').value=${JSON.stringify(next)};document.querySelector('#interface-language').dispatchEvent(new Event('change'));`,
      );
      await until(() => config.read().locale === next);
      await until(() =>
        win.webContents.executeJavaScript(
          "document.querySelector('#message').textContent===t('settings.languageSaved')",
        ),
      );
      assert.equal(snapshot().i18n.locale, locale);
      assert.deepEqual(
        runtime.monitor.snapshot().providers.map((p) => p.lastAttempt),
        attempts,
      );
      checks.push(
        "language selection persists for next restart without mixing this session's language or querying quotas",
      );
      fs.writeFileSync(
        path.join(output, `locale-${locale}-report.json`),
        JSON.stringify({ ok: true, locale, checks, displayScale }, null, 2),
      );
      app.quit();
      return;
    }
    if (process.env.VIEWQUOTA_SMOKE_PHASE === "restart") {
      const receipt = JSON.parse(
        fs.readFileSync(
          path.join(process.env.VIEWQUOTA_HOME, "pet-restart.json"),
          "utf8",
        ),
      );
      assert.equal(config.read().pet.selectedId, "nappy-owl");
      assert.equal(config.read().quotaDisplay.mode, "floating");
      assert.deepEqual(config.read().quotaDisplay.floatingPosition, {
        x: 100,
        y: 100,
      });
      assert.equal(pets.player.resources.id, "nappy-owl");
      assert.equal(
        await petWin.webContents.executeJavaScript(
          "document.querySelector('canvas').getAttribute('aria-label')",
        ),
        "Nappy Owl",
      );
      checks.push(
        "real app restart restores imported Nappy Owl and renders its managed copy",
      );
      checks.push(
        "explicit floating mode and saved position survive an actual app restart",
      );
      openSettings("pets");
      await until(
        () => getWindows().settingsWindow?.webContents.isLoading() === false,
      );
      const win = getWindows().settingsWindow;
      await until(() =>
        win.webContents.executeJavaScript(
          "Boolean(document.querySelector('#pet-delete')&&!document.querySelector('#pet-delete').disabled)",
        ),
      );
      await win.webContents.executeJavaScript(
        "window.confirm=()=>true;document.querySelector('#pet-delete').click()",
      );
      await until(
        () =>
          config.read().pet.selectedId === "builtin" &&
          pets.packages.list().length === 1,
      );
      assert.equal(pets.player.resources.id, "builtin");
      assert.equal(
        fs.existsSync(path.join(process.env.VIEWQUOTA_HOME, "pets/nappy-owl")),
        false,
      );
      const hash = require("node:crypto")
        .createHash("sha256")
        .update(fs.readFileSync(process.env.VIEWQUOTA_IMPORT_FIXTURE))
        .digest("hex");
      assert.equal(hash, receipt.sha256);
      checks.push(
        "deleting active imported copy switches immediately to Moonstar and leaves original ZIP unchanged",
      );
      fs.writeFileSync(
        path.join(output, "pet-restart-report.json"),
        JSON.stringify({ ok: true, checks }, null, 2),
      );
      console.log(JSON.stringify({ ok: true, checks, phase: "restart" }));
      app.quit();
      return;
    }
    if (process.platform === "win32") {
      const { createLoginItem, LOGIN_ITEM_NAME } = require("../src/login-item");
      const testName = LOGIN_ITEM_NAME + ".smoke." + process.pid;
      // Native round trip under a test-only registry name. Never change the real
      // startup entry, even when testing the actual portable launcher.
      const nativeApp = {
        isPackaged: true,
        getLoginItemSettings: (options) => ({
          launchItems: app
            .getLoginItemSettings(options)
            .launchItems.filter((item) => item.name === testName)
            .map((item) => ({ ...item, name: LOGIN_ITEM_NAME })),
        }),
        setLoginItemSettings: (options) =>
          app.setLoginItemSettings({ ...options, name: testName }),
      };
      const login = createLoginItem({ app: nativeApp });
      try {
        assert.equal(login.set(true), true);
        const target = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
        const entry = app
          .getLoginItemSettings({
            path: /\s/.test(target) ? `"${target}"` : target,
            args: [],
          })
          .launchItems.find((item) => item.name === testName);
        assert.ok(entry);
        assert.equal(entry.path.toLowerCase(), target.toLowerCase());
        assert.deepEqual(entry.args, []);
        app.setLoginItemSettings({
          name: testName,
          path: target,
          args: [],
          openAtLogin: true,
          enabled: false,
        });
        assert.equal(login.refresh(), false);
        assert.equal(login.set(true), true);
        assert.equal(login.set(false), false);
      } finally {
        app.setLoginItemSettings({ name: testName, openAtLogin: false });
      }
      checks.push(
        "native login entry uses the launcher path, reflects system disabling, and removes the isolated test entry",
      );
      const topmost = await require("./pet-topmost-smoke").run();
      fs.writeFileSync(
        path.join(output, "pet-topmost-report.json"),
        JSON.stringify(topmost, null, 2),
      );
      checks.push(
        "native topmost demotion and competing peer recover without focus or geometry changes; hidden pet remains hidden",
      );
    }
    function dragWithoutGrowing(steps = 160) {
      const before = petWin.getSize(),
        scale = config.read().pet.scale,
        target = [Math.round(192 * scale), Math.round(208 * scale)];
      pets.pointer.down({ x: 100, y: 100 });
      for (let i = 1; i <= steps; i++) {
        pets.pointer.motion({ x: 100 + i, y: 100 + (i % 3) });
        const size = petWin.getSize();
        assert.ok(
          Math.abs(size[0] - target[0]) <= 2 &&
            Math.abs(size[1] - target[1]) <= 2,
          JSON.stringify({ before, after: size, step: i, scale }),
        );
      }
      pets.pointer.up({ x: 100 + steps, y: 100 + (steps % 3) });
      assert.equal(config.read().pet.scale, scale);
      const dropped = petWin.getSize();
      assert.ok(
        Math.abs(dropped[0] - target[0]) <= 2 &&
          Math.abs(dropped[1] - target[1]) <= 2,
        JSON.stringify({ before, dropped, scale }),
      );
      assert.equal(petWin.isResizable(), false);
    }
    dragWithoutGrowing(240);
    checks.push(
      "repeated native drag updates and drop preserve configured pet dimensions",
    );
    checks.push(
      "built-in Moonstar decodes and paints a transparent desktop canvas",
    );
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
        'document.querySelectorAll("#cards .card").length',
      ),
      3,
    );
    checks.push("settings lists exactly three registered providers");
    await win.webContents.executeJavaScript(
      'document.querySelector("#message").textContent="";document.querySelector("#query-mode").value="fixed";document.querySelector("#query-mode").dispatchEvent(new Event("change"));document.querySelector("#query-interval").value="30";document.querySelector("#save-query-schedule").click()',
    );
    await until(() => config.read().usageQuery.intervalMinutes === 30);
    await until(() =>
      win.webContents.executeJavaScript(
        'document.querySelector("#message").textContent === t("settings.saved") && document.querySelector("#query-interval").value === "30"',
      ),
    );
    checks.push("settings saves interval through trusted IPC");
    await win.webContents.executeJavaScript(
      'document.querySelector("#message").textContent="";document.querySelector("#query-interval").value="7";document.querySelector("#query-jitter").value="2";document.querySelector("#save-query-schedule").click()',
    );
    await until(
      () =>
        config.read().usageQuery.intervalMinutes === 7 &&
        config.read().usageQuery.jitterPercent === 2,
    );
    await until(() =>
      win.webContents.executeJavaScript(
        'document.querySelector("#message").textContent === t("settings.saved") && document.querySelector("#query-interval").value === "7" && document.querySelector("#query-jitter").value === "2"',
      ),
    );
    checks.push("whole-minute interval and custom jitter persist");
    await win.webContents.executeJavaScript(
      'document.querySelector("#query-jitter").value="100";document.querySelector("#save-query-schedule").click()',
    );
    await until(async () =>
      win.webContents.executeJavaScript(
        'document.querySelector("#message").textContent.includes("偏移")',
      ),
    );
    assert.equal(config.read().usageQuery.jitterPercent, 2);
    checks.push("percentage offsets of 100 or more are rejected");

    await win.webContents.executeJavaScript(
      'document.querySelector("#query-mode").value="adaptive";document.querySelector("#query-mode").dispatchEvent(new Event("change"));document.querySelector("#query-jitter").value="20";document.querySelector("#query-min-interval").value="1";document.querySelector("#query-max-interval").value="120";document.querySelector("#save-query-schedule").click()',
    );
    await until(() => config.read().usageQuery.autoMode === "adaptive");
    assert.equal(runtime.monitor.snapshot().intervalMinutes, 1);
    assert.equal(
      await win.webContents.executeJavaScript(
        'getComputedStyle(document.querySelector("#query-interval").parentElement).display',
      ),
      "none",
    );
    assert.notEqual(
      await win.webContents.executeJavaScript(
        'getComputedStyle(document.querySelector("#query-min-interval").parentElement).display',
      ),
      "none",
    );
    assert.equal(
      await win.webContents.executeJavaScript(
        'document.querySelector("#query-current-interval").textContent === t("usage.currentInterval", [1])',
      ),
      true,
    );
    fs.writeFileSync(
      path.join(output, "usage-adaptive.png"),
      (await capture(win)).toPNG(),
    );
    await win.webContents.executeJavaScript(
      'document.querySelector("#query-min-interval").value="121";document.querySelector("#save-query-schedule").click()',
    );
    await until(() =>
      win.webContents.executeJavaScript(
        'document.querySelector("#message").textContent.includes("基础间隔")',
      ),
    );
    assert.equal(config.read().usageQuery.minIntervalMinutes, 1);
    await win.webContents.executeJavaScript(
      'document.querySelector("#query-mode").value="off";document.querySelector("#query-mode").dispatchEvent(new Event("change"));document.querySelector("#query-min-interval").value="1";document.querySelector("#save-query-schedule").click()',
    );
    await until(() => config.read().usageQuery.autoMode === "off");
    assert.equal(runtime.monitor.nextAt, null);
    await win.webContents.executeJavaScript(
      'document.querySelector("#query-mode").value="fixed";document.querySelector("#query-mode").dispatchEvent(new Event("change"));document.querySelector("#save-query-schedule").click()',
    );
    await until(() => config.read().usageQuery.autoMode === "fixed");
    checks.push(
      "adaptive mode saves 1..120 bounds, displays current base, rejects reversed bounds and switches off without querying",
    );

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
    await queryLog.flush();
    assert.equal(
      await win.webContents.executeJavaScript(
        'Boolean(document.querySelector("#query-log-enabled"))',
      ),
      false,
    );
    assert.equal(
      await win.webContents.executeJavaScript(
        'document.querySelector("#save-query-schedule").parentElement === document.querySelector("#query-jitter").parentElement',
      ),
      true,
    );
    await win.webContents.executeJavaScript('location.hash="general"');
    await until(() =>
      win.webContents.executeJavaScript(
        'Boolean(document.querySelector("#query-log-enabled"))',
      ),
    );
    assert.equal(
      await win.webContents.executeJavaScript(
        'document.querySelector("#query-log-enabled").checked',
      ),
      true,
    );
    const readLogs = () =>
      fs
        .readdirSync(queryLog.directory)
        .filter((n) => /^query-.*\.jsonl$/.test(n))
        .flatMap((n) =>
          fs
            .readFileSync(path.join(queryLog.directory, n), "utf8")
            .trim()
            .split("\n")
            .filter(Boolean)
            .map(JSON.parse),
        );
    const logged = readLogs();
    assert.equal(logged.filter((r) => r.event === "query-start").length, 3);
    assert.equal(logged.filter((r) => r.outcome === "success").length, 3);
    assert.ok(!JSON.stringify(logged).includes("fixture@example.test"));
    await win.webContents.executeJavaScript(
      'document.querySelector("#query-log-enabled").click()',
    );
    await until(
      () => config.read().queryLogging === false && !queryLog.enabled,
    );
    await win.webContents.executeJavaScript(
      'document.querySelector("#query-log-enabled").click()',
    );
    await until(() => config.read().queryLogging === true && queryLog.enabled);
    const { dialog } = require("electron"),
      originalDialog = dialog.showMessageBox;
    let confirmation = 0;
    dialog.showMessageBox = async () => ({ response: confirmation });
    try {
      assert.equal(
        await win.webContents.executeJavaScript("window.quotaApp.clearLogs()"),
        false,
      );
      assert.equal(readLogs().length, logged.length);
      confirmation = 1;
      assert.equal(
        await win.webContents.executeJavaScript("window.quotaApp.clearLogs()"),
        true,
      );
      assert.equal(readLogs().length, 0);
    } finally {
      dialog.showMessageBox = originalDialog;
    }
    checks.push(
      "query logs capture real mock queries, toggle through settings, and require confirmation to clear without leaking accounts",
    );
    await win.webContents.executeJavaScript('location.hash="usage"');
    await until(() =>
      win.webContents.executeJavaScript(
        'Boolean(document.querySelector("#query-jitter"))',
      ),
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
    assert.equal(
      await win.webContents.executeJavaScript(
        'document.querySelectorAll("[id^=countdown-after-refresh-]").length',
      ),
      0,
    );
    await win.webContents.executeJavaScript('location.hash="usage"');
    await until(() =>
      win.webContents.executeJavaScript(
        'document.querySelectorAll("[id^=countdown-after-refresh-]").length===3',
      ),
    );
    const attemptsBeforeClockChange = snapshot().monitor.providers.map(
      (r) => r.lastAttempt,
    );
    assert.deepEqual(
      await win.webContents.executeJavaScript(
        '["codex","agy","geminiWeb"].map(id=>document.querySelector("#countdown-after-refresh-"+id).checked)',
      ),
      [false, true, true],
    );
    for (const id of ["codex", "agy", "geminiWeb"]) {
      const original = config.read().usageQuery.countdownAfterRefresh[id];
      await win.webContents.executeJavaScript(
        `document.querySelector('#countdown-after-refresh-${id}').click()`,
      );
      await until(
        () => config.read().usageQuery.countdownAfterRefresh[id] === !original,
      );
      assert.equal(
        snapshot().monitor.providers.find((r) => r.id === id)
          .countdownAfterRefresh,
        !original,
      );
      await win.webContents.executeJavaScript(
        `document.querySelector('#countdown-after-refresh-${id}').click()`,
      );
      await until(
        () => config.read().usageQuery.countdownAfterRefresh[id] === original,
      );
    }
    assert.deepEqual(
      snapshot().monitor.providers.map((r) => r.lastAttempt),
      attemptsBeforeClockChange,
    );
    checks.push(
      "Usage countdown switches sit below provider toggles and save immediately without querying",
    );
    openPopup();
    await until(() => getWindows().popup?.webContents.isLoading() === false);
    const popup = getWindows().popup;
    await until(async () =>
      popup.webContents.executeJavaScript(
        'document.querySelectorAll(".window").length===6',
      ),
    );
    checks.push("quota popup renders all registered windows");
    const footerBefore = await popup.webContents.executeJavaScript(`(()=>{
      const content=document.querySelector('#content'),footer=document.querySelector('#schedule'),header=document.querySelector('main>header');
      const rect=node=>{const r=node.getBoundingClientRect();return {top:r.top,bottom:r.bottom};};
      return {footer:rect(footer),header:rect(header),viewport:innerHeight,scrollable:content.scrollHeight>content.clientHeight,
        perSourceTimes:[...document.querySelectorAll('#cards>.card')].every(c=>c.textContent.includes('最近查询：')),
        latest:document.querySelector('#last-success-query').textContent===t('usage.lastSuccess',[date(state.monitor.lastSuccessAt)])};
    })()`);
    assert.equal(footerBefore.scrollable, true);
    assert.equal(footerBefore.perSourceTimes, true);
    assert.equal(footerBefore.latest, true);
    const footerAfter = await popup.webContents.executeJavaScript(`(()=>{
      const content=document.querySelector('#content');content.scrollTop=content.scrollHeight;
      const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {top:r.top,bottom:r.bottom};};
      return {footer:rect('#schedule'),header:rect('main>header'),content:rect('#content'),scrollTop:content.scrollTop,
        bodyScroll:document.scrollingElement.scrollTop,viewport:innerHeight,lastCard:rect('#cards>.card:last-child')};
    })()`);
    assert.ok(footerAfter.scrollTop > 0);
    assert.deepEqual(footerAfter.footer, footerBefore.footer);
    assert.deepEqual(footerAfter.header, footerBefore.header);
    assert.equal(footerAfter.bodyScroll, 0);
    assert.ok(footerAfter.content.bottom <= footerAfter.footer.top);
    assert.ok(footerAfter.footer.bottom <= footerAfter.viewport);
    assert.ok(footerAfter.lastCard.bottom <= footerAfter.content.bottom + 1);
    checks.push(
      "popup keeps next query and latest success fixed below scrolling cards while each provider retains its own time",
    );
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
    assert.ok(
      await win.webContents.executeJavaScript(
        `document.title===t('app.name') && document.querySelector('aside strong').textContent===t('app.name')`,
      ),
    );
    assert.equal(
      await pets.window.webContents.executeJavaScript("document.title"),
      snapshot().i18n.resources["app.name"],
    );
    const imageFailure = await win.webContents.executeJavaScript(`(async()=>{
      const OriginalImage=window.Image;
      try {
        window.Image=class {set src(value){queueMicrotask(()=>this.onerror());}};
        await run(()=>new PetCanvas(document.createElement('canvas')).load({images:{broken:'data:image/png;base64,invalid'}}));
        return document.querySelector('#message').textContent;
      } finally {window.Image=OriginalImage;document.querySelector('#message').textContent='';}
    })()`);
    assert.equal(
      imageFailure,
      snapshot().i18n.resources["pet.imageDecodeFailed"],
    );
    checks.push(
      "window titles and sidebar use localized app name; failed image decoding displays the localized error through the real UI handler",
    );
    await until(() =>
      win.webContents.executeJavaScript(
        "document.querySelector('#quota-display-mode')?.options.length===4",
      ),
    );
    const attempts = runtime.monitor
      .snapshot()
      .providers.map((p) => p.lastAttempt);
    for (const mode of ["compact", "floating", "full", "auto"]) {
      await win.webContents.executeJavaScript(
        `document.querySelector('#quota-display-mode').value=${JSON.stringify(mode)};document.querySelector('#quota-display-mode').dispatchEvent(new Event('change'));`,
      );
      await until(() => config.read().quotaDisplay.mode === mode);
    }
    assert.deepEqual(
      runtime.monitor.snapshot().providers.map((p) => p.lastAttempt),
      attempts,
    );
    assert.equal(
      require("../src/config").createConfig(app.getPath("userData")).read()
        .quotaDisplay.mode,
      "auto",
    );
    checks.push(
      "four quota display modes save through settings without additional quota requests",
    );
    const area = require("electron").screen.getPrimaryDisplay().workArea;
    const anchor = {
      x: area.x + area.width - 100,
      y: area.y + 12,
      width: 90,
      height: 40,
    };
    openPopup(anchor);
    const detail = getWindows().popup.getBounds();
    assert.ok(
      detail.x >= area.x - 2 &&
        detail.x + detail.width <= area.x + area.width + 2 &&
        detail.y >= area.y - 2 &&
        detail.y + detail.height <= area.y + area.height + 2,
    );
    if (area.height >= 714) assert.ok(detail.y >= anchor.y + anchor.height);
    assert.deepEqual(
      runtime.monitor.snapshot().providers.map((p) => p.lastAttempt),
      attempts,
    );
    checks.push(
      "details open next to a floating anchor inside the work area without querying",
    );
    await bridge.start();
    const ticket = await bridge.beginPairing();
    assert.equal(ticket.port, bridge.port);
    assert.ok(ticket.code);
    checks.push("isolated loopback bridge and pairing ticket available");
    assert.ok(runtime.monitor.snapshot().nextAt);
    assert.equal(config.read().usageQuery.intervalMinutes, 7);
    checks.push("query completion schedules next query and settings persist");
    await win.webContents.executeJavaScript('location.hash="pets"');
    await until(() =>
      win.webContents.executeJavaScript(
        "Boolean(document.querySelector('#pet-preview'))",
      ),
    );
    await until(() => painted(win));
    assert.equal(
      await win.webContents.executeJavaScript(
        "document.querySelector('#pet-action').options.length",
      ),
      13,
    );
    for (const [name, slot] of [
      ["UseUp", "use-up"],
      ["LongBreak", "long-break"],
      ["EndBreak", "jumping"],
      ["Greeting", "waving"],
      ["Clicked", "waving"],
      ["DoubleClicked", "jumping"],
      ["Query", "query"],
      ["Random1", "waving"],
      ["Random2", "jumping"],
    ]) {
      assert.equal(
        resolveAnimation(pets.player.resources, name).resolved,
        slot,
      );
    }
    checks.push(
      "animation settings preview all thirteen names, Moonstar extensions and generic fallback mapping",
    );
    assert.deepEqual(pets.player.resources.findExit("use-up").path, ["use-up"]);
    assert.equal(pets.player.resources.findExit("use-up").durationMs, 1730);
    assert.equal(pets.player.resources.findExit("long-break").durationMs, 2000);
    assert.equal(pets.player.resources.findExit("query").durationMs, 1180);
    assert.equal(config.read().pet.selectedId, "builtin");
    assert.equal(pets.packages.list()[0].displayName, "星月猫 · Moonstar");
    const provenance = require("../src/assets/pets/builtin/provenance.json");
    const assetDirectory = path.join(__dirname, "../src/assets/pets/builtin");
    for (const [name, expected] of Object.entries(provenance.fileSha256)) {
      assert.equal(
        require("node:crypto")
          .createHash("sha256")
          .update(fs.readFileSync(path.join(assetDirectory, name)))
          .digest("hex"),
        expected,
      );
    }
    assert.equal(
      await petWin.webContents.executeJavaScript(
        "document.querySelector('canvas').getAttribute('aria-label')",
      ),
      "星月猫 · Moonstar",
    );
    checks.push(
      "Moonstar source hashes and custom clip timings are preserved and builtin display name is consistent",
    );
    assert.deepEqual(pets.player.resources.findExit("random1").path, [
      "random1",
      "clicked",
      "waving",
    ]);
    assert.deepEqual(pets.player.resources.findExit("random2").path, [
      "random2",
      "double-clicked",
      "jumping",
    ]);
    await win.webContents.executeJavaScript(
      "document.querySelector('#pet-action').value='Random1';document.querySelector('#pet-action').dispatchEvent(new Event('change'))",
    );
    assert.ok(
      await win.webContents.executeJavaScript(
        "document.querySelector('#content').textContent.includes('random1 → clicked → waving')",
      ),
    );
    checks.push(
      "preview displays the requested clip and its actual fallback path",
    );
    for (const name of Object.keys(definitions)) {
      await win.webContents.executeJavaScript(
        `document.querySelector('#pet-action').value=${JSON.stringify(name)};document.querySelector('#pet-action').dispatchEvent(new Event('change'));`,
      );
      assert.equal(await painted(win), true);
    }
    await win.webContents.executeJavaScript(
      "document.querySelector('#pet-action').value='Clicked';document.querySelector('#pet-action').dispatchEvent(new Event('change'))",
    );
    const firstFrame = await win.webContents.executeJavaScript(
      "document.querySelector('#pet-preview').toDataURL()",
    );
    await pause(180);
    assert.notEqual(
      await win.webContents.executeJavaScript(
        "document.querySelector('#pet-preview').toDataURL()",
      ),
      firstFrame,
    );
    await win.webContents.executeJavaScript(
      "document.querySelector('#pet-action').value='Idle';document.querySelector('#pet-action').dispatchEvent(new Event('change'))",
    );
    checks.push(
      "all semantic previews paint and frame timing advances the canvas",
    );
    pets.player.cancel(pets.player.active?.token);
    const point = await petWin.webContents.executeJavaScript(
      `(()=>{const c=document.querySelector('canvas'),r=c.getBoundingClientRect(),data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let best,score=Infinity;for(let y=4;y<c.height-4;y+=2)for(let x=4;x<c.width-4;x+=2){const i=y*c.width+x;if([i,i-4,i+4,i-4*c.width,i+4*c.width].every(p=>data[p*4+3]>200)){const d=(x-c.width/2)**2+(y-c.height*0.65)**2;if(d<score){score=d;best={x:Math.round(r.x+(x+0.5)/c.width*r.width),y:Math.round(r.y+(y+0.5)/c.height*r.height)};}}}return best;})()`,
    );
    const click = (where) => {
      petWin.webContents.sendInputEvent({ type: "mouseMove", ...where });
      petWin.webContents.sendInputEvent({
        type: "mouseDown",
        button: "left",
        clickCount: 1,
        ...where,
      });
      petWin.webContents.sendInputEvent({
        type: "mouseUp",
        button: "left",
        clickCount: 1,
        ...where,
      });
    };
    const inputScreen = require("electron").screen,
      readCursor = inputScreen.getCursorScreenPoint;
    try {
      // Synthetic browser input must not depend on the user's physical mouse.
      inputScreen.getCursorScreenPoint = () => ({ x: 100, y: 100 });
      click(point);
      await until(
        () =>
          pets.player.active?.source === "user" &&
          pets.player.active?.name === "Clicked",
      );
      pets.player.cancel(pets.player.active.token);
      await until(() =>
        petWin.webContents.executeJavaScript(
          `view.scene?.name==='Idle' && view.hit(${point.x},${point.y})`,
        ),
      );
      click(point);
      await pause(50);
      click(point);
      await until(() => pets.player.active?.name === "DoubleClicked");
      pets.player.cancel(pets.player.active.token);
      click({ x: 1, y: 1 });
      await pause(600);
      assert.equal(pets.player.active, null);
    } finally {
      inputScreen.getCursorScreenPoint = readCursor;
    }
    checks.push(
      "desktop pointer IPC handles synthetic single/double clicks and ignores transparent corners",
    );
    await win.webContents.executeJavaScript(
      "document.querySelector('#pet-scale').value='125';document.querySelector('#pet-longBreakMinutes').value='180';document.querySelector('#pet-save').click()",
    );
    await until(() => config.read().pet.scale === 1.25);
    const [width, height] = petWin.getContentSize();
    // Windows can round fixed transparent bounds by a DIP at fractional DPI.
    assert.ok(Math.abs(width - 240) <= 2 && Math.abs(height - 260) <= 2);
    for (const percent of [200, 50, 150, 75, 100, 125]) {
      await win.webContents.executeJavaScript(
        `document.querySelector('#pet-scale').value='${percent}';document.querySelector('#pet-save').click()`,
      );
      await until(() => config.read().pet.scale === percent / 100);
      const size = petWin.getContentSize();
      assert.ok(
        Math.abs(size[0] - Math.round((192 * percent) / 100)) <= 2 &&
          Math.abs(size[1] - Math.round((208 * percent) / 100)) <= 2,
        JSON.stringify({ percent, size }),
      );
      dragWithoutGrowing(80);
      await until(() =>
        petWin.webContents.executeJavaScript(
          `(()=>{const r=document.querySelector('canvas').getBoundingClientRect();return r.width===${Math.round((192 * percent) / 100)}&&r.height===${Math.round((208 * percent) / 100)};})()`,
        ),
      );
    }
    checks.push(
      "repeated enlarge/shrink settings apply immediately and subsequent drags keep the new size",
    );
    await win.webContents.executeJavaScript(
      "document.querySelector('#pet-randomMinMinutes').value='31';document.querySelector('#pet-randomMaxMinutes').value='30';document.querySelector('#pet-save').click()",
    );
    await until(() =>
      win.webContents.executeJavaScript(
        "document.querySelector('#message').textContent.includes('最长等待')",
      ),
    );
    assert.equal(config.read().pet.randomMinMinutes, 10);
    checks.push(
      "animation settings persist size and reject reversed random range",
    );
    fs.writeFileSync(
      path.join(output, "pets-builtin.png"),
      (await capture(win)).toPNG(),
    );
    fs.writeFileSync(
      path.join(output, "pet-desktop.png"),
      (await capture(petWin)).toPNG(),
    );
    const previousFixture = process.env.VIEWQUOTA_IMPORT_FIXTURE;
    const v3Fixture = path.join(process.env.VIEWQUOTA_HOME, "v3-fixture.zip"),
      oldFixture = path.join(process.env.VIEWQUOTA_HOME, "v1-fixture.zip");
    const png = fs.readFileSync(
      path.join(__dirname, "../src/assets/pets/builtin/spritesheet.png"),
    );
    const { nativeImage } = require("electron");
    const original = nativeImage.createFromBuffer(png);
    const makeAtlas = (rows) => {
      const bytes = Buffer.alloc(1536 * 1872 * 4);
      for (const [destination, source] of rows)
        original
          .crop({ x: 0, y: source * 208, width: 1536, height: 208 })
          .toBitmap()
          .copy(bytes, destination * 208 * 1536 * 4);
      return nativeImage
        .createFromBitmap(bytes, { width: 1536, height: 1872 })
        .toPNG();
    };
    const extras0 = makeAtlas([
        [0, 3],
        [4, 0],
      ]),
      extras1 = makeAtlas([[8, 4]]);
    const makePack = (id, description, extraImages = []) =>
      petZip([
        [
          "pet.json",
          JSON.stringify({
            id,
            displayName: id,
            spritesheetPath: "sprite.png",
          }),
        ],
        ["sprite.png", png],
        ["viewquota.json", JSON.stringify(description)],
        ...extraImages,
      ]);
    fs.writeFileSync(
      v3Fixture,
      makePack(
        "migration-v3",
        {
          format: "viewquotawithpet",
          version: 3,
          atlases: ["extras_0.png", "extras_1.png"],
          clips: {
            "use-up": { atlas: 0, row: 0, frameDurationsMs: [150] },
            clicked: {
              atlas: 0,
              row: 0,
              frameDurationsMs: [100, 100, 100, 200, 999],
            },
            query: { atlas: 1, row: 8 },
            random2: { atlas: 0, row: 0 },
            "long-break": { atlas: 0, row: 4, frameDurationsMs: [400] },
          },
        },
        [
          ["extras_0.png", extras0],
          ["extras_1.png", extras1],
        ],
      ),
    );
    fs.writeFileSync(
      oldFixture,
      makePack("migration-v1", {
        format: "viewquotawithpet",
        version: 1,
        animations: { UseUp: { sheet: "sprite.png", frames: [] } },
      }),
    );
    try {
      process.env.VIEWQUOTA_IMPORT_FIXTURE = v3Fixture;
      await win.webContents.executeJavaScript(
        "document.querySelector('#pet-import').click()",
      );
      await until(() =>
        win.webContents.executeJavaScript(
          "document.querySelector('#pet-select').value==='migration-v3' && document.querySelector('#message').textContent.includes('导入成功')",
        ),
      );
      assert.equal(pets.player.resources.id, "builtin");
      pets.packages.cache.clear();
      const { ClipResources } = require("../src/pets/clip-resources");
      assert.equal(
        new ClipResources(pets.packages.load("migration-v3")).findExit("use-up")
          .frames[0].y,
        0,
      );
      await win.webContents.executeJavaScript(
        "document.querySelector('#pet-action').value='UseUp';document.querySelector('#pet-action').dispatchEvent(new Event('change'))",
      );
      await until(() =>
        win.webContents.executeJavaScript(
          "document.querySelector('#content').textContent.includes('片段解析路径：use-up')",
        ),
      );
      await win.webContents.executeJavaScript(
        "document.querySelector('#pet-use').click()",
      );
      await until(() => pets.player.resources.id === "migration-v3");
      pets.player.request("UseUp");
      assert.equal(pets.player.snapshot().clip.resolved, "use-up");
      assert.equal(pets.player.snapshot().clip.loop, false);
      assert.equal(pets.player.snapshot().clip.durationMs, 615);
      assert.deepEqual(
        pets.player.snapshot().clip.frames.map((f) => f.durationMs),
        [150, 155, 155, 155],
      );
      pets.player.cancel(pets.player.active?.token);
      for (const [name, path] of [
        ["Greeting", ["greeting", "waving"]],
        ["Clicked", ["clicked"]],
        ["Random1", ["random1", "clicked"]],
        ["Random2", ["random2"]],
        ["Query", ["query"]],
      ]) {
        pets.player.request(name);
        assert.deepEqual(pets.player.snapshot().clip.path, path);
        assert.equal(pets.player.snapshot().clip.loop, name === "Query");
        if (name === "Clicked" || name === "Random1")
          assert.equal(pets.player.snapshot().clip.durationMs, 500);
        if (name === "Query") {
          assert.equal(pets.player.snapshot().clip.frames[0].y, 8 * 208);
          assert.equal(pets.player.snapshot().clip.durationMs, 775);
        }
        pets.player.cancel(pets.player.active?.token);
      }
      pets.player.setBase("LongBreak");
      assert.equal(pets.player.snapshot().clip.resolved, "long-break");
      assert.equal(pets.player.snapshot().clip.loop, true);
      assert.equal(pets.player.snapshot().clip.durationMs, 1175);
      pets.player.setBase("Idle");
      await win.webContents.executeJavaScript(
        "window.confirm=()=>true;document.querySelector('#pet-delete').click()",
      );
      await until(
        () =>
          pets.player.resources.id === "builtin" &&
          pets.packages.list().length === 1,
      );
      assert.equal(pets.player.resources.findExit("use-up").resolved, "use-up");
      process.env.VIEWQUOTA_IMPORT_FIXTURE = oldFixture;
      await win.webContents.executeJavaScript(
        "document.querySelector('#pet-import').click()",
      );
      await until(() =>
        win.webContents.executeJavaScript(
          "document.querySelector('#message').textContent.includes('viewquota.json v3')",
        ),
      );
      assert.equal(pets.packages.list().length, 1);
      assert.equal(pets.player.resources.id, "builtin");
      checks.push(
        "real v3 multi-atlas ZIP imports and reloads rows with padded/truncated timings; whole-clip fallback and deletion work and v1 is rejected",
      );
    } finally {
      if (previousFixture)
        process.env.VIEWQUOTA_IMPORT_FIXTURE = previousFixture;
      else delete process.env.VIEWQUOTA_IMPORT_FIXTURE;
    }
    if (process.env.VIEWQUOTA_IMPORT_FIXTURE) {
      const crypto = require("node:crypto"),
        sha256 = crypto
          .createHash("sha256")
          .update(fs.readFileSync(process.env.VIEWQUOTA_IMPORT_FIXTURE))
          .digest("hex");
      await win.webContents.executeJavaScript(
        "document.querySelector('#pet-import').click()",
      );
      await until(() =>
        win.webContents.executeJavaScript(
          "document.querySelector('#pet-select').value==='nappy-owl'",
        ),
      );
      await until(() =>
        win.webContents.executeJavaScript(
          "document.querySelector('#message').textContent.includes('导入成功')",
        ),
      );
      assert.equal(config.read().pet.selectedId, "builtin");
      await win.webContents.executeJavaScript(
        "document.querySelector('#pet-use').click()",
      );
      await until(() => pets.player.resources.id === "nappy-owl");
      await until(() => painted(petWin));
      for (const [name, slot] of [
        ["UseUp", "failed"],
        ["LongBreak", "waiting"],
        ["EndBreak", "jumping"],
      ])
        assert.equal(
          resolveAnimation(pets.player.resources, name).resolved,
          slot,
        );
      await win.webContents.executeJavaScript(
        "document.querySelector('#pet-import').click()",
      );
      await until(() =>
        win.webContents.executeJavaScript(
          "document.querySelector('#message').textContent.includes('ID 已存在')",
        ),
      );
      assert.equal(pets.packages.list().length, 2);
      assert.equal(pets.player.resources.id, "nappy-owl");
      fs.writeFileSync(
        path.join(process.env.VIEWQUOTA_HOME, "pet-restart.json"),
        JSON.stringify({ sha256 }),
      );
      await win.webContents.executeJavaScript(
        "window.quotaApp.save({quotaDisplay:{mode:'floating',floatingPosition:{x:100,y:100}}})",
      );
      fs.writeFileSync(
        path.join(output, "pets-nappy-owl.png"),
        (await capture(win)).toPNG(),
      );
      checks.push(
        "real Nappy Owl ZIP imports without activation, previews, switches, resolves fallbacks and rejects duplicate ID",
      );
    } else
      skipped.push(
        "real Nappy Owl import/restart/delete: optional fixture ZIP unavailable",
      );
    const { ipcMain } = require("electron");
    const pointerListeners = ipcMain.listenerCount("pet:pointer");
    const playerListeners = pets.player.listenerCount("change");
    const selectedPet = config.read().pet.selectedId;
    pets.apply({ ...config.read().pet, visible: true });
    petWin.close();
    assert.equal(petWin.isDestroyed(), false);
    assert.equal(config.read().pet.visible, false);
    assert.equal(petWin.isVisible(), false);
    pets.apply({ ...config.read().pet, visible: true });
    assert.equal(getWindows().petWindow, petWin);
    assert.equal(pets.player.visible, true);
    await until(() => painted(petWin));
    const lostWindow = petWin;
    lostWindow.destroy();
    assert.equal(lostWindow.isDestroyed(), true);
    assert.equal(getWindows().petWindow, null);
    assert.doesNotThrow(() => pets.clamp());
    assert.doesNotThrow(() => pets.savePosition());
    pets.apply({ ...config.read().pet, visible: false });
    assert.equal(getWindows().petWindow, null);
    pets.apply({ ...config.read().pet, visible: true });
    petWin = getWindows().petWindow;
    assert.ok(petWin && petWin !== lostWindow && !petWin.isDestroyed());
    await until(() => !petWin.webContents.isLoading());
    await until(() => painted(petWin));
    assert.equal(pets.player.resources.id, selectedPet);
    assert.equal(ipcMain.listenerCount("pet:pointer"), pointerListeners);
    assert.equal(pets.player.listenerCount("change"), playerListeners);
    assert.equal(petWin.isFocusable(), false);
    for (const visible of [false, true, false, true])
      pets.apply({ ...config.read().pet, visible });
    assert.equal(getWindows().petWindow, petWin);
    assert.equal(pets.player.visible, true);
    checks.push(
      "closing the pet hides it; destroyed windows safely recreate on show without duplicate handlers or lost character settings",
    );
    assert.deepEqual(errors, []);
    checks.push("no CSP or renderer errors observed");
    fs.writeFileSync(
      path.join(output, "report.json"),
      JSON.stringify(
        { ok: true, checks, skipped, errors, displayScale },
        null,
        2,
      ),
    );
    console.log(JSON.stringify({ ok: true, checks, skipped, output }));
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
