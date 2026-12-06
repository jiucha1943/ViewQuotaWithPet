const fs = require("node:fs"),
  path = require("node:path");

const LOGIN_ITEM_NAME = "app.viewquotawithpet.desktop";

// A portable launcher extracts the running process into a temporary directory.
// Only the outer launcher is a durable Windows login target.
function createLoginItem({
  app,
  platform = process.platform,
  env = process.env,
  execPath = process.execPath,
  smoke = false,
  exists = (file) => fs.statSync(file).isFile(),
}) {
  const available = platform === "win32" && app.isPackaged && !smoke;
  const target = env.PORTABLE_EXECUTABLE_FILE || execPath;
  const options = { path: target, args: [] };
  let enabled = false;
  function targetExists() {
    try {
      return path.win32.isAbsolute(target) && exists(target);
    } catch {
      return false;
    }
  }
  function refresh() {
    enabled = false;
    if (!available) return enabled;
    // Electron's Windows launchItems lookup compares a command-line path. Quote
    // whitespace here; registration itself takes the unquoted executable path.
    const settings = app.getLoginItemSettings({
      ...options,
      path: /\s/.test(target) ? `"${target}"` : target,
    });
    enabled = Boolean(
      targetExists() &&
        settings.launchItems.some(
          (item) =>
            item.name === LOGIN_ITEM_NAME &&
            item.scope === "user" &&
            item.enabled &&
            item.args.length === 0 &&
            path.win32.normalize(item.path).toLowerCase() ===
              path.win32.normalize(target).toLowerCase(),
        ),
    );
    return enabled;
  }
  function set(value) {
    if (!available || (value && !targetExists()))
      throw Error("settings.startupFailed");
    app.setLoginItemSettings({
      ...options,
      name: LOGIN_ITEM_NAME,
      openAtLogin: value,
      enabled: value,
    });
    if (refresh() !== value) throw Error("settings.startupFailed");
    return enabled;
  }
  return { available, read: () => enabled, refresh, set };
}

module.exports = { createLoginItem, LOGIN_ITEM_NAME };
