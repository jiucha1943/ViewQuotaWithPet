const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

test("localization keys have one owner across resource files", () => {
  const owners = new Map();
  const directory = path.resolve(__dirname, "../src/i18n/locales");
  for (const name of fs
    .readdirSync(directory)
    .filter((n) => n.endsWith(".json"))) {
    const source = fs.readFileSync(path.join(directory, name), "utf8");
    const locale = /(?:^|\.)(zh-CN|en|ko)\.json$/.exec(name)?.[1];
    assert.ok(locale, "Unregistered resource locale: " + name);
    for (const [, key] of source.matchAll(/^\s*"([\w.-]+)"\s*:/gm)) {
      const id = locale + ":" + key;
      assert.ok(!owners.has(id), `${id}: ${owners.get(id)} and ${name}`);
      owners.set(id, name);
    }
  }
});

test("dynamic display names and HTML localization references resolve", () => {
  const resources = require("../src/i18n").snapshot().resources;
  const { definitions } = require("../src/provider-definitions");
  const { definitions: animations } = require("../src/pets/animations");
  const { modes } = require("../src/quota-display");
  const keys = [
    ...definitions.flatMap((p) => [
      p.nameKey,
      ...p.windows.flatMap((w) => [w.labelKey, w.shortLabelKey]),
    ]),
    ...Object.keys(animations).map((name) => "pet.action." + name),
    ...modes.map((mode) => "taskbar.mode." + mode),
    ...["general", "connections", "usage", "pets"].map((name) => "nav." + name),
    ...[
      "permission",
      "rate-limit",
      "network",
      "auth",
      "unavailable",
      "account-changed",
      "aborted",
      "parse",
    ].map((name) => "query.error." + name),
  ];
  for (const file of ["src/index.html", "src/pets/window.html"]) {
    const html = fs.readFileSync(path.resolve(__dirname, "..", file), "utf8");
    keys.push(...[...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]));
    for (const [, text] of html.matchAll(/>([^<>]+)</g))
      assert.equal(
        text.trim(),
        "",
        `${file}: hardcoded HTML text ${text.trim()}`,
      );
  }
  for (const key of keys) assert.ok(resources[key], "Missing resource: " + key);
});

for (const locale of ["zh_CN", "en", "ko"])
  test(`extension popup resolves its title, controls and every bridge state in ${locale}`, async () => {
    const directory = path.resolve(
      __dirname,
      "../browser-extension/gemini-web",
    );
    const messages = JSON.parse(
      fs.readFileSync(
        path.join(directory, "_locales", locale, "messages.json"),
        "utf8",
      ),
    );
    const html = fs.readFileSync(path.join(directory, "popup.html"), "utf8");
    const nodes = [...html.matchAll(/data-message="([^"]+)"/g)].map((m) => ({
      dataset: { message: m[1] },
      textContent: "",
    }));
    const controls = new Map();
    const control = (id) => {
      if (!controls.has(id))
        controls.set(id, { textContent: "", addEventListener() {} });
      return controls.get(id);
    };
    let current = {},
      changed;
    const context = vm.createContext({
      document: {
        documentElement: {},
        querySelectorAll: () => nodes,
        getElementById: control,
      },
      chrome: {
        i18n: {
          getMessage: (key) => {
            assert.ok(messages[key], "Missing extension resource: " + key);
            return messages[key].message;
          },
          getUILanguage: () => locale.replaceAll("_", "-"),
        },
        storage: {
          local: { get: async () => current },
          onChanged: {
            addListener: (fn) => {
              changed = fn;
            },
          },
        },
      },
    });
    vm.runInContext(
      fs.readFileSync(path.join(directory, "popup.js"), "utf8"),
      context,
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(
      context.document.documentElement.lang,
      messages.language_code.message,
    );
    for (const node of nodes)
      assert.equal(node.textContent, messages[node.dataset.message].message);
    assert.equal(
      control("status").textContent,
      messages.state_unpaired.message,
    );
    for (const state of [
      "ready",
      "offline",
      "querying",
      "auth",
      "permission",
      "parse",
      "network",
      "rate-limit",
      "account-changed",
    ]) {
      current = { pair: {}, bridgeStatus: { state } };
      changed();
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(
        control("status").textContent,
        messages["state_" + state.replaceAll("-", "_")].message,
      );
    }
    const manifest = JSON.parse(
      fs.readFileSync(path.join(directory, "manifest.json"), "utf8"),
    );
    for (const value of [manifest.name, manifest.description])
      assert.ok(messages[/^__MSG_(.+)__$/.exec(value)[1]]);
    for (const [, text] of html.matchAll(/>([^<>]+)</g))
      assert.equal(text.trim(), "");
  });

test("runtime localization references resolve and removed provider code is absent", () => {
  const files = [];
  function scan(dir) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name);
      if (item.isDirectory()) scan(file);
      else files.push(file);
    }
  }
  scan(path.resolve(__dirname, "../src"));
  const resources = {
    ...require("../src/i18n/locales/zh-CN.json"),
    ...require("../src/i18n/locales/ui.zh-CN.json"),
    ...require("../src/i18n/locales/pets.zh-CN.json"),
  };
  for (const file of files.filter((file) => file.endsWith(".js"))) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/\bt\(["']([\w.-]+)["']/g))
      if (!match[1].endsWith("."))
        assert.ok(resources[match[1]], file + ": " + match[1]);
    assert.doesNotMatch(
      source,
      /claude|grok|CodexWatcher|activity-bubble|codepet-codex-proxy/i,
    );
  }
});
