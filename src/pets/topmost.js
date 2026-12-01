// Windows can reorder topmost windows without updating Chromium's cached level.
// Reapply the native transition rather than trusting isAlwaysOnTop() alone.
class PetTopmost {
  constructor(
    window,
    {
      enabled = () => true,
      setTimer = setInterval,
      clearTimer = clearInterval,
    } = {},
  ) {
    Object.assign(this, { window, enabled, clearTimer });
    this.onShow = () => this.refresh();
    this.onClosed = () => this.dispose();
    window.on("show", this.onShow);
    window.on("closed", this.onClosed);
    this.timer = setTimer(() => this.refresh(), 2000);
    this.timer.unref?.();
  }
  refresh() {
    const win = this.window;
    if (
      this.disposed ||
      this.repairing ||
      !this.enabled() ||
      win.isDestroyed() ||
      !win.isVisible()
    )
      return false;
    this.repairing = true;
    try {
      // These operations do not activate/focus the non-focusable pet window.
      // A false->true transition also repairs externally cleared WS_EX_TOPMOST.
      win.setAlwaysOnTop(false);
      win.setAlwaysOnTop(true, "screen-saver");
      win.moveTop();
      return true;
    } finally {
      this.repairing = false;
    }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.clearTimer(this.timer);
    this.window.removeListener("show", this.onShow);
    this.window.removeListener("closed", this.onClosed);
  }
}
module.exports = { PetTopmost };
