const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { createHash } = require("node:crypto");
const { createWindowsAgyIdentity } = require("../src/windows-agy-identity");
test(
  "native AGY reader returns fingerprints only, rereads changes, refuses tampered cache and cleans up",
  { skip: process.platform !== "win32", timeout: 25000 },
  async (t) => {
    const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "codepet-identity-test-"),
    );
    const file = path.join(root, "fixture.json"),
      sourceFile = path.join(root, "fixture.cs");
    const literal = (value) => '@"' + value.replaceAll('"', '""') + '"';
    let source = fs.readFileSync(
      path.join(__dirname, "../src/windows-agy-identity-host.cs"),
      "utf8",
    );
    const start = source.indexOf("  static string ReadStoredCredential()"),
      end = source.indexOf("  static object Identity(", start);
    source =
      source.slice(0, start) +
      `  static string ReadStoredCredential() { return File.ReadAllText(${literal(file)}); }\n` +
      source.slice(end);
    source = source.replace(
      "Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)",
      literal(path.join(root, "isolated-home")),
    );
    fs.writeFileSync(sourceFile, source);
    const helper = createWindowsAgyIdentity({ cacheParent: root, sourceFile });
    t.after(async () => {
      await helper.dispose();
      fs.rmSync(root, { recursive: true, force: true });
    });
    const write = (token, prefix = "") => {
      const raw = JSON.stringify({
        email: "fixture@example.test",
        token: { refresh_token: token },
      });
      fs.writeFileSync(
        file,
        prefix
          ? prefix +
              Buffer.from(raw).toString(
                prefix.includes("base64") ? "base64" : "hex",
              )
          : raw,
      );
    };
    write("private-first");
    const session = await helper.openSession();
    const first = await session.readIdentity();
    assert.equal(
      first.key,
      createHash("sha256").update("private-first").digest("hex"),
    );
    assert.equal(first.email, "fixture@example.test");
    assert.ok(!JSON.stringify(first).includes("private-first"));
    for (const prefix of ["go-keyring-base64:", "go-keyring-encoded:"]) {
      write("private-second", prefix);
      const next = await session.readIdentity();
      assert.notEqual(next.key, first.key);
      assert.deepEqual(Object.keys(next).sort(), ["email", "key"]);
    }
    fs.writeFileSync(file, "{}");
    assert.equal(await session.readIdentity(), null);
    await session.close();
    const controller = new AbortController();
    const aborted = await helper.openSession({ signal: controller.signal });
    controller.abort();
    await assert.rejects(
      aborted.readIdentity(),
      (error) => error.name === "AbortError",
    );
    await aborted.close();
    const directory = fs
      .readdirSync(root)
      .find((name) => name.startsWith("viewquota-agy-reader-"));
    const executable = path.join(root, directory, "reader.exe");
    const bytes = fs.readFileSync(executable);
    bytes[bytes.length - 1] ^= 1;
    fs.writeFileSync(executable, bytes);
    await assert.rejects(helper.openSession(), /integrity/);
    await helper.dispose();
    assert.equal(fs.existsSync(executable), false);
  },
);
