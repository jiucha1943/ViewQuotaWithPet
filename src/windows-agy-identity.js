const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { createHash } = require("node:crypto");
const { execFile, spawn } = require("node:child_process");
const { promisify } = require("node:util");
const { createInterface } = require("node:readline");
const run = promisify(execFile);
const digest = (data) => createHash("sha256").update(data).digest("hex");
const cancelled = () =>
  Object.assign(new Error("Cancelled"), { name: "AbortError" });

// Compile once per application lifetime into a fresh private directory. The
// expected binary hash stays in memory; an old on-disk manifest is never trusted.
function createWindowsAgyIdentity({
  cacheParent = os.tmpdir(),
  sourceFile = path.join(__dirname, "windows-agy-identity-host.cs"),
} = {}) {
  let compilation,
    compiled,
    disposed = false;
  const sessions = new Set();
  async function prepare() {
    if (disposed) throw cancelled();
    if (!compilation)
      compilation = (async () => {
        const directory = await fs.mkdtemp(
          path.join(cacheParent, "viewquota-agy-reader-"),
        );
        const source = path.join(directory, "reader.cs"),
          executable = path.join(directory, "reader.exe");
        compiled = { directory, source, executable };
        await fs.writeFile(source, await fs.readFile(sourceFile), {
          flag: "wx",
        });
        const framework = path.join(
          process.env.SystemRoot || "C:\\Windows",
          "Microsoft.NET",
          process.arch === "ia32" ? "Framework" : "Framework64",
          "v4.0.30319",
        );
        await run(
          path.join(framework, "csc.exe"),
          [
            "/nologo",
            "/target:exe",
            "/optimize+",
            "/codepage:65001",
            `/reference:${path.join(framework, "System.Web.Extensions.dll")}`,
            `/out:${executable}`,
            source,
          ],
          { cwd: directory, windowsHide: true, timeout: 15000 },
        );
        compiled.hash = digest(await fs.readFile(executable));
        return compiled;
      })();
    return compilation;
  }
  async function openSession({ signal } = {}) {
    signal?.throwIfAborted();
    const binary = await prepare();
    signal?.throwIfAborted();
    if (
      disposed ||
      (await fs.lstat(binary.executable)).isSymbolicLink() ||
      digest(await fs.readFile(binary.executable)) !== binary.hash
    )
      throw new Error("AGY identity reader integrity check failed");
    const child = spawn(binary.executable, [], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const lines = createInterface({ input: child.stdout });
    let waiter,
      failed,
      ended = false,
      bytes = 0;
    const fail = (error) => {
      failed = error;
      if (waiter) waiter.reject(error);
    };
    const exited = new Promise((resolve) =>
      child.once("close", () => {
        ended = true;
        fail(new Error("AGY identity reader closed"));
        resolve();
      }),
    );
    child.once("error", () =>
      fail(new Error("AGY identity reader unavailable")),
    );
    child.stdin.on("error", () =>
      fail(new Error("AGY identity reader unavailable")),
    );
    child.stderr.resume(); // Never retain or expose credential-bearing diagnostics.
    child.stdout.on("data", (data) => {
      bytes += data.length;
      if (bytes > 8192) {
        fail(new Error("Invalid identity response"));
        child.kill();
      }
    });
    lines.on("line", (line) => {
      if (!waiter) {
        fail(new Error("Unexpected identity response"));
        child.kill();
        return;
      }
      try {
        const value = JSON.parse(line);
        if (value?.missing === true && Object.keys(value).length === 1)
          waiter.resolve(null);
        else if (
          value &&
          /^[a-f0-9]{64}$/.test(value.key) &&
          (value.email === null ||
            (typeof value.email === "string" && value.email.length <= 254)) &&
          Object.keys(value).every((k) => ["key", "email"].includes(k))
        )
          waiter.resolve({ key: value.key, email: value.email });
        else throw Error();
      } catch {
        fail(new Error("Invalid identity response"));
        child.kill();
      }
    });
    const abort = () => {
      fail(cancelled());
      child.kill();
    };
    signal?.addEventListener("abort", abort, { once: true });
    const session = {
      async readIdentity() {
        signal?.throwIfAborted();
        if (failed) throw failed;
        if (waiter) throw new Error("Concurrent identity read");
        let timer;
        try {
          return await new Promise((resolve, reject) => {
            waiter = { resolve, reject };
            bytes = 0;
            timer = setTimeout(() => {
              fail(new Error("AGY identity reader timed out"));
              child.kill();
            }, 8000);
            child.stdin.write("read\n");
          });
        } finally {
          clearTimeout(timer);
          waiter = null;
        }
      },
      async close() {
        sessions.delete(session);
        signal?.removeEventListener("abort", abort);
        if (!ended) {
          child.stdin.end();
          const timer = setTimeout(() => child.kill(), 1000);
          try {
            await exited;
          } finally {
            clearTimeout(timer);
          }
        }
        lines.close();
      },
    };
    sessions.add(session);
    if (signal?.aborted) abort();
    return session;
  }
  return {
    openSession,
    async dispose() {
      disposed = true;
      await Promise.allSettled([...sessions].map((session) => session.close()));
      try {
        await compilation;
      } catch {}
      if (compiled) {
        // Remove only the three paths created here; never recursively delete a cache root.
        for (const file of [compiled.executable, compiled.source])
          await fs.unlink(file).catch(() => {});
        await fs.rmdir(compiled.directory).catch(() => {});
      }
    },
  };
}
module.exports = { createWindowsAgyIdentity };
