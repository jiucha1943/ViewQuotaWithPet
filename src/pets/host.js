const {
  BrowserWindow,
  ipcMain,
  screen,
  Menu,
  nativeImage,
} = require("electron");
const path = require("node:path"),
  { execFile } = require("node:child_process");
const { PetPackages } = require("./packages"),
  { ClipResources } = require("./clip-resources"),
  { PetPlayer } = require("./player"),
  { PetPointer } = require("./pointer"),
  { PetTopmost } = require("./topmost"),
  { RandomActions } = require("./random"),
  { QuotaAnimations } = require("./events"),
  { t } = require("../i18n");
function clampPosition(position, size, areas) {
  const p = position || {
    x: areas[0].x + areas[0].width - size.width - 30,
    y: areas[0].y + areas[0].height - size.height - 12,
  };
  const area = areas.reduce((a, b) =>
    distance(p, a) < distance(p, b) ? a : b,
  );
  return {
    x: Math.round(
      Math.max(area.x, Math.min(p.x, area.x + area.width - size.width)),
    ),
    y: Math.round(
      Math.max(area.y, Math.min(p.y, area.y + area.height - size.height)),
    ),
  };
}
function distance(p, a) {
  const x = Math.max(a.x, Math.min(p.x, a.x + a.width)),
    y = Math.max(a.y, Math.min(p.y, a.y + a.height));
  return (p.x - x) ** 2 + (p.y - y) ** 2;
}
function decodeImage(bytes) {
  const image = nativeImage.createFromBuffer(bytes);
  return image.isEmpty()
    ? null
    : { ...image.getSize(), bitmap: image.toBitmap() };
}
async function convertWebp(bytes) {
  const decoder = new BrowserWindow({
    show: false,
    webPreferences: {
      offscreen: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  let timer;
  try {
    await decoder.loadFile(path.join(__dirname, "decode.html"));
    const url = "data:image/webp;base64," + bytes.toString("base64");
    const operation = decoder.webContents.executeJavaScript(
      `new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>{try{if(image.width*image.height>16000000)throw Error('size');const c=document.createElement('canvas');c.width=image.width;c.height=image.height;c.getContext('2d').drawImage(image,0,0);resolve(c.toDataURL('image/png'));}catch(e){reject(e);}};image.onerror=()=>reject(Error('decode'));image.src=${JSON.stringify(url)};})`,
    );
    const result = await Promise.race([
      operation,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error("pet.badPackage")), 10000);
      }),
    ]);
    return Buffer.from(result.slice("data:image/png;base64,".length), "base64");
  } finally {
    clearTimeout(timer);
    decoder.destroy();
  }
}
class PetHost {
  constructor({
    directory,
    config,
    monitor,
    definitions,
    smoke = false,
    onChange = () => {},
    openSettings = () => {},
  }) {
    Object.assign(this, { config, smoke, onChange, openSettings });
    this.packages = new PetPackages(
      path.join(directory, "pets"),
      path.join(__dirname, "../assets/pets/builtin"),
      decodeImage,
      convertWebp,
    );
    let settings = config.read().pet,
      pack;
    try {
      pack = this.packages.load(settings.selectedId);
    } catch {
      pack = this.packages.load("builtin");
      settings = { ...settings, selectedId: "builtin" };
      config.save({ pet: settings });
    }
    this.player = new PetPlayer(new ClipResources(pack));
    this.player.visible = settings.visible;
    this.events = new QuotaAnimations(
      monitor,
      this.player,
      definitions,
      settings,
    );
    this.random = new RandomActions(this.player, settings);
    this.pointer = new PetPointer(this.player, {
      move: (dx, dy) => {
        if (!this.windowAlive()) return;
        const [x, y] = this.window.getPosition();
        this.place({ x: x + dx, y: y + dy });
      },
      persist: () => this.savePosition(),
    });
    this.createWindow();
    if (!smoke && process.platform === "win32")
      execFile(
        path.join(
          process.env.SystemRoot || "C:\\Windows",
          "System32/WindowsPowerShell/v1.0/powershell.exe",
        ),
        [
          "-NoLogo",
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SystemInformation]::DoubleClickTime; [System.Windows.Forms.SystemInformation]::DragSize.Width; [System.Windows.Forms.SystemInformation]::DragSize.Height",
        ],
        { windowsHide: true, timeout: 5000 },
        (error, out) => {
          if (error || this.disposed) return;
          const [ms, x, y] = out.trim().split(/\s+/).map(Number);
          if (ms >= 100 && ms <= 5000 && x > 0 && x <= 100 && y > 0 && y <= 100)
            Object.assign(this.pointer, {
              doubleClickMs: ms,
              dragX: x,
              dragY: y,
            });
        },
      );
    this.trusted = (e) =>
      this.windowAlive() &&
      !this.window.webContents.isDestroyed() &&
      e.sender === this.window.webContents &&
      e.senderFrame === this.window.webContents.mainFrame;
    ipcMain.handle("pet:get", (e) => {
      if (!this.trusted(e)) throw Error("Invalid sender");
      return this.payload(true);
    });
    this.onPointer = (e, kind, hit) => {
      if (!this.trusted(e)) return;
      const point = screen.getCursorScreenPoint();
      if (kind === "hover" && !this.pointer.origin)
        this.window.setIgnoreMouseEvents(!hit, { forward: true });
      else if (kind === "down" && hit) {
        this.window.setIgnoreMouseEvents(false);
        this.pointer.down(point);
        this.startTracking();
      } else if (kind === "up") {
        this.stopTracking();
        this.pointer.up(point);
      } else if (kind === "cancel") {
        this.stopTracking();
        this.pointer.cancel();
      } else if (kind === "menu" && hit)
        Menu.buildFromTemplate([
          { label: t("pet.settings"), click: () => openSettings("pets") },
          {
            label: t("pet.hide"),
            click: () => this.apply({ ...config.read().pet, visible: false }),
          },
        ]).popup({ window: this.window });
    };
    ipcMain.on("pet:pointer", this.onPointer);
    this.player.on("change", () => this.send());
    this.player.request("Greeting", "event");
  }
  windowAlive() {
    return Boolean(!this.disposed && this.window && !this.window.isDestroyed());
  }
  createWindow() {
    if (this.disposed || this.windowAlive()) return;
    const settings = this.config.read().pet,
      size = this.size(settings),
      position = clampPosition(
        settings.position,
        size,
        screen.getAllDisplays().map((d) => d.workArea),
      );
    const win = new BrowserWindow({
      title: t("app.name"),
      ...size,
      ...position,
      show: false,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      minWidth: 1,
      minHeight: 1,
      thickFrame: false,
      roundedCorners: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      webPreferences: {
        preload: path.join(__dirname, "preload.js"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: this.smoke,
        backgroundThrottling: !this.smoke,
      },
    });
    this.window = win;
    this.readyWindow = null;
    this.topmost?.dispose();
    this.topmost = new PetTopmost(win, {
      enabled: () => !this.disposed && this.config.read().pet.visible,
    });
    this.place(position, true);
    win.setMenuBarVisibility(false);
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.on("show", () => {
      if (!win.isDestroyed()) win.setSkipTaskbar(true);
    });
    win.on("close", (event) => {
      if (this.disposed) return;
      // Closing a pet is a visibility action, not application/window disposal.
      event.preventDefault();
      this.apply({ ...this.config.read().pet, visible: false });
    });
    win.on("closed", () => {
      if (this.window !== win) return;
      this.window = null;
      this.readyWindow = null;
      this.stopTracking();
      this.pointer.cancel();
      if (!this.disposed) this.player.setVisible(false);
    });
    win.once("ready-to-show", () => {
      if (this.window !== win || !this.windowAlive()) return;
      this.readyWindow = win;
      this.showWindow();
    });
    void win.loadFile(path.join(__dirname, "window.html")).catch((error) => {
      // Loading can be cancelled when quitting or when the native window closes.
      // A later explicit show recreates a lost window through apply().
      if (!this.disposed && this.window === win && !win.isDestroyed())
        console.error(
          "Unable to load desktop pet window:",
          error.code || error.name,
        );
    });
  }
  showWindow() {
    if (
      !this.windowAlive() ||
      this.readyWindow !== this.window ||
      this.smoke ||
      !this.config.read().pet.visible
    )
      return;
    this.window.setSkipTaskbar(true);
    this.window.showInactive();
    this.window.setSkipTaskbar(true);
  }
  size(settings) {
    return {
      width: Math.round(192 * settings.scale),
      height: Math.round(208 * settings.scale),
    };
  }
  place(position, resize = false) {
    if (!this.windowAlive()) return false;
    const win = this.window;
    // On fractional Windows DPI, setPosition() round-trips the current size
    // through DIP conversion and can grow it on every move. Always supply the
    // configured size; never use a previously rounded native width or height.
    const bounds = { ...position, ...this.size(this.config.read().pet) };
    // A non-resizable Windows window locks its minimum/maximum to its size.
    // Unlock while changing geometry so shrinking can cross the old minimum.
    if (resize) win.setResizable(true);
    try {
      win.setBounds(bounds, false);
    } finally {
      if (!win.isDestroyed()) {
        if (resize) {
          win.setResizable(false);
          // Reapply after native style changes from the resize unlock.
          win.setSkipTaskbar(true);
        }
      }
    }
    if (resize) this.topmost.refresh();
  }
  startTracking() {
    this.stopTracking();
    this.track = setInterval(() => {
      if (!this.windowAlive()) {
        this.stopTracking();
        this.pointer.cancel();
        return;
      }
      if (this.pointer.origin)
        this.pointer.motion(screen.getCursorScreenPoint());
    }, 16);
    this.track.unref?.();
  }
  stopTracking() {
    if (this.track) clearInterval(this.track);
    this.track = null;
  }
  payload(assets = false) {
    return {
      scene: this.player.snapshot(),
      size: this.size(this.config.read().pet),
      ...(assets
        ? {
            appName: t("app.name"),
            pack: this.packages.view(this.player.resources.id),
          }
        : {}),
    };
  }
  send(assets = false) {
    if (this.windowAlive() && !this.window.webContents.isDestroyed())
      this.window.webContents.send("pet:update", this.payload(assets));
  }
  savePosition() {
    if (!this.windowAlive()) return;
    this.clamp();
    const [x, y] = this.window.getPosition();
    this.config.save({
      pet: { ...this.config.read().pet, position: { x, y } },
    });
    this.onChange();
  }
  clamp() {
    if (!this.windowAlive()) return false;
    const bounds = this.window.getBounds(),
      size = this.size(this.config.read().pet),
      position = clampPosition(
        bounds,
        size,
        screen.getAllDisplays().map((d) => d.workArea),
      );
    this.place(position, true);
  }
  apply(settings) {
    if (this.disposed) return;
    const pack = this.packages.load(settings.selectedId);
    this.stopTracking();
    this.pointer.cancel();
    this.config.save({ pet: settings });
    if (pack.id !== this.player.resources.id) {
      this.player.setResources(new ClipResources(pack));
      this.send(true);
    }
    this.player.setVisible(settings.visible);
    this.random.configure(settings);
    this.events.configure(settings);
    if (settings.visible && !this.windowAlive()) this.createWindow();
    this.clamp();
    if (settings.visible) this.showWindow();
    else if (this.windowAlive()) this.window.hide();
    this.onChange();
  }
  async import(file) {
    const id = await this.packages.import(file);
    this.onChange();
    return id;
  }
  remove(id) {
    if (id === "builtin") throw Error("pet.builtinProtected");
    if (this.player.resources.id === id)
      this.apply({ ...this.config.read().pet, selectedId: "builtin" });
    this.packages.remove(id);
    this.onChange();
  }
  resume() {
    if (this.disposed) return;
    this.pointer.cancel();
    this.stopTracking();
    if (this.player.active?.source === "random")
      this.player.cancel(this.player.active.token);
    this.random.schedule();
    if (this.config.read().pet.visible && !this.windowAlive()) {
      this.player.setVisible(true);
      this.createWindow();
    }
    this.clamp();
    this.showWindow();
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.topmost?.dispose();
    this.stopTracking();
    this.pointer.cancel();
    this.random.dispose();
    this.events.dispose();
    this.player.dispose();
    ipcMain.removeHandler("pet:get");
    ipcMain.removeListener("pet:pointer", this.onPointer);
    const win = this.window;
    this.window = null;
    if (win && !win.isDestroyed()) win.destroy();
  }
}
module.exports = { PetHost, clampPosition, decodeImage, convertWebp };
