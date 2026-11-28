const { definitions } = require("../provider-definitions");
const { ProviderRegistry } = require("./registry");
const {
  CodexOfficialUsage,
  normalizeOfficialLimits,
} = require("../codex-official-usage");
const {
  createAntigravityCredentialStore,
} = require("../antigravity-credential");
const {
  fetchAntigravityUsage,
  clearUsageCache,
  parseAgyUsage,
} = require("../provider-usage");
const { normalizeReport } = require("../gemini-web-bridge");
const { timestamp } = require("../quota");
const { resolveCli } = require("./cli-paths");
const { commandNeedsShell } = require("../command-resolution");
const { QueryError } = require("../usage-policy");
const { t } = require("../i18n");
function parseGauges(raw, id) {
  if (!raw || !Array.isArray(raw.gauges)) throw new QueryError("parse");
  const target = raw.gauges.filter(
    (g) =>
      g.providerId === id &&
      (id === "codex"
        ? g.bucketId === "codex"
        : id === "agy"
          ? g.groupId === "gemini-models"
          : true),
  );
  const invalid =
    target.some((g) => !["5h", "week"].includes(g.period)) ||
    (id === "agy" && raw.gauges.length && !target.length);
  return {
    ...raw,
    windows: ["5h", "week"].map((windowId) => {
      const matches = target.filter((g) => g.period === windowId),
        g = matches[0];
      return {
        windowId,
        remainingPercent: g?.usedPercent == null ? null : 100 - g.usedPercent,
        resetAt: timestamp(g?.resetText),
        parseError: invalid || matches.length > 1 || Boolean(g?.parseError),
      };
    }),
  };
}
function createBuiltins({
  bridge,
  codex = new CodexOfficialUsage(),
  store = createAntigravityCredentialStore(),
  agyUsage = fetchAntigravityUsage,
  resolveCommand = resolveCli,
} = {}) {
  const queries = {
    codex: (options) => codex.query(options),
    geminiWeb: (options) => bridge.query(options),
    agy: async ({ signal }) => {
      let session;
      try {
        session = await store.openSession({ signal });
      } catch {
        signal?.throwIfAborted();
        throw new QueryError("unavailable");
      }
      try {
        const before = await session.readIdentity();
        signal?.throwIfAborted();
        if (!before?.key) throw new QueryError("auth");
        const account = {
          ...before,
          hasAuth: true,
          label: before.email || t("monitor.unknownAccount"),
        };
        const commandPath = resolveCommand("agy");
        if (!commandPath)
          throw new QueryError("unavailable", t("monitor.cliMissing", ["AGY"]));
        let data, failure;
        try {
          data = await agyUsage({
            commandPath,
            needsShell: commandNeedsShell(commandPath),
            force: true,
            accountHint: account.key,
            signal,
          });
        } catch (e) {
          failure = e;
        }
        signal?.throwIfAborted();
        if ((await session.readIdentity())?.key !== before.key)
          throw new QueryError("account-changed");
        if (failure) {
          failure.account = account;
          throw failure;
        }
        return { ...data, account };
      } catch (e) {
        clearUsageCache("agy");
        throw e;
      } finally {
        await session.close();
      }
    },
  };
  const registry = new ProviderRegistry();
  const parsers = {
    codex: (raw) =>
      parseGauges(
        { ...raw, gauges: normalizeOfficialLimits(raw.payload) },
        "codex",
      ),
    agy: (raw) => {
      const gauges = parseAgyUsage(raw.output);
      if (!gauges.length) throw new QueryError("parse");
      return parseGauges({ ...raw, gauges }, "agy");
    },
    geminiWeb: (raw) =>
      parseGauges(
        { ...normalizeReport(raw.report), source: raw.source },
        "geminiWeb",
      ),
  };
  for (const def of definitions)
    registry.register({
      ...def,
      query: queries[def.id],
      parse: parsers[def.id],
      ...(def.id === "agy"
        ? {
            setEnabled: (value) => {
              if (!value) store.dispose();
            },
            invalidate: () => {
              clearUsageCache("agy");
              store.dispose();
            },
            dispose: () => store.dispose(),
            onFailure: () => clearUsageCache("agy"),
          }
        : {}),
      ...(def.id === "geminiWeb"
        ? {
            setEnabled: (value) => bridge.setEnabled(value),
            dispose: () => bridge.dispose(),
          }
        : {}),
    });
  return registry;
}
module.exports = { createBuiltins, parseGauges };
