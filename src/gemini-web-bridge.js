const http = require("node:http");
const { EventEmitter } = require("node:events");
const {
  randomBytes,
  createHash,
  createHmac,
  timingSafeEqual,
} = require("node:crypto");
const { QueryError } = require("./usage-policy");
const { t } = require("./i18n");
const { diagnosticSummary } = require("./query-diagnostics");

const PORT = 47616;
const digest = (value) => createHash("sha256").update(value).digest("hex");
const extensionOrigin = (value) =>
  /^chrome-extension:\/\/[a-p]{32}$/.test(value || "");
const equal = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  a.length === b.length &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
const label = (value) =>
  typeof value === "string"
    ? value
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .trim()
        .slice(0, 48)
    : "";

function normalizeReport(body) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !Array.isArray(body.pools) ||
    body.pools.length > 8
  )
    throw new QueryError("parse");
  const gauges = [
    ["GXU_FIVE_HOURLY", "5h", 300],
    ["GXU_WEEKLY", "week", 10080],
  ].flatMap(([poolType, period, minutes]) => {
    const rows = body.pools.filter((row) => row?.poolType === poolType);
    if (rows.length !== 1) throw new QueryError("parse");
    const pool = rows[0],
      used = pool.percentageUsed;
    if (
      typeof used !== "number" ||
      !Number.isFinite(used) ||
      used < 0 ||
      used > 1
    )
      throw new QueryError("parse");
    const reset = pool.windowRefreshesAt;
    if (
      reset != null &&
      (typeof reset !== "string" ||
        !/^\d{4}-\d\d-\d\dT/.test(reset) ||
        !Number.isFinite(Date.parse(reset)))
    )
      throw new QueryError("parse");
    return [
      {
        providerId: "geminiWeb",
        period,
        windowMinutes: minutes,
        usedPercent: used * 100,
        label: t(period === "5h" ? "period.fiveHour" : "period.week"),
        resetText: reset || "",
      },
    ];
  });
  return {
    gauges,
    diagnostics: diagnosticSummary(body.diagnostics),
    plan:
      new Map([
        ["TIER1", "Google AI Pro"],
        ["TIER2", "Google AI Ultra"],
        ["TIER_NEON", "Google AI Ultra"],
        ["TIER_HELIUM", "Google AI Plus"],
      ]).get(body.tier) || "",
  };
}

