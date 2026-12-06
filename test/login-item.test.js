const test = require("node:test"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const { createLoginItem, LOGIN_ITEM_NAME } = require("../src/login-item");
const outer = "D:\\应用程序\\Quota Pet\\ViewQuotaWithPet-0.7.2.exe";
const inner =
  "C:\\Users\\example\\AppData\\Local\\Temp\\old\\ViewQuotaWithPet.exe";
const canonical = (value) =>
  path.win32.normalize(value.replace(/^"|"$/g, "")).toLowerCase();
function fixture(options = {}) {
  const entries = new Map(),
    writes = [],
    reads = [];
  const app = {
    isPackaged: true,
    getLoginItemSettings(options) {
      reads.push(options);
      return {
        launchItems: [...entries.values()].filter(
          (item) => canonical(item.path) === canonical(options.path),
        ),
      };
    },
    setLoginItemSettings(options) {
      writes.push(options);
      if (!options.openAtLogin) entries.delete(options.name);
      else
        entries.set(options.name, {
          name: options.name,
          path: options.path,
          args: options.args,
          enabled: options.enabled,
          scope: "user",
        });
    },
  };
  const login = createLoginItem({
    app,
    platform: "win32",
    execPath: inner,
    env: { PORTABLE_EXECUTABLE_FILE: outer },
    exists: () => true,
    ...options,
  });
  return { app, login, entries, writes, reads };
}

test("portable login uses the outer EXE, preserving spaces and Unicode without command-line arguments", () => {
  const { login, writes, reads } = fixture();
  assert.equal(login.set(true), true);
  assert.deepEqual(writes, [
    {
      path: outer,
      args: [],
      name: LOGIN_ITEM_NAME,
      openAtLogin: true,
      enabled: true,
    },
  ]);
  assert.deepEqual(reads[0], { path: `"${outer}"`, args: [] });
});

test("enabling replaces a stale temporary target under the same registry name; disabling removes it", () => {
  const { login, entries } = fixture();
  entries.set(LOGIN_ITEM_NAME, {
    name: LOGIN_ITEM_NAME,
    path: inner,
    args: [],
    scope: "user",
    enabled: true,
  });
  entries.set("unrelated", {
    name: "unrelated",
    path: outer,
    args: [],
    scope: "user",
    enabled: true,
  });
  assert.equal(login.refresh(), false);
  login.set(true);
  assert.equal(entries.size, 2);
  assert.equal(entries.get(LOGIN_ITEM_NAME).path, outer);
  login.set(false);
  assert.equal(login.read(), false);
  assert.equal(entries.has(LOGIN_ITEM_NAME), false);
  assert.equal(entries.has("unrelated"), true);
});

test("refresh reflects Task Manager disabling and never re-enables startup on its own", () => {
  const { login, entries, writes } = fixture();
  login.set(true);
  entries.get(LOGIN_ITEM_NAME).enabled = false;
  assert.equal(login.refresh(), false);
  assert.equal(writes.length, 1);
  login.set(true);
  assert.equal(login.read(), true);
});

test("unpacked distribution uses its stable process path; development, smoke and non-Windows never touch login items", () => {
  const { login, writes } = fixture({ env: {} });
  login.set(true);
  assert.equal(writes[0].path, inner);
  for (const options of [
    { platform: "linux" },
    { smoke: true },
    { app: { isPackaged: false } },
  ]) {
    const f = fixture(options);
    assert.equal(f.login.available, false);
    assert.equal(f.login.refresh(), false);
    assert.throws(() => f.login.set(true), /settings.startupFailed/);
    assert.equal(f.writes.length, 0);
    assert.equal(f.reads.length, 0);
  }
});

test("missing or invalid outer executable never falls back to a temporary inner target", () => {
  for (const options of [
    { exists: () => false },
    {
      exists: () => {
        throw Error("unavailable");
      },
    },
    { env: { PORTABLE_EXECUTABLE_FILE: "relative.exe" } },
  ]) {
    const { login, writes } = fixture(options);
    assert.throws(() => login.set(true), /settings.startupFailed/);
    assert.equal(writes.length, 0);
  }
});

test("readback failure or rejected registration cannot report startup enabled", () => {
  const f = fixture();
  f.app.setLoginItemSettings = () => {};
  assert.throws(() => f.login.set(true), /settings.startupFailed/);
  assert.equal(f.login.read(), false);
  f.app.getLoginItemSettings = () => {
    throw Error("registry denied");
  };
  assert.throws(() => f.login.refresh(), /registry denied/);
  assert.equal(f.login.read(), false);
});

test("registration must match our user entry and empty arguments, while Windows paths are case insensitive", () => {
  const { login, entries } = fixture();
  const entry = {
    name: LOGIN_ITEM_NAME,
    path: outer.toUpperCase(),
    args: [],
    scope: "user",
    enabled: true,
  };
  entries.set(LOGIN_ITEM_NAME, entry);
  assert.equal(login.refresh(), true);
  for (const patch of [
    { scope: "machine" },
    { name: "other" },
    { args: ["--smoke"] },
  ]) {
    entries.set(LOGIN_ITEM_NAME, { ...entry, ...patch });
    assert.equal(login.refresh(), false);
  }
});
