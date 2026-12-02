// Adapted from lobner/gemini-usage (MIT), copyright 2026 Søren Løbner.
// See THIRD_PARTY_NOTICES.md. No Google credentials or raw responses leave this module.
export const ORIGIN = "https://gemini.google.com";
export const ASSET_BASE =
  "https://www.gstatic.com/bg3/boq-bard-web/islands/assets/";
const QUERY_PATH =
  "/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery";
const VARIABLES = {
  includeUsageLimits: true,
  g1Request: {
    entrypoints: [
      "GEMINI_USAGE_SETTINGS_UPGRADE_BANNER",
      "GEMINI_USAGE_SETTINGS_AI_CREDITS_UPSELL_CARD",
      "GEMINI_USAGE_SETTINGS_UPGRADE_AND_CREDITS_BANNER",
    ],
  },
  workspaceRequest: {
    recommendationsForSurfaceRequests: [
      {
        recommendationSurface: {
          rpOnramp: "GEMINI_CHAT_USAGE_LIMITS_UPSELL",
          version: "1",
        },
        maxRecommendationCount: 1,
      },
    ],
  },
};
const fail = (kind, retryAfterMs = 0, diagnostics = {}) =>
  Object.assign(new Error(kind), { kind, retryAfterMs, diagnostics });
