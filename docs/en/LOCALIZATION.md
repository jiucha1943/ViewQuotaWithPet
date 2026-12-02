# Localization maintenance

[简体中文](../LOCALIZATION.md) | **English**

The app provides Simplified Chinese (`zh-CN`), English (`en`), and Korean (`ko`). Choose a language in General settings, save, fully quit, and restart. The running session does not switch, avoiding a mixture of cached query errors, connection states, and native text. Changing the preference alone does not query quotas.

System-language selection reads Electron's system locale at startup: `zh` variants use Simplified Chinese, `en` English, and `ko` Korean; others use English. Explicit selection takes precedence over the system. Dates and query-cooldown times use the active startup language.

## Resource locations and ownership

- `src/i18n/locales/{locale}.json`: source querying, quota parsing, authentication, bridge errors, and other lower-level messages.
- `src/i18n/locales/ui.{locale}.json`: app name, settings, quota details, Connections, and taskbar text.
- `src/i18n/locales/pets.{locale}.json`: pet management, animation display names, package errors, and file-dialog text.
- `browser-extension/gemini-web/_locales/{locale}/messages.json`: extension titles, help, actions, and connection states. Directory names are `zh_CN`, `en`, and `ko`, using Chrome's extension localization mechanism.

Each key belongs to only one resource file per language; do not depend on merge order to overwrite duplicates. Corresponding files across all three languages must have the same keys and placeholders. The extension has a separate key namespace. Use placeholders such as `{0}` and `{1}`, passing dynamic values through `t(key, values)` rather than constructing translated sentences in business code.

## How interfaces obtain text

The main process uses `t()` from `src/i18n/index.js`. Settings and quota pages use language resources in state snapshots. Static HTML nodes declare `data-i18n`; window titles and document language also come from the resource snapshot.

The native taskbar host receives app name, window title, and status text through the local protocol's `strings`. Initial defaults contain only empty strings or language-neutral placeholders; there is no second English translation table. The pet document title uses the name supplied by the main process, and its accessible name uses the current package's character name.

Shared modules such as image playback can throw stable error keys, for example `pet.imageDecodeFailed`. UI error handling translates them before display. Main-process package operations translate at the IPC boundary. Keep internal debug errors and system-returned information distinct from user-facing messages.

Extension HTML uses `data-message`, scripts use `chrome.i18n.getMessage()`, and the manifest uses `__MSG_key__` references. These resources do not use the desktop app's `t()`. The browser selects Chinese, English, or Korean, defaulting to English, independently of desktop language preferences.

## Stable identifiers and display conventions

Provider IDs, animation names, clip IDs, package filenames, and protocol fields are stable program identifiers; use separate resource keys for their display names. Preserve package-author character names, user-named browser sources, emails, and provider-returned plan names.

Taskbar `error`, `—`, `5h/Wk`, and `d/h/m` retain their product display conventions. Icon letters, brand identities, application IDs, and configuration directory names do not change with translation.

## Documentation languages

The Chinese entry point remains root `README.md`, with English in `README.en.md`. Root changelog and third-party notices have matching `.en.md` files. English guides live under `docs/en/`, with two-way language links to the Chinese files. English documents prefer their English counterparts. Phase-one planning, migration, and full validation records without English versions must be labeled as Chinese material. Documents must not depend on ignored `reference` directories.

Update both versions when changing bilingual documents. Check version numbers, dates, commands, protocol fields, JSON examples, test pass/skip counts, licenses, and sources. Do not translate program identifiers or package formats. Preserve the time context of historical records rather than turning them into current-state claims. Images may be shared from `docs/images/`; English documents identify screenshots showing the Chinese interface.

## Validation

`npm test` checks duplicate keys within/across files per language, consistent keys and placeholders across all three languages, system-language matching and saved preferences, direct JS references, dynamic provider/period/animation/layout display keys, and HTML resource references. It also executes the extension popup script separately with all three catalogs to check titles, controls, and each connection state's text.

`npm run test:native` compiles the real C# host and checks that window titles, accessibility text, loading, and unavailable states use supplied Chinese/English/Korean resources, covering layout, scaling, and interaction.

`npm run smoke` runs real Electron interfaces with isolated configuration and simulated quotas. It performs the Chinese regression first, then launches real processes to check all four settings pages, quota details, errors, saved language preference, and next-startup application for English and Korean. Automated checks cannot recognize every new natural-language string; new interfaces still need manual review.