// This listener accepts local quota messages only. It never requests Google or stores Google credentials.
class GeminiWebBridge extends EventEmitter {
  constructor({
    port = PORT,
    loadPair = () => null,
    savePair = () => {},
    now = Date.now,
    pollMs = 20000,
    queryMs = 35000,
  } = {}) {
    super();
    Object.assign(this, { port, loadPair, savePair, now, pollMs, queryMs });
    this.enabled = false;
    this.pair = null;
    this.server = null;
    this.pending = null;
    this.poll = null;
    this.lastSeen = 0;
  }
  snapshot() {
    return {
      enabled: this.enabled,
      listening: Boolean(this.server?.listening),
      port: this.port,
      paired: Boolean(this.pair),
      profile: this.pair?.profile || "",
      online:
        this.enabled &&
        Boolean(
          this.poll || (this.lastSeen && this.now() - this.lastSeen < 25000),
        ),
      error: this.listenError || null,
    };
  }
  publish() {
    this.emit("status", this.snapshot());
  }
  setEnabled(enabled) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) void this.start().catch(() => {});
    else this.close();
  }
  async start() {
    if (!this.enabled) throw new QueryError("unavailable", t("query.disabled"));
    if (this.starting) {
      await this.starting;
      if (this.enabled && !this.server?.listening) return this.start();
      return;
    }
    if (this.server?.listening) return;
    const saved = this.loadPair();
    if (
      saved &&
      extensionOrigin(saved.origin) &&
      /^[a-f0-9]{64}$/.test(saved.secretHash) &&
      /^[a-f0-9]{32}$/.test(saved.id) &&
      /^[A-Za-z0-9_-]{43}$/.test(saved.commandKey)
    ) {
      this.pair = {
        origin: saved.origin,
        secretHash: saved.secretHash,
        id: saved.id,
        profile: label(saved.profile),
        commandKey: saved.commandKey,
      };
    }
    const server = http.createServer(
      (req, res) =>
        void this.handle(req, res).catch(() => {
          if (!res.headersSent) res.writeHead(400);
          res.end();
        }),
    );
    this.server = server;
    this.listenError = null;
    server.headersTimeout = 5000;
    server.requestTimeout = 5000;
    server.maxHeadersCount = 20;
    this.starting = new Promise((resolve, reject) => {
      server.once("close", resolve);
      server.once("error", () => {
        this.listenError = t("geminiWeb.portError");
        this.server = null;
        this.publish();
        reject(new QueryError("unavailable", this.listenError));
      });
      server.listen(this.port, "127.0.0.1", () => {
        this.port = server.address().port;
        if (!this.enabled || this.server !== server) server.close();
        this.publish();
        resolve();
      });
    }).finally(() => {
      this.starting = null;
    });
    return this.starting;
  }
  async beginPairing() {
    await this.start();
    this.ticket = {
      code: randomBytes(24).toString("base64url"),
      expiresAt: this.now() + 120000,
    };
    return {
      code: this.ticket.code,
      expiresAt: this.ticket.expiresAt,
      port: this.port,
    };
  }
  reply(res, status, body) {
    if (res.writableEnded || res.destroyed) return;
    res.writeHead(status, {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    });
    res.end(body == null ? "" : JSON.stringify(body));
  }
  async body(req) {
    if (
      req.headers["content-type"] !== "application/json" ||
      Number(req.headers["content-length"]) > 8192
    )
      throw Error("bad body");
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 8192) throw Error("body too large");
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  }
  async handle(req, res) {
    const origin = req.headers.origin;
    if (
      !this.enabled ||
      req.headers.host !== `127.0.0.1:${this.port}` ||
      !extensionOrigin(origin)
    )
      return this.reply(res, 403);
    const route = req.url;
    if (!["/v1/pair", "/v1/poll", "/v1/result"].includes(route))
      return this.reply(res, 404);
    if (
      origin === this.pair?.origin ||
      (route === "/v1/pair" && this.ticket?.expiresAt > this.now())
    ) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Methods", "POST");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization",
      );
      res.setHeader("Vary", "Origin");
    }
    if (req.method === "OPTIONS")
      return this.reply(
        res,
        res.hasHeader("Access-Control-Allow-Origin") ? 204 : 403,
      );
    if (req.method !== "POST") return this.reply(res, 405);
    if (route !== "/v1/pair") {
      const token = req.headers.authorization;
      if (
        !this.pair ||
        this.pair.origin !== origin ||
        typeof token !== "string" ||
        !/^Bearer [A-Za-z0-9_-]{43}$/.test(token) ||
        !equal(digest(token.slice(7)), this.pair.secretHash)
      )
        return this.reply(res, 403);
    }
    const authorizedPair = this.pair;
    const data = await this.body(req);
    if (!this.enabled || (route !== "/v1/pair" && authorizedPair !== this.pair))
      return this.reply(res, 403);
    if (route === "/v1/pair") {
      if (
        !this.ticket ||
        this.ticket.expiresAt <= this.now() ||
        !equal(data?.code, this.ticket.code)
      )
        return this.reply(res, 403);
      const secret = randomBytes(32).toString("base64url");
      const pair = {
        id: randomBytes(16).toString("hex"),
        origin,
        secretHash: digest(secret),
        profile: label(data.profile),
        commandKey: randomBytes(32).toString("base64url"),
      };
      this.savePair(pair);
      this.cancel(new QueryError("account-changed"));
      this.endPoll(409);
      this.pair = pair;
      this.ticket = null;
      this.reply(res, 200, {
        secret,
        commandKey: pair.commandKey,
        protocol: 1,
      });
      this.emit("paired");
      this.publish();
      return;
    }
    if (route === "/v1/poll") {
      this.endPoll(409);
      this.poll = res;
      this.lastSeen = this.now();
      this.publish();
      const timer = setTimeout(() => {
        if (this.poll === res) {
          this.poll = null;
          this.reply(res, 204);
          this.publish();
        }
      }, this.pollMs);
      timer.unref?.();
      res.once("close", () => {
        clearTimeout(timer);
        if (this.poll === res) {
          this.poll = null;
          this.lastSeen = 0;
          this.publish();
        }
      });
      if (this.cancelled?.length)
        this.endPoll(200, { type: "cancel", id: this.cancelled.shift() });
      else if (this.pending && !this.pending.delivered) this.dispatch();
      return;
    }
    const job = this.pending;
    if (!job || !job.delivered || data?.id !== job.id)
      return this.reply(res, 409);
    if (data.error) {
      const kind = [
        "auth",
        "permission",
        "rate-limit",
        "parse",
        "network",
        "account-changed",
      ].includes(data.error)
        ? data.error
        : "network";
      const retryAfterMs = Number.isFinite(data.retryAfterMs)
        ? Math.min(86400000, Math.max(0, data.retryAfterMs))
        : 0;
      this.cancel(
        new QueryError(kind, null, {
          retryAfterMs,
          diagnostics: data.diagnostics,
        }),
      );
    } else {
      try {
        normalizeReport(data); // Validate the untrusted report at the bridge boundary.
        const source = {
          key: this.pair.id,
          label: this.pair.profile || t("geminiWeb.browserSource"),
          accountVerified: false,
        };
        const resolve = job.resolve;
        this.clearJob();
        resolve({ report: data, source });
      } catch {
        this.cancel(
          new QueryError("parse", null, {
            diagnostics: { stage: "bridge-report", reason: "invalid-report" },
          }),
        );
      }
    }
    this.reply(res, 204);
  }
  endPoll(status, body) {
    const poll = this.poll;
    this.poll = null;
    if (body?.type && this.pair)
      body = {
        ...body,
        signature: createHmac(
          "sha256",
          Buffer.from(this.pair.commandKey, "base64url"),
        )
          .update(JSON.stringify([body.type, body.id, body.expiresAt ?? null]))
          .digest("base64url"),
      };
    if (poll) this.reply(poll, status, body);
  }
  dispatch() {
    if (!this.poll || !this.pending || this.pending.delivered) return;
    this.pending.delivered = true;
    this.endPoll(200, {
      type: "query",
      id: this.pending.id,
      expiresAt: this.pending.expiresAt,
    });
  }
  async query({ signal } = {}) {
    signal?.throwIfAborted();
    await this.start();
    if (!this.pair)
      throw new QueryError("unavailable", t("geminiWeb.unpaired"), {
        diagnostics: { stage: "bridge-state", reason: "unpaired" },
      });
    if (!this.poll && this.now() - this.lastSeen > 25000)
      throw new QueryError("unavailable", t("geminiWeb.offline"), {
        diagnostics: { stage: "bridge-state", reason: "offline" },
      });
    if (this.pending) throw new QueryError("unavailable");
    return new Promise((resolve, reject) => {
      const abort = () => this.cancel(new QueryError("aborted"));
      const timer = setTimeout(
        () =>
          this.cancel(
            new QueryError("network", null, {
              diagnostics: { stage: "bridge-state", reason: "timeout" },
            }),
          ),
        this.queryMs,
      );
      timer.unref?.();
      this.pending = {
        id: randomBytes(16).toString("hex"),
        expiresAt: this.now() + this.queryMs,
        resolve,
        reject,
        timer,
        cleanup: () => signal?.removeEventListener("abort", abort),
      };
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) {
        abort();
        return;
      }
      this.dispatch();
    });
  }
  clearJob() {
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.cleanup();
      this.pending = null;
    }
  }
  cancel(error) {
    const job = this.pending;
    if (!job) return;
    this.clearJob();
    if (job.delivered) {
      if (this.poll) this.endPoll(200, { type: "cancel", id: job.id });
      else this.cancelled = [...(this.cancelled || []), job.id].slice(-16);
    }
    job.reject(error);
  }
  close() {
    this.ticket = null;
    this.lastSeen = 0;
    this.cancel(new QueryError("aborted"));
    this.cancelled = [];
    this.endPoll(503);
    this.server?.close();
    this.server?.closeAllConnections();
    this.server = null;
    this.publish();
  }
  dispose() {
    this.enabled = false;
    this.close();
  }
}
module.exports = { GeminiWebBridge, normalizeReport, PORT };
