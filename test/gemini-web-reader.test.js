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
      if (url.endsWith("/app"))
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
  assert.equal(manifest.default_locale, "zh_CN");
  const pkg = require("../package.json");
  assert.ok(
    pkg.build.extraResources.some(
      (r) =>
        r.from === "browser-extension/gemini-web" &&
        r.to === "gemini-web-extension",
    ),
  );
});
