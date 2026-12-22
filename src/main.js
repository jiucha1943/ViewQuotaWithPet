const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  Tray,
  nativeImage,
  shell,
  screen,
  powerMonitor,
  dialog,
} = require("electron");
const path = require("node:path");
const { createConfig } = require("./config"),
  {
    t,
    setLocale,
    localeOptions,
    snapshot: languageSnapshot,
  } = require("./i18n");
const { GeminiWebBridge } = require("./gemini-web-bridge"),
  { createBuiltins } = require("./providers/builtin"),
  { createRuntime } = require("./runtime"),
  { createTaskbar } = require("./windows-taskbar"),
  { validatePolicy } = require("./usage-policy");
const { PetHost } = require("./pets/host"),
  { validatePet } = require("./pets/config");
const { validateDisplay, modes: displayModes } = require("./quota-display");
const { QueryLog } = require("./query-log");
const { createLoginItem } = require("./login-item");
const { exportExtension } = require("./extension-directory");
app.setName("ViewQuotaWithPet");
app.setAppUserModelId("app.viewquotawithpet.desktop");
if (process.env.VIEWQUOTA_HOME)
  app.setPath("userData", path.resolve(process.env.VIEWQUOTA_HOME));
else
  app.setPath(
    "userData",
    path.join(app.getPath("appData"), "ViewQuotaWithPet"),
  );
let settingsWindow,
  popup,
  tray,
  taskbar,
  runtime,
  bridge,
  config,
  registry,
  pets,
  queryLog,
  loginItem,
  nativeStatus = "starting",
  quitReady = false,
  quitting = false;
