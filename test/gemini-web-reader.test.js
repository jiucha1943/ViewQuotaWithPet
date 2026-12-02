const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const payload = () =>
  ")]}'\n" +
  JSON.stringify([
    {
      data: {
        viewer: {
          rpcs: {
            getUsageInfo: {
              subscriptionTier: "TIER1",
              pools: [
                {
                  poolType: "GXU_FIVE_HOURLY",
                  percentageUsed: 0.23,
                  gxu: { windowRefreshesAt: null },
                },
                {
                  poolType: "GXU_WEEKLY",
                  percentageUsed: 0.46,
                  gxu: { windowRefreshesAt: "2026-12-01T00:00:00Z" },
                },
                {
                  poolType: "OVERAGE_CREDITS",
                  percentageUsed: null,
                  privateField: "private-page-content",
                },
              ],
            },
          },
        },
      },
    },
  ]);

const wrappedPayload = () => {
  const packets = JSON.parse(payload().slice(payload().indexOf("[")));
  const viewer = packets[0].data.viewer;
  viewer.if_can_see_usage_limits = { rpcs: viewer.rpcs };
  // The new page can retain non-quota settings at the old location.
  viewer.rpcs = {
    getUsageInfo: { advancedSettings: { privateField: "private-settings" } },
  };
  return ")]}'\n" + JSON.stringify(packets);
};
test("web parser keeps only quota fields, discriminates pool IDs and rejects missing, duplicate and invalid data", async () => {
  const { parseUsageResponse, findLoadingBundle, findQueryId } = await import(
    "../browser-extension/gemini-web/gemini.mjs"
  );
  const data = parseUsageResponse(payload());
  assert.equal(data.pools.length, 2);
  assert.equal(data.pools[1].percentageUsed, 0.46);
  assert.ok(!JSON.stringify(data).includes("private"));
  assert.equal(
    findLoadingBundle('"@messages/assets/UsagePageLoading-fixture.js"'),
    "UsagePageLoading-fixture.js",
  );
  assert.equal(
    findQueryId("id:`2/fixture`,metadata:{},name:`UsagePageQuery`"),
    "2/fixture",
  );
  for (const text of [
    "no json",
    "[]",
    payload().replace('"percentageUsed":0.23', '"percentageUsed":null'),
    payload().replace("GXU_WEEKLY", "NEW_WEEK"),
    payload().replace("GXU_WEEKLY", "GXU_FIVE_HOURLY"),
  ])
    assert.throws(
      () => parseUsageResponse(text),
      (e) => e.kind === "parse",
    );
});
test("web parser reads gated usage info and prefers it over legacy settings or stale quota data", async () => {
  const { parseUsageResponse } = await import(
    "../browser-extension/gemini-web/gemini.mjs"
  );
  const expected = parseUsageResponse(payload());
  const gated = parseUsageResponse(wrappedPayload());
  assert.deepEqual(gated.pools, expected.pools);
  assert.equal(gated.tier, expected.tier);
  assert.equal(gated.diagnostics.format, "gated");
  assert.equal(expected.diagnostics.format, "legacy");
  assert.ok(
    !JSON.stringify(parseUsageResponse(wrappedPayload())).includes("private"),
  );
  const packets = JSON.parse(
    wrappedPayload().slice(wrappedPayload().indexOf("[")),
  );
  packets[0].data.viewer.rpcs.getUsageInfo = {
    pools: [
      { poolType: "GXU_FIVE_HOURLY", percentageUsed: 0.99 },
      { poolType: "GXU_WEEKLY", percentageUsed: 0.99 },
    ],
  };
  assert.deepEqual(parseUsageResponse(JSON.stringify(packets)), gated);
});

test("gated quota data retains strict pool, percentage and reset validation without scanning unrelated objects", async () => {
  const { parseUsageResponse } = await import(
    "../browser-extension/gemini-web/gemini.mjs"
  );
  for (const text of [
    wrappedPayload().replace('"percentageUsed":0.23', '"percentageUsed":1.01'),
    wrappedPayload().replace('"percentageUsed":0.23', '"percentageUsed":-0.01'),
    wrappedPayload().replace(
      '"percentageUsed":0.23',
      '"percentageUsed":"0.23"',
    ),
    wrappedPayload().replace('"percentageUsed":0.23', '"percentageUsed":null'),
    wrappedPayload().replace("GXU_WEEKLY", "NEW_WEEK"),
    wrappedPayload().replace("GXU_WEEKLY", "GXU_FIVE_HOURLY"),
    wrappedPayload().replace("2026-12-01T00:00:00Z", "not-a-reset-time"),
    wrappedPayload().replace(
      "if_can_see_usage_limits",
      "unknown_usage_container",
    ),
    JSON.stringify([{ errors: [{ message: "Missing includeUsageLimits" }] }]),
  ]) {
    assert.throws(
      () => parseUsageResponse(text),
      (e) => e.kind === "parse",
    );
  }
});

