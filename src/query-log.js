const fs = require("node:fs/promises");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const { diagnosticSummary } = require("./query-diagnostics");
const LIMITS = Object.freeze({
  days: 7,
  fileBytes: 1024 * 1024,
  files: 10,
  queue: 256,
});
const kinds = new Set([
  "auth",
  "permission",
  "rate-limit",
  "network",
  "unavailable",
  "account-changed",
  "parse",
  "aborted",
]);
const sources = new Set(["manual", "automatic", "startup", "reconnect"]);
const localDay = (at) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

class QueryLog {
  constructor(
    directory,
    { enabled = true, now = Date.now, onChange = () => {}, limits = {} } = {},
  ) {
    this.directory = path.join(directory, "logs", "query");
    this.enabled = enabled;
    this.now = now;
    this.onChange = onChange;
    this.limits = { ...LIMITS, ...limits };
    this.session = randomBytes(8).toString("hex");
    this.tail = Promise.resolve();
    this.pending = 0;
    this.dropped = 0;
    this.issue = false;
    this.active = null;
    this.clearing = false;
    // Retention also applies when new logging is disabled.
    void this.enqueue(() => this.prepare()).catch(() => {});
  }
  snapshot() {
    return { enabled: this.enabled, issue: this.issue, dropped: this.dropped };
  }
  notify() {
    try {
      this.onChange();
    } catch {}
  }
  enqueue(task) {
    this.pending++;
    const work = this.tail.then(task);
    this.tail = work.then(
      () => {
        this.pending--;
        if (this.issue) {
          this.issue = false;
          this.notify();
        }
      },
      () => {
        this.pending--;
        this.active = null;
        if (!this.issue) {
          this.issue = true;
          this.notify();
        }
      },
    );
    return work;
  }
  async ensureDirectory() {
    for (const dir of [path.dirname(this.directory), this.directory]) {
      await fs.mkdir(dir, { recursive: true });
      const stat = await fs.lstat(dir);
      if (!stat.isDirectory() || stat.isSymbolicLink())
        throw Error("Unsafe log directory");
    }
  }
  async files() {
    const files = [];
    for (const entry of await fs.readdir(this.directory, {
      withFileTypes: true,
    })) {
      const match = /^query-(\d{4}-\d{2}-\d{2})-(\d{3,})\.jsonl$/.exec(
        entry.name,
      );
      if (!match || !entry.isFile() || Number(match[2]) < 1) continue;
      const at = Date.parse(match[1] + "T00:00:00Z");
      if (
        !Number.isFinite(at) ||
        new Date(at).toISOString().slice(0, 10) !== match[1]
      )
        continue;
      const file = path.join(this.directory, entry.name),
        stat = await fs.lstat(file);
      if (stat.isFile() && !stat.isSymbolicLink())
        files.push({
          file,
          name: entry.name,
          day: match[1],
          index: Number(match[2]),
          size: stat.size,
        });
    }
    return files.sort(
      (a, b) => a.day.localeCompare(b.day) || a.index - b.index,
    );
  }
  async prune(files, maximum, keep) {
    const oldest =
      Date.parse(localDay(this.now()) + "T00:00:00Z") -
      (this.limits.days - 1) * 86400000;
    const retained = [];
    for (const item of files) {
      if (item.file !== keep && Date.parse(item.day + "T00:00:00Z") < oldest)
        await fs.unlink(item.file);
      else retained.push(item);
    }
    while (retained.length > maximum) {
      const index = retained.findIndex((item) => item.file !== keep);
      if (index < 0) break;
      await fs.unlink(retained[index].file);
      retained.splice(index, 1);
    }
    return retained;
  }
  async prepare() {
    await this.ensureDirectory();
    await this.prune(await this.files(), this.limits.files);
    this.active = null;
  }
  setEnabled(value) {
    this.enabled = value;
    if (value) void this.enqueue(() => this.prepare()).catch(() => {});
    this.notify();
  }
  record(value) {
    if (!this.enabled || this.clearing) return false;
    if (this.pending >= this.limits.queue) {
      this.dropped++;
      this.notify();
      return false;
    }
    if (
      !["query-start", "query-end"].includes(value?.event) ||
      !/^[a-z][A-Za-z0-9-]{0,63}$/.test(value.providerId) ||
      !Number.isSafeInteger(value.queryId) ||
      value.queryId < 1
    )
      return false;
    const row = {
      time: new Date(this.now()).toISOString(),
      session: this.session,
      queryId: value.queryId,
      event: value.event,
      providerId: value.providerId,
      source: sources.has(value.source) ? value.source : "manual",
    };
    if (["success", "failure", "cancelled"].includes(value.outcome))
      row.outcome = value.outcome;
    if (kinds.has(value.kind)) row.kind = value.kind;
    if (Number.isFinite(value.durationMs))
      row.durationMs = Math.max(
        0,
        Math.min(86400000, Math.round(value.durationMs)),
      );
    const diagnostics = diagnosticSummary(value.diagnostics);
    if (Object.keys(diagnostics).length) row.diagnostics = diagnostics;
    const line = JSON.stringify(row) + "\n";
    void this.enqueue(() => this.append(line)).catch(() => {});
    return true;
  }
  async append(line) {
    const bytes = Buffer.byteLength(line),
      day = localDay(this.now());
    if (bytes > this.limits.fileBytes) throw Error("Oversized log record");
    if (
      !this.active ||
      this.active.day !== day ||
      this.active.size + bytes > this.limits.fileBytes
    ) {
      await this.ensureDirectory();
      let files = await this.prune(await this.files(), this.limits.files);
      const last = files.filter((item) => item.day === day).at(-1);
      if (last && last.size <= this.limits.fileBytes) {
        // A crash or full disk may leave a partial final line. Preserve complete records.
        const old = await fs.readFile(last.file);
        if (old.length && old.at(-1) !== 10) {
          last.size = old.lastIndexOf(10) + 1;
          await fs.truncate(last.file, last.size);
        }
      }
      const reuse = last && last.size + bytes <= this.limits.fileBytes;
      const index = reuse ? last.index : (last?.index || 0) + 1;
      const file = path.join(
        this.directory,
        `query-${day}-${String(index).padStart(3, "0")}.jsonl`,
      );
      if (!reuse) files = await this.prune(files, this.limits.files - 1);
      this.active = { file, day, size: reuse ? last.size : 0 };
    }
    const existing = await fs.lstat(this.active.file).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (existing && (!existing.isFile() || existing.isSymbolicLink()))
      throw Error("Unsafe log file");
    await fs.appendFile(this.active.file, line, { mode: 0o600 });
    this.active.size += bytes;
  }
  clear() {
    if (this.clearTask) return this.clearTask;
    this.clearing = true;
    this.clearTask = this.enqueue(async () => {
      await this.ensureDirectory();
      for (const item of await this.files()) await fs.unlink(item.file);
      this.active = null;
      this.dropped = 0;
    }).finally(() => {
      this.clearing = false;
      this.clearTask = null;
      this.notify();
    });
    return this.clearTask;
  }
  flush() {
    return this.tail;
  }
}
module.exports = { QueryLog, LIMITS };