export function findLoadingBundle(html) {
  // Surface replaced Loading on the usage route. Import maps also contain
  // locale-only *-messages-* bundles, which do not contain the Relay query.
  for (const entry of ["Surface", "Loading"]) {
    const pattern = new RegExp(
      `\\b(UsagePage${entry}-(?!messages-)[\\w-]+\\.js)\\b`,
      "g",
    );
    const names = [...new Set([...html.matchAll(pattern)].map((m) => m[1]))];
    if (names.length > 1) return "";
    if (names.length === 1) return names[0];
  }
  return "";
}
export function findQueryId(js) {
  return /id:`([^`]+)`,metadata:\{\},name:`UsagePageQuery`/.exec(js)?.[1] || "";
}
export function queryUrl(id) {
  return `${ORIGIN}${QUERY_PATH}?${new URLSearchParams({ query_signature: id, variables: JSON.stringify(VARIABLES) })}`;
}
export function parseUsageResponse(text) {
  let diagnostics = { stage: "response-json" };
  let payloads;
  try {
    payloads = JSON.parse(text.slice(text.indexOf("[")));
  } catch {
    throw fail("parse", 0, { ...diagnostics, reason: "invalid-json" });
  }
  if (!Array.isArray(payloads))
    throw fail("parse", 0, { ...diagnostics, reason: "invalid-json" });
  diagnostics = {
    stage: "usage-info",
    payloadCount: payloads.length,
    hasViewer: payloads.some((p) => Boolean(p?.data?.viewer)),
    hasGated: payloads.some((p) =>
      Boolean(p?.data?.viewer?.if_can_see_usage_limits),
    ),
    hasLegacy: payloads.some((p) =>
      Boolean(p?.data?.viewer?.rpcs?.getUsageInfo),
    ),
    hasGraphQLErrors: payloads.some(
      (p) => Array.isArray(p?.errors) && p.errors.length > 0,
    ),
  };
  const selected = payloads
    .map((p) => {
      const viewer = p?.data?.viewer;
      // Current UsagePageQuery gates quotas behind this named viewer alias.
      // Its root rpcs may still contain unrelated settings. Prefer gated data;
      // only older responses without it use the original direct path.
      const gated = viewer?.if_can_see_usage_limits?.rpcs?.getUsageInfo;
      return {
        info: gated ?? viewer?.rpcs?.getUsageInfo,
        format: gated != null ? "gated" : "legacy",
      };
    })
    .find((value) => Array.isArray(value.info?.pools));
  if (!selected)
    throw fail("parse", 0, {
      ...diagnostics,
      format: "missing",
      reason: "missing-usage-info",
    });
  const { info, format } = selected;
  diagnostics = {
    ...diagnostics,
    stage: "quota-pools",
    format,
    poolCount: info.pools.length,
  };
  const pools = ["GXU_FIVE_HOURLY", "GXU_WEEKLY"].map((poolType) => {
    const matches = info.pools.filter((p) => p?.poolType === poolType);
    if (matches.length !== 1)
      throw fail("parse", 0, {
        ...diagnostics,
        reason: "missing-or-duplicate-pool",
      });
    const pool = matches[0],
      used = pool.percentageUsed,
      reset = pool.gxu?.windowRefreshesAt;
    if (
      typeof used !== "number" ||
      !Number.isFinite(used) ||
      used < 0 ||
      used > 1
    )
      throw fail("parse", 0, { ...diagnostics, reason: "invalid-percentage" });
    if (
      reset != null &&
      (typeof reset !== "string" ||
        !/^\d{4}-\d\d-\d\dT/.test(reset) ||
        !Number.isFinite(Date.parse(reset)))
    )
      throw fail("parse", 0, { ...diagnostics, reason: "invalid-reset" });
    return { poolType, percentageUsed: used, windowRefreshesAt: reset ?? null };
  });
  return {
    pools,
    diagnostics,
    tier: ["TIER1", "TIER2", "TIER_NEON", "TIER_HELIUM"].includes(
      info.subscriptionTier,
    )
      ? info.subscriptionTier
      : "",
  };
}
export function createUsageReader({ fetchImpl = fetch, now = Date.now } = {}) {
  let cached;
  async function get(url, signal, limit, stage) {
    let response;
    try {
      response = await fetchImpl(url, {
        credentials: "include",
        redirect: "manual",
        signal,
        headers: { Accept: "application/json, text/html;q=0.9" },
      });
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      throw fail("network", 0, { stage, reason: "request-failed" });
    }
    if (
      response.type === "opaqueredirect" ||
      (response.status >= 300 && response.status < 400)
    )
      // A hidden redirect does not establish that authentication expired.
      // Keep manual mode: do not follow an unknown destination or add retries.
      throw fail("network", 0, { stage, reason: "redirect" });
    if (response.status === 401)
      throw fail("auth", 0, { stage, reason: "http", httpStatus: 401 });
    if (response.status === 403)
      throw fail("permission", 0, { stage, reason: "http", httpStatus: 403 });
    if (response.status === 429) {
      const retry = response.headers.get("Retry-After");
      const delay = /^\d+$/.test(retry || "")
        ? Number(retry) * 1000
        : Math.max(0, Date.parse(retry) - now());
      throw fail(
        "rate-limit",
        Number.isFinite(delay) ? Math.min(delay, 86400000) : 0,
        { stage, reason: "http", httpStatus: 429 },
      );
    }
    if (!response.ok)
      throw fail("network", 0, {
        stage,
        reason: "http",
        httpStatus: response.status,
      });
    if (response.url && new URL(response.url).origin !== new URL(url).origin)
      throw fail("network", 0, { stage, reason: "redirect" });
    const chunks = [];
    let size = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit)
          throw fail("parse", 0, {
            stage,
            reason: "response-too-large",
            httpStatus: response.status,
          });
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return { text: new TextDecoder().decode(bytes), status: response.status };
  }
  async function discover(signal) {
    const page = await get(
      `${ORIGIN}/usage`,
      signal,
      4 * 1024 * 1024,
      "usage-page",
    );
    // A normal page can contain sign-in links. Missing query assets establish
    // a discovery/format failure, not an expired browser session.
    const bundle = findLoadingBundle(page.text);
    if (!bundle)
      throw fail("parse", 0, {
        stage: "usage-page",
        reason: "missing-bundle",
        httpStatus: page.status,
      });
    const script = await get(
      ASSET_BASE + bundle,
      signal,
      2 * 1024 * 1024,
      "query-bundle",
    );
    const id = findQueryId(script.text);
    if (!id)
      throw fail("parse", 0, {
        stage: "query-bundle",
        reason: "missing-query-id",
        httpStatus: script.status,
      });
    return (cached = { id, at: now() });
  }
  return async ({ signal }) => {
    const query =
      cached && now() - cached.at < 6 * 3600000
        ? cached
        : await discover(signal);
    try {
      const response = await get(
        queryUrl(query.id),
        signal,
        256 * 1024,
        "quota-request",
      );
      try {
        const result = parseUsageResponse(response.text);
        result.diagnostics.httpStatus = response.status;
        return result;
      } catch (error) {
        error.diagnostics = {
          ...error.diagnostics,
          httpStatus: response.status,
        };
        throw error;
      }
    } catch (error) {
      // Rediscover on a parsing change only. Never amplify 401/403/429 with more Google requests.
      if (error.kind === "parse") cached = null;
      throw error;
    }
  };
}