test("usage discovery accepts Surface and Loading references but excludes locale bundles and ambiguous versions", async () => {
  const { findLoadingBundle } = await import(
    "../browser-extension/gemini-web/gemini.mjs"
  );
  for (const html of [
    '"@messages/assets/UsagePageSurface-current.js":"https://www.gstatic.com/bg3/boq-bard-web/islands/assets/en/UsagePageSurface-messages-locale.js"',
    '<script src="https://www.gstatic.com/bg3/boq-bard-web/islands/assets/UsagePageSurface-current.js"></script>',
    '"https:\\/\\/www.gstatic.com\\/bg3\\/boq-bard-web\\/islands\\/assets\\/UsagePageSurface-current.js"',
  ])
    assert.equal(findLoadingBundle(html), "UsagePageSurface-current.js");
  assert.equal(
    findLoadingBundle('"@messages/assets/UsagePageLoading-legacy.js"'),
    "UsagePageLoading-legacy.js",
  );
  assert.equal(
    findLoadingBundle(
      '"UsagePageLoading-legacy.js" "UsagePageSurface-current.js"',
    ),
    "UsagePageSurface-current.js",
  );
  assert.equal(findLoadingBundle('"UsagePageSurface-messages-locale.js"'), "");
  assert.equal(
    findLoadingBundle('"UsagePageSurface-a.js" "UsagePageSurface-b.js"'),
    "",
  );
});

test("reader discovers the query from usage Surface even when app has no usage assets and HTML contains sign-in links", async () => {
  const { createUsageReader } = await import(
    "../browser-extension/gemini-web/gemini.mjs"
  );
  const calls = [];
  const read = createUsageReader({
    fetchImpl: async (url) => {
      calls.push(url);
      if (url.endsWith("/app"))
        throw Error("The chat page must not be queried");
      if (url.endsWith("/usage"))
        return new Response(
          '<a href="https://accounts.google.com/ServiceLogin">Sign in</a>"@messages/assets/UsagePageSurface-current.js":"/en/UsagePageSurface-messages-locale.js"',
        );
      if (url.endsWith("/UsagePageSurface-current.js"))
        return new Response("id:`2/fixture`,metadata:{},name:`UsagePageQuery`");
      assert.equal(
        JSON.parse(new URL(url).searchParams.get("variables"))
          .includeUsageLimits,
        true,
      );
      return new Response(wrappedPayload());
    },
  });
  const report = await read({ signal: new AbortController().signal });
  assert.equal(report.pools.length, 2);
  assert.equal(calls.length, 3);
  assert.equal(calls[0], "https://gemini.google.com/usage");
  assert.equal(
    calls[1],
    "https://www.gstatic.com/bg3/boq-bard-web/islands/assets/UsagePageSurface-current.js",
  );
  assert.ok(!calls.some((url) => url.includes("-messages-")));
});

test("missing assets and hidden redirects do not claim expired login; actual auth and permission errors still stop immediately", async () => {
  const { createUsageReader } = await import(
    "../browser-extension/gemini-web/gemini.mjs"
  );
  for (const [response, kind] of [
    [
      new Response(
        '<a href="https://accounts.google.com/ServiceLogin">Sign in</a><script src="new-usage.js"></script>',
      ),
      "parse",
    ],
    [{ type: "opaqueredirect", status: 0 }, "network"],
    [
      new Response("", {
        status: 302,
        headers: { Location: "https://gemini.google.com/usage?hl=zh-CN" },
      }),
      "network",
    ],
    [new Response("", { status: 401 }), "auth"],
    [new Response("", { status: 403 }), "permission"],
    [
      new Response("", { status: 429, headers: { "Retry-After": "180" } }),
      "rate-limit",
    ],
  ]) {
    let calls = 0;
    const read = createUsageReader({
      fetchImpl: async () => {
        calls++;
        return response;
      },
    });
    await assert.rejects(
      read({ signal: new AbortController().signal }),
      (e) => e.kind === kind,
    );
    assert.equal(calls, 1);
  }
});

