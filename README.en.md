# ViewQuotaWithPet

[简体中文](README.md) | **English**

Track remaining AI service quotas through a taskbar widget and a desktop pet, with animations that respond to quota changes.

**Latest release: v0.7.2 · Windows x64 · Simplified Chinese / English / 한국어**

## Features

- Monitor five-hour and weekly quotas for Codex, AGY, and Gemini Web.
- Choose automatic, full, or compact taskbar layouts, or manually switch to a draggable, always-on-top floating widget.
- View remaining percentages, local countdowns, reset times, the latest successful query, and the next automatic query.
- Configure sources, startup queries, automatic intervals, and random offsets, with shared cooldowns, rate-limit backoff, and suspension after authentication failures.
- Query logs: keep actual query events and diagnostic summaries locally, with daily rotation, automatic cleanup, and controls in General settings. Available from 0.7.0.
- Use the built-in Moonstar pet, mouse interactions, quota-event animations, and imports of generic nine-row ZIPs or custom v3 animation packages.
- Use Simplified Chinese, English, Korean, or the system language. Language changes take effect after fully exiting and restarting the app.

Manage logs in **Settings → General → Query logs**. In **Settings → Usage**, **Apply query settings** sits to the right of the random-offset input and saves both the automatic interval and random offset. See the [usage guide](docs/en/USAGE.md) for the full rules.

Full taskbar layout:

<img src="docs/images/taskbar-full.png" alt="Full taskbar layout showing five-hour and weekly quotas, countdowns, and progress bars for Codex, AGY, and Gemini" width="612">

Compact layout for smaller spaces:

<img src="docs/images/taskbar-compact.png" alt="Compact taskbar layout grouping five-hour and weekly remaining percentages by source" width="306">

![Quota details preview](docs/images/quota-popup.png)

![Built-in pet and animation settings preview](docs/images/pet-settings.png)

Previews use simulated quotas and test identities, not real accounts or live quotas. Some screenshots show the Chinese interface. Character names retain the package author's original wording.

## Download and run

Download `ViewQuotaWithPet-0.7.2.exe` from this repository's [Releases](https://github.com/jiucha1943/ViewQuotaWithPet/releases) and double-click it. Node.js is not required. The app stays in the system tray; closing Settings does not exit it. Use **Quit** in the tray menu to stop the app.

Version 0.7.2 fixes pet-window recovery after closing and portable launch at sign-in. Keep the new EXE in a fixed location, then enable launch at sign-in once in **Settings → General** to replace the old temporary-path entry. See the [v0.7.2 release notes](docs/en/releases/v0.7.2.md).

Taskbar or floating widget: **left-click to query; right-click for details**. Only Codex is enabled by default. Enable AGY or Gemini Web in **Settings → Usage**. The automatic interval defaults to 0, disabling scheduled queries; the startup-query switch is independent. Opening details and updating local countdowns do not send additional quota requests.

| Quota source | Prerequisites and access method |
| --- | --- |
| Codex | Install and sign in to a Codex CLI version supporting the official quota-reading methods. The app reads through the official app-server. |
| AGY | Install and sign in to AGY CLI. The app uses the official `agy -p /usage` command. It also reads local AGY credentials to calculate an identity fingerprint and obtain the email for account-consistency checks before and after queries; it does not use that token to make its own backend requests. |
| Gemini Web | Experimental. Sign in to Gemini, keep Chrome or Edge running, and load the paired browser extension. This relies on an undocumented web interface and may break when the website changes. |

The app connects to existing sign-ins. It provides no login, logout, account rotation, or proxy chat. Quotas are for reference; the service's actual state takes precedence. The 30-second minimum cooldown is an app policy, not a provider guarantee about permitted query frequency.

Open the Gemini extension directory from Connections, or download `ViewQuotaWithPet-Gemini-Bridge-0.1.5.zip` from the release. Extract it to a stable directory and install it using **Load unpacked**. See the [usage guide](docs/en/USAGE.md) for pairing, configuration paths, and troubleshooting. The browser independently selects the extension's language.

The portable executable is unsigned, so Windows may show an unknown-publisher prompt. It uses the current Windows user's configuration directory rather than storing all data beside the EXE; see the usage guide for paths.

## Run from source

Requires Windows x64, Node.js 22 or newer, npm, Windows PowerShell, and the system .NET Framework. Development and first-release validation used Node.js 24.

```powershell
npm ci
npm start
```

With dependencies installed, you can also double-click `Start.cmd`. Common development commands:

```powershell
npm test
npm run test:native
npm run smoke
npm run dist
```