const smoke = process.argv.includes("--smoke");
if (smoke && !process.env.VIEWQUOTA_HOME) app.exit(2);
if (smoke) app.disableHardwareAcceleration();
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_, args) => {
    if (args.includes("--usage")) openPopup();
    else openSettings();
  });
  app
    .whenReady()
    .then(start)
    .catch((error) => {
      console.error("ViewQuotaWithPet startup failed:", error.message);
      app.exit(1);
    });
}
app.on("window-all-closed", () => {});
app.on("before-quit", (event) => {
  if (quitReady) return;
  event.preventDefault();
  if (quitting) return;
  quitting = true;
  taskbar?.dispose();
  pets?.dispose();
  Promise.resolve(runtime?.dispose()).finally(async () => {
    await queryLog?.flush();
    tray?.destroy();
    quitReady = true;
    app.quit();
  });
});
function snapshot() {
  return {
    settings: { ...config.read(), openAtLogin: loginItem.read() },
    startupAvailable: loginItem.available,
    definitions: registry.definitions(),
    monitor: runtime.monitor.snapshot(),
    bridge: bridge.snapshot(),
    i18n: languageSnapshot(),
    version: app.getVersion(),
    queryLog: queryLog?.snapshot(),
    nativeStatus,
    pets: pets?.packages.list() || [],
  };
}
function publish() {
  if (!runtime) return;
  const value = snapshot();
  taskbar?.update(value.monitor);
  for (const win of [settingsWindow, popup])
    if (win && !win.isDestroyed()) win.webContents.send("app:update", value);
}
function makeWindow(options, mode) {
  const win = new BrowserWindow({
    ...options,
    title: t("app.name"),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      offscreen: smoke,
      backgroundThrottling: !smoke,
    },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.loadFile(path.join(__dirname, "index.html"), { query: { mode } });
  return win;
}
function openSettings(section = "usage") {
  if (!config) return;
  refreshLoginItem();
  if (!settingsWindow || settingsWindow.isDestroyed()) {
    settingsWindow = makeWindow(
      { width: 950, height: 740, minWidth: 720, minHeight: 520 },
      "settings",
    );
    settingsWindow.webContents.once("did-finish-load", () => {
      void settingsWindow.webContents.executeJavaScript(
        "location.hash=" + JSON.stringify(section),
      );
    });
    settingsWindow.once("ready-to-show", () => {
      if (!smoke) settingsWindow.show();
    });
    settingsWindow.on("closed", () => {
      settingsWindow = null;
    });
  } else {
    settingsWindow.webContents.send("app:update", snapshot());
    void settingsWindow.webContents.executeJavaScript(
      "location.hash=" + JSON.stringify(section),
    );
    if (!smoke) {
      settingsWindow.show();
      settingsWindow.focus();
    }
  }
}
function refreshLoginItem() {
  try {
    loginItem?.refresh();
  } catch {
    // An unavailable registry must not prevent startup or show a stale checkmark.
  }
}
function openPopup(anchor) {
  if (!config) return;
  const area = anchor
      ? screen.getDisplayMatching(anchor).workArea
      : screen.getPrimaryDisplay().workArea,
    width = Math.min(420, area.width),
    height = Math.min(650, area.height);
  const bounds = {
    width,
    height,
    x: Math.round(
      Math.max(
        area.x,
        Math.min(
          (anchor ? anchor.x + anchor.width : area.x + area.width) - width,
          area.x + area.width - width,
        ),
      ),
    ),
    y: Math.round(
      Math.max(
        area.y,
        Math.min(
          area.y + area.height - height,
          anchor &&
            anchor.y - height - 8 < area.y &&
            anchor.y + anchor.height + height + 8 <= area.y + area.height
            ? anchor.y + anchor.height + 8
            : (anchor ? anchor.y : area.y + area.height) - height - 8,
        ),
      ),
    ),
  };
  if (popup && !popup.isDestroyed() && popup.isVisible()) {
    popup.hide();
    return;
  }
  if (!popup || popup.isDestroyed()) {
    popup = makeWindow(
      {
        ...bounds,
        frame: false,
        resizable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
      },
      "popup",
    );
    popup.once("ready-to-show", () => {
      if (!smoke) {
        popup.show();
        popup.focus();
      }
    });
    popup.on("blur", () => popup?.hide());
    popup.on("closed", () => {
      popup = null;
    });
  } else {
    popup.setResizable(true);
    popup.setBounds(bounds);
    popup.setResizable(false);
    if (!smoke) {
      popup.show();
      popup.focus();
    }
  }
}
function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: t("app.usage"), click: () => openPopup() },
      { label: t("app.settings"), click: () => openSettings() },
      {
        label: t("pet.visible"),
        type: "checkbox",
        checked: config.read().pet.visible,
        click: (item) =>
          pets.apply({ ...config.read().pet, visible: item.checked }),
      },
      {
        label: t("app.showBar"),
        type: "checkbox",
        checked: config.read().taskbarUsageVisible,
        click: (item) => {
          config.save({ taskbarUsageVisible: item.checked });
          taskbar?.setVisible(item.checked);
          publish();
        },
      },
      {
        label: t("settings.quotaMode"),
        submenu: displayModes.map((mode) => ({
          label: t("taskbar.mode." + mode),
          type: "radio",
          checked: config.read().quotaDisplay.mode === mode,
          click: () => {
            const value = { ...config.read().quotaDisplay, mode };
            config.save({ quotaDisplay: value });
            taskbar?.setDisplay(value);
            refreshTray();
            publish();
          },
        })),
      },
      { type: "separator" },
      { label: t("app.quit"), click: () => app.quit() },
    ]),
  );
}
async function start() {
  config = createConfig(app.getPath("userData"));
  setLocale(config.read().locale, app.getLocale());
  loginItem = createLoginItem({ app, smoke });
  refreshLoginItem();
  queryLog = new QueryLog(app.getPath("userData"), {
    enabled: config.read().queryLogging,
    onChange: () => {
      if (runtime) publish();
    },
  });
  bridge = new GeminiWebBridge({
    ...(smoke ? { port: 0 } : {}),
    loadPair: () => config.loadPair(),
    savePair: (value) => config.savePair(value),
  });
  registry = createBuiltins({ bridge });
  runtime = createRuntime(registry, config, {
    log: (entry) => queryLog.record(entry),
  });
  pets = new PetHost({
    directory: app.getPath("userData"),
    config,
    monitor: runtime.monitor,
    definitions: registry.definitions(),
    smoke,
    onChange: () => {
      refreshTray();
      publish();
    },
    openSettings,
  });
  const trusted = (event) =>
    [settingsWindow, popup].some(
      (win) =>
        win &&
        !win.isDestroyed() &&
        event.sender === win.webContents &&
        event.senderFrame === win.webContents.mainFrame,
    );
  const handle = (channel, fn, settingsOnly = false) =>
    ipcMain.handle(channel, async (event, ...args) => {
      if (
        !trusted(event) ||
        (settingsOnly && event.sender !== settingsWindow?.webContents)
      )
        throw Error("Invalid sender");
      return fn(...args);
    });
  handle("app:get", () => {
    refreshLoginItem();
    return snapshot();
  });
  handle("app:save", (patch) => {
    if (
      !patch ||
      typeof patch !== "object" ||
      Array.isArray(patch) ||
      Object.keys(patch).some(
        (key) =>
          ![
            "locale",
            "openAtLogin",
            "taskbarUsageVisible",
            "usageQuery",
            "pet",
            "quotaDisplay",
            "queryLogging",
          ].includes(key),
      )
    )
      throw Error(t("common.invalid"));
    if (patch.locale !== undefined && !localeOptions.includes(patch.locale))
      throw Error(t("common.invalid"));
    for (const key of ["openAtLogin", "taskbarUsageVisible", "queryLogging"])
      if (patch[key] !== undefined && typeof patch[key] !== "boolean")
        throw Error(t("common.invalid"));
    if (patch.usageQuery !== undefined)
      patch.usageQuery = validatePolicy(patch.usageQuery, registry.adapters);
    if (patch.quotaDisplay !== undefined) {
      try {
        patch.quotaDisplay = validateDisplay(patch.quotaDisplay);
      } catch (e) {
        throw Error(t(e.message));
      }
    }
    if (patch.pet !== undefined) {
      try {
        patch.pet = validatePet(patch.pet);
        pets.packages.load(patch.pet.selectedId);
      } catch (e) {
        throw Error(t(e.message));
      }
    }
    if (patch.openAtLogin !== undefined) {
      try {
        loginItem.set(patch.openAtLogin);
      } catch {
        throw Error(t("settings.startupFailed"));
      }
    }
    config.save(patch);
    if (patch.queryLogging !== undefined)
      queryLog.setEnabled(patch.queryLogging);
    // Apply the selected language at the next start so cached provider messages,
    // native hints and all windows use one consistent language for this run.
    if (patch.usageQuery) runtime.monitor.configure(patch.usageQuery);
    if (patch.pet) pets.apply(patch.pet);
    if (patch.quotaDisplay) taskbar?.setDisplay(patch.quotaDisplay);
    if (patch.taskbarUsageVisible !== undefined)
      taskbar?.setVisible(patch.taskbarUsageVisible);
    refreshTray();
    publish();
    return snapshot();
  });
  handle("app:refresh", async (id) => {
    if (id !== undefined && !registry.adapters.some((p) => p.id === id))
      throw Error(t("common.invalid"));
    await runtime.monitor.refresh({
      source: "manual",
      providerIds: id ? [id] : undefined,
    });
    return snapshot();
  });
  handle("app:reconnect", async (id) => {
    await runtime.monitor.reconnect(id);
    return snapshot();
  });
  handle("app:pair", () => bridge.beginPairing());
  const petHandle = (channel, fn) =>
    ipcMain.handle(channel, async (event, ...args) => {
      if (!trusted(event) || event.sender !== settingsWindow?.webContents)
        throw Error("Invalid sender");
      try {
        return await fn(...args);
      } catch (e) {
        throw Error(
          t(e.message.startsWith("pet.") ? e.message : "pet.badPackage"),
        );
      }
    });
  petHandle("app:pet-preview", (id) => pets.packages.view(id));
  petHandle("app:pet-import", async () => {
    const fixture = smoke && process.env.VIEWQUOTA_IMPORT_FIXTURE;
    const result = fixture
      ? { filePaths: [fixture] }
      : await dialog.showOpenDialog(settingsWindow, {
          title: t("pet.import"),
          properties: ["openFile"],
          filters: [{ name: t("pet.zipFilter"), extensions: ["zip"] }],
        });
    if (result.canceled || !result.filePaths?.length) return null;
    return pets.import(result.filePaths[0]);
  });
  petHandle("app:pet-delete", (id) => {
    pets.remove(id);
    return snapshot();
  });
  handle(
    "app:logs-open",
    async () => {
      try {
        await queryLog.enqueue(() => queryLog.ensureDirectory());
        if (await shell.openPath(queryLog.directory)) throw Error("open");
      } catch {
        throw Error("logs.failed");
      }
    },
    true,
  );
  handle(
    "app:logs-clear",
    async () => {
      const result = await dialog.showMessageBox(settingsWindow, {
        type: "question",
        title: t("logs.title"),
        message: t("logs.confirm"),
        buttons: [t("logs.cancel"), t("logs.clear")],
        cancelId: 0,
        defaultId: 0,
      });
      if (result.response !== 1) return false;
      try {
        await queryLog.clear();
        return true;
      } catch {
        throw Error("logs.failed");
      }
    },
    true,
  );
  handle("app:extension", async () => {
    const source = app.isPackaged
      ? path.join(process.resourcesPath, "gemini-web-extension")
      : path.join(__dirname, "../browser-extension/gemini-web");
    const dir = exportExtension(source, app.getPath("userData"));
    const error = await shell.openPath(dir);
    if (error) throw Error(error);
  });
  ipcMain.on("app:settings", (event) => {
    if (trusted(event)) openSettings();
  });
  ipcMain.on("app:close", (event) => {
    if (trusted(event)) BrowserWindow.fromWebContents(event.sender)?.close();
  });
  runtime.monitor.on("update", publish);
  bridge.on("status", publish);
  bridge.on("paired", () => {
    runtime.monitor.invalidate("geminiWeb");
    publish();
  });
  if (!smoke) {
    tray = new Tray(
      nativeImage.createFromPath(path.join(__dirname, "../build/icon.png")),
    );
    tray.setToolTip(t("app.name"));
    tray.on("double-click", () => openPopup());
    refreshTray();
    taskbar = createTaskbar({
      definitions: registry.definitions(),
      visible: config.read().taskbarUsageVisible,
      display: config.read().quotaDisplay,
      onFloatingPosition: (position) => {
        config.save({
          quotaDisplay: {
            ...config.read().quotaDisplay,
            floatingPosition: position,
          },
        });
        publish();
      },
      onClick: () => void runtime.monitor.refresh({ source: "manual" }),
      onContextMenu: (rect) =>
        openPopup(
          screen.screenToDipRect
            ? screen.screenToDipRect(null, rect)
            : screen.screenToDipPoint
              ? { ...rect, ...screen.screenToDipPoint(rect) }
              : rect,
        ),
      onStatus: (status) => {
        nativeStatus = status;
        publish();
      },
    });
  }
  powerMonitor.on("resume", () => {
    runtime.monitor.resume();
    pets.resume();
  });
  screen.on("display-metrics-changed", () => {
    popup?.hide();
    pets.clamp();
  });
  screen.on("display-removed", () => pets.clamp());
  runtime.monitor.start();
  if (!smoke) void runtime.monitor.refreshOnStartup();
  if (process.argv.includes("--settings")) openSettings();
  if (process.argv.includes("--usage")) openPopup();
  if (smoke)
    await require("../scripts/app-smoke").run({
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
      getWindows: () => ({ settingsWindow, popup, petWindow: pets.window }),
    });
}