test("reader diagnostics distinguish discovery and HTTP-200 schema failures without exporting remote text", async () => {
  const { createUsageReader } = await import(
    "../browser-extension/gemini-web/gemini.mjs"
  );
  for (const [mode, stage, reason] of [
    ["page", "usage-page", "missing-bundle"],
    ["bundle", "query-bundle", "missing-query-id"],
    ["json", "response-json", "invalid-json"],
    ["schema", "usage-info", "missing-usage-info"],
  ]) {
    const read = createUsageReader({
      fetchImpl: async (url) => {
        if (url.endsWith("/usage"))
          return new Response(
            mode === "page" ? "SECRET" : '"UsagePageSurface-fixture.js"',
          );
        if (url.endsWith(".js"))
          return new Response(
            mode === "bundle"
              ? "SECRET"
              : "id:`2/fixture`,metadata:{},name:`UsagePageQuery`",
          );
        return new Response(
          mode === "json"
            ? "SECRET"
            : JSON.stringify([
                { errors: [{ message: "SECRET" }], data: { viewer: {} } },
              ]),
        );
      },
    });
    await assert.rejects(
      read({ signal: new AbortController().signal }),
      (error) => {
        assert.equal(error.diagnostics.stage, stage);
        assert.equal(error.diagnostics.reason, reason);
        assert.equal(error.diagnostics.httpStatus, 200);
        assert.ok(!JSON.stringify(error.diagnostics).includes("SECRET"));
        return error.kind === "parse";
      },
    );
  }
});

test("reader uses browser credentials only at fixed Google hosts, caches discovery, and never retries auth or rate limits", async () => {
  const { createUsageReader } = await import(
    "../browser-extension/gemini-web/gemini.mjs"
  );
  let calls = [],
    mode = 200;
  const reader = createUsageReader({
    fetchImpl: async (url, options) => {
      calls.push(url);
      assert.equal(options.credentials, "include");
      assert.equal(options.redirect, "manual");
      assert.ok(options.signal);
      if (url.endsWith("/usage"))
        return new Response('"@messages/assets/UsagePageLoading-fixture.js"');
      if (url.includes("UsagePageLoading-fixture.js"))
        return new Response("id:`2/fixture`,metadata:{},name:`UsagePageQuery`");
      assert.equal(new URL(url).hostname, "gemini.google.com");
      return new Response(mode === 200 ? payload() : "{}", {
        status: mode,
        headers: { "Retry-After": "180" },
      });
    },
  });
  const options = { signal: new AbortController().signal };
  await reader(options);
  assert.equal(calls.length, 3);
  await reader(options);
  assert.equal(calls.length, 4);
  for (const [status, kind] of [
    [401, "auth"],
    [403, "permission"],
    [429, "rate-limit"],
  ]) {
    mode = status;
    const before = calls.length;
    await assert.rejects(
      reader(options),
      (e) => e.kind === kind && (status !== 429 || e.retryAfterMs === 180000),
    );
    assert.equal(calls.length, before + 1);
  }
});
test("packaged extension has restricted host permissions, no Google credential APIs or autonomous remote query alarms", () => {
  const root = path.resolve(__dirname, "../browser-extension/gemini-web");
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, "manifest.json")),
  );
  assert.deepEqual(manifest.permissions, ["alarms", "storage"]);
  assert.equal(manifest.background.type, "module");
  assert.equal(manifest.host_permissions.length, 3);
  assert.ok(!manifest.host_permissions.includes("<all_urls>"));
  const worker = fs.readFileSync(path.join(root, "background.js"), "utf8");
  assert.doesNotMatch(
    worker,
    /chrome\.cookies|RotateCookies|accounts\.google\.com/,
  );
  const zh = JSON.parse(
    fs.readFileSync(path.join(root, "_locales/zh_CN/messages.json")),
  );
  assert.ok(zh.name.message.includes("ViewQuotaWithPet"));
  assert.equal(manifest.default_locale, "en");
  const pkg = require("../package.json");
  assert.ok(
    pkg.build.extraResources.some(
      (r) =>
        r.from === "browser-extension/gemini-web" &&
        r.to === "gemini-web-extension",
    ),
  );
});