Smoke checks use isolated configuration and simulated quotas, without real account sign-ins. Set `VIEWQUOTA_IMPORT_FIXTURE` to supply the optional external pet ZIP. Without it, the corresponding external-artwork import/restart scenarios are explicitly skipped; other package tests still run. Build output goes to `artifacts/`.

## Pet packages and animations

The app directly imports **generic nine-row animation ZIPs**. The nine base animations, in order, are Idle, Run Right, Run Left, Waving, Jumping, Failed, Waiting, Running, and Review. Directional running and Running are separate clips; the latter is the base format's processing/work animation.

Download a compatible character ZIP from animation sites such as [Petdex](https://petdex.dev/zh), then select it in **Settings → Pets & animations → Import pet ZIP**, preview it, and click **Use this pet**. A compliant generic package needs no conversion or additional `viewquota.json`.

- The ZIP contains exactly one `pet.json` with the character ID, display name, and `spritesheetPath`, plus the transparent PNG or WebP referenced by that path.
- The atlas is **1536 × 1872 pixels, 8 columns × 9 rows, with 192 × 208 pixel cells**, in the order above. Each row starts with 1–8 consecutive valid frames; all trailing cells are fully transparent.
- Compatibility depends on the actual file structure and atlas specification. Other downloads from the same site may not import directly. GIF-only files, an atlas without `pet.json`, or other row/column/direction layouts must first be organized into a supported ZIP.

For generic packages, quota depletion, long breaks, queries, and other custom animations use existing base clips through fallback chains. Custom v3 packages can supply dedicated clips and multiple extension atlases. Downloaded artwork retains its author's license; importing it does not relicense it under this project's MIT license.

Animation documentation:

- [Animation behavior and triggers](docs/en/ANIMATION_PLAN.md): triggers, loops, interruptions, and fallback.
- [Creating and organizing pet packages](docs/en/CREATING_PET_PACKAGES.md): directories, atlas creation, and custom package examples.
- [Pet package specification](docs/en/PET_PACKAGES.md): nine-row rules, v3 manifests, frame durations, and import validation.

## Extending quota sources and localization

Quota sources use adapters and a shared quota model. Add and register a source module to support another provider. Adapters handle querying and parsing separately and declare their quota periods. Settings, details, and the taskbar are generated from the registry; source and period counts are not fixed. New sources can reuse scheduling, cooldowns, and rate-limit handling. See [Adding quota providers](docs/en/ADDING_PROVIDERS.md) for the interfaces. Extensions require source changes and a build; runtime plugin installation is not provided.

UI text is maintained in `src/i18n/locales/`; the browser extension has its own `browser-extension/gemini-web/_locales/`. Simplified Chinese, English, and Korean are supported. To add a language, translate existing keys with their placeholders and register the language option. See [Localization maintenance](docs/en/LOCALIZATION.md) for resource structure, fallback rules, and consistency checks.

## Documentation

- [Usage guide](docs/en/USAGE.md): prerequisites, browser pairing, configuration, and limitations.
- [Query failures and adaptive scheduling](docs/en/QUERY_FAIL_BEHAVIOR.md): backoff, authentication suspension, disconnection recovery, and baselines after restart.
- [Animation behavior](docs/en/ANIMATION_PLAN.md): quota events, interaction, and playback rules.
- [Creating pet packages](docs/en/CREATING_PET_PACKAGES.md) and [package specification](docs/en/PET_PACKAGES.md).
- [Adding quota providers](docs/en/ADDING_PROVIDERS.md) and [localization maintenance](docs/en/LOCALIZATION.md).
- [Changelog](CHANGELOG.en.md), [validation records (Chinese)](docs/VALIDATION.md), and [release process](docs/en/RELEASING.md).
- [Project scope](docs/en/PROJECT.md), [phase-one plan (Chinese)](docs/PHASE_ONE.md), and [migration record (Chinese)](docs/MIGRATION.md).

These documents do not depend on the local reference directory. The package-generation skill is not included in this first release.

## Development approach

The author directs requirements, feature design, interaction design, and version decisions. AI coding tools performed most coding, refactoring, and automated-test work, with iteration through ongoing use and testing. The author maintains the project, handles issues, and makes release decisions. See the validation records for completed checks and known limitations.

## Origin and license

This project grew from a locally modified version of [nokryong/CodePet](https://github.com/nokryong/CodePet), reorganizing quota monitoring, settings, and quota-driven pet animations. Thank you to the CodePet author and contributors for the foundation.

ViewQuotaWithPet is maintained independently. It is not an official version of CodePet or any AI service provider and does not imply official endorsement.

Project code and the author's built-in Moonstar images and animations use the [MIT License](LICENSE), retaining existing copyright and license notices. OpenAI brand artwork, runtime components, and separately imported artwork follow their own terms. See [Third-party notices](THIRD_PARTY_NOTICES.en.md).
