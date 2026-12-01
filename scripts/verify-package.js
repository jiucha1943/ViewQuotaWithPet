// Verify the actual Windows package, including production dependencies and notices.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  asar = require("@electron/asar");
const root = path.resolve(__dirname, ".."),
  target = path.resolve(
    process.argv[2] ||
      path.join(
        root,
        "artifacts",
        require("../package.json").version,
        "win-unpacked",
      ),
  ),
  archive = path.join(target, "resources/app.asar");
const extract = (name) => asar.extractFile(archive, path.normalize(name));
function files(directory) {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? files(path.join(directory, e.name))
        : [path.join(directory, e.name)],
    );
}
const names = [
  ...files(path.join(root, "src")),
  path.join(root, "scripts/app-smoke.js"),
  path.join(root, "scripts/pet-topmost-smoke.js"),
  ...["LICENSE", "THIRD_PARTY_NOTICES.md", "build/icon.png"].map((n) =>
    path.join(root, n),
  ),
];
for (const file of names) {
  const relative = path.relative(root, file).replaceAll("\\", "/");
  assert.deepEqual(extract(relative), fs.readFileSync(file), relative);
}
const extension = files(path.join(root, "browser-extension/gemini-web"));
for (const file of extension)
  assert.deepEqual(
    fs.readFileSync(
      path.join(
        target,
        "resources/gemini-web-extension",
        path.relative(path.join(root, "browser-extension/gemini-web"), file),
      ),
    ),
    fs.readFileSync(file),
  );
const listing = asar.listPackage(archive).map((n) => n.replaceAll("\\", "/"));
assert.ok(
  !listing.some((n) => /^\/(CodePet|docs|test|tmp|\.git)(\/|$)/.test(n)),
);
const deps = new Set(
  listing.map((n) => /^\/node_modules\/([^/]+)/.exec(n)?.[1]).filter(Boolean),
);
assert.deepEqual([...deps].sort(), ["pend", "yauzl"]);
for (const name of deps) {
  const meta = JSON.parse(extract("node_modules/" + name + "/package.json"));
  assert.equal(meta.version, require(name + "/package.json").version);
  assert.ok(extract("node_modules/" + name + "/LICENSE").length > 100);
}
for (const name of ["LICENSE.electron.txt", "LICENSES.chromium.html"])
  assert.ok(fs.statSync(path.join(target, name)).size > 100);
const meta = JSON.parse(extract("package.json"));
assert.equal(meta.version, require("../package.json").version);
const report = {
  ok: true,
  version: meta.version,
  applicationFiles: names.length,
  extensionFiles: extension.length,
  runtimeDependencies: [...deps].sort(),
  target,
};
console.log(JSON.stringify(report, null, 2));
