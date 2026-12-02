# Extending providers and localization

[简体中文](../ADDING_PROVIDERS.md) | **English**

## Registration interface

Add adapters by changing source code. Runtime installation of third-party script plugins is not provided. Shared scheduling, settings, details, and taskbar code read `ProviderRegistry` rather than embedding a list of built-in providers.

A new module provides `id`, `nameKey`, `defaultEnabled`, `icon`, `windows`, and `query`/`parse` methods. Optional lifecycle methods are `setEnabled`, `invalidate`, `dispose`, and `onFailure`. Use `onFailure` to clear preflight caches after query failure; do not manipulate caches in `parse`. Each period declares `id`, `labelKey`, `shortLabelKey`, `durationMs`, and `resetMode`. `fixed` permits local advancement by a fixed duration; `none` does not assume recovery after expiry.

Example structure; the new provider implements the actual reading operation used by `query`:

```javascript
module.exports = {
  id: 'exampleVendor',
  nameKey: 'provider.exampleVendor',
  defaultEnabled: false,
  icon: { type: 'letter', text: 'E', color: '#94A3B8' },
  windows: [
    { id: 'daily', labelKey: 'period.daily', shortLabelKey: 'period.shortDaily',
      durationMs: 86400000, resetMode: 'fixed' },
  ],
  async query({ signal }) {
    // Use restricted source access and honor cancellation; do not poll independently.
    return readOfficialQuota({ signal });
  },
  parse(raw) {
    // Pure function: validate and convert; do not request data or read credentials.
    return { windows: [{ windowId: 'daily', remainingPercent: raw.remaining,
      resetAt: raw.resetTimestamp }] };
  },
};
```

Add `registry.register(require('./providers/example-vendor'))` where the registry is created, or register it in the built-in adapter factory. Then add resource keys and tests. No changes to `renderer.js`, `usage-scheduler.js`, or `windows-taskbar-host.cs` are required. Configuration retains saved boolean switches for extension providers; the scheduler runs only registered modules.

## Data contract

`parse` returns a `windows` array. Each unique `windowId` must match a registered period. `remainingPercent` is a finite number from 0 to 100. `resetAt` is a millisecond timestamp or a timezone-qualified ISO time. Missing quota/time may be `null`, making the whole period unavailable. Use a window's `parseError` to identify a local parsing error; if no window can be identified, throw `QueryError('parse')`.

Report incompatible critical structures explicitly. Do not guess periods from translated labels, field order, or time remaining until reset. Do not attach real credentials, raw responses, or sensitive diagnostics to public results.

Optional `account` fields are `key`, `hasAuth`, `email`, `label`, and `plan`. The `key` checks identity consistency; it is not an access token. Unverified sources such as browsers use `source` with `key`, `label`, and `accountVerified:false`, without fabricating verified accounts. The current shared period model handles percentages and fixed durations. Monetary amounts, absolute token counts, and irregular resets require extending the contract first.

Use `QueryError` from `usage-policy.js` for source errors. Kinds include `auth`, `permission`, `rate-limit`, `network`, `unavailable`, `account-changed`, `parse`, and `aborted`. Rate limits can provide `retryAfterMs`. The scheduler owns switches, in-flight merging, cooldowns, backoff, and authentication suspension. Adapters own identity checks, restricted source access, and resource release when disabled.

## Dynamic layout and icons

Period and provider counts vary independently. Definitions retain placeholders before queries; disabling a provider hides its entire group. Short labels should fit small frames, preferably 1–3 characters. The native pipe has a protective resource limit of 256 total period slots, not a fixed business layout.

`icon` supports `letter`, `star`, and `image`, with generic Q fallback. For `image`, `dark`/`light` are filenames under `src/assets/agent-icons`. Record the sources and licenses of new images; brand artwork is not automatically covered by the project's MIT license.

## Localization maintenance

Central resources live under `src/i18n/locales`. Each language has quota, `ui`, and `pets` files, loaded by the same `i18n/index.js`. Current languages are `zh-CN`, `en`, and `ko`. A key belongs to one file per language; do not rely on load order to overwrite it. `system` matches these languages and otherwise uses English. Language changes require restart. See [Localization maintenance](LOCALIZATION.md) for details and checks.

New text uses stable semantic keys and placeholders rather than concatenated translated sentences. The main process uses `t`; pages use startup-snapshot resources; C# receives translated text. New languages need all keys and placeholders, registration logic, and Settings options. Date formatting follows the active UI language.

Browser-extension resources live under `browser-extension/gemini-web/_locales` and use Chrome i18n `messages.json`. The current default locale is `en`. The extension runs independently of the desktop app and uses the browser's required resource format.

## Validation requirements

From 0.7.0, shared scheduling logs actual query starts, outcomes and duration. Adapters may provide `diagnostics` in parsed results or in `QueryError` options, filtered by `src/query-diagnostics.js`. Only allowlisted `stage`/`reason`/`format`, HTTP status, counts and field-presence flags are supported. Do not supply raw error text, responses, URLs, accounts or credentials. Without metadata, queries are still logged, with failures distinguished as `adapter-query` or `adapter-parse`.

Supply raw-response fixtures and pure-parser tests for missing/duplicate fields, invalid values, unknown structures, and cancellation. Use simulated accounts to check identity changes and source failure; do not relabel another account's old data as fresh data for a new account. `core.test.js` demonstrates dynamic display for four simulated providers with 1/2/3/4 periods. `native-protocol.test.js` verifies the real UTF-8 pipe and recovery after malformed messages.

Period definitions may also set `pauseWhenFull:boolean`, defaulting to `false`. When true, exact raw 100% or a local fixed-period expiry displays a full period without estimating an absolute reset time. Then `countdownPaused` is `true`, `resetAt` is `null`, and details should explain the awaiting-use state. Do not decide from rounded integer percentages. Timing policy belongs in adapter metadata, not provider-name branches in generic UI code.
