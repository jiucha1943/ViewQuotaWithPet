# Usage guide

[简体中文](../USAGE.md) | **English**

## Starting and exiting

Windows is currently supported, with a tray menu, taskbar quotas, details, settings, and a desktop pet.

Local development requires Node.js 22 or newer, Windows PowerShell, and the system .NET Framework. After obtaining the repository, run `npm ci`, then `npm start`; alternatively, double-click `Start.cmd` at the root. You do not need to reinstall existing dependencies. `npm start -- --settings` opens Settings directly; `npm start -- --usage` opens quota details.

Use `npm run pack` to build a runnable directory or `npm run dist` for the portable app. Output goes to `artifacts/`. Run one version at a time: a second launch brings up the existing instance. Right-click the tray to open quotas or settings, toggle the taskbar display, or quit. Closing Settings does not exit the resident app.

## Settings and queries

See [Query failures and adaptive scheduling](QUERY_FAIL_BEHAVIOR.md) for failure categories, disconnection recovery, adaptive decisions, and restart behavior.

Launch at sign-in is available only in packaged Windows apps. Since 0.7.2, portable builds register the outer EXE rather than a temporary extraction path. The checkbox checks the Windows startup entry and its enabled state for the current executable. After upgrading, a stale entry appears off; enable it once in General to replace the old registration. Keep the portable EXE in a fixed directory. After moving, renaming, or upgrading to a different filename, launch the new executable and enable the switch again. The app does not force startup on at every launch, so Task Manager disabling is respected. Source and isolated smoke runs cannot register startup. Reopening settings or restarting the app refreshes the system state. If you previously added a shortcut in `shell:startup`, remove it yourself when switching to the app option to avoid duplicate launches.

General provides the UI language, launch-at-login option, quota-widget visibility, and display mode. Choose Simplified Chinese, English, Korean, or the system language; save, quit from the tray, and restart to apply it. System-language selection maps `zh` variants to Simplified Chinese, `en` to English, and `ko` to Korean; other languages fall back to English. The running session keeps its original language, and saving a language preference does not query quotas. Usage provides provider switches, the startup-query switch, and the automatic interval. All query entry points share switches, in-flight requests, a 30-second cooldown, rate-limit backoff, and authentication suspension. Network-error backoff or a server-required wait may exceed 30 seconds.

Only Codex is enabled by default; AGY and Gemini Web are off. Startup queries are on, and automatic querying defaults to Off. Usage offers Off, Fixed interval, and Adaptive interval, independently of startup queries. Fixed mode specifies a base interval; adaptive mode specifies positive whole-minute minimum and maximum base intervals, initially 1–120 minutes, with the maximum at least the minimum. Current base interval shows the value maintained by the app. Apply query settings, to the right of the offset input, saves mode, intervals, bounds, and offset together. Saving reschedules without immediately querying.

Adaptive mode maintains one global base interval. Any valid raw remaining-quota decrease halves it, rounded up. Only an automatic query in which every enabled, unsuspended source returns complete valid data unchanged from its own previous successful observation increases it by 1.5, rounded up. Base intervals stay within configured bounds. The first response only establishes a baseline. Refills update the baseline without shortening the interval. Manual queries can shorten on consumption but never lengthen on identical results. Failures, missing data, parse errors, and sources skipped by cooldown are not unchanged observations. Authentication suspension and rate-limit backoff remain in force. Account, window-set, enabled-source, automatic-mode, base-interval/bound, or offset changes reset the baseline; reconnecting does not compare against an old account. Re-entering adaptive mode starts at the minimum; changing bounds within adaptive mode clamps the current value. The current base interval is persisted and restored within valid bounds after restart; quota baselines stay in memory and are rebuilt after restart.

Offsets are now integer percentages from 0 to 99, defaulting to ±20% for new configurations; 0 disables them. Each scheduling operation independently samples a uniformly distributed whole-second offset within the proportional range. The actual wait is base interval plus offset. Adaptive bounds constrain only the base and may be exceeded by offsets: with 1–120-minute bounds and ±20%, endpoint waits may be 48–72 seconds or 96–144 minutes. The 30-second cooldown and server-required waits still apply; failure backoff may delay queries further. Randomized waits do not feed back into adaptation or change when the UI refreshes. Next query shows the planned time including offset and necessary backoff. Missed requests are not replayed after sleep.

Legacy positive intervals migrate to Fixed; zero migrates to Off, without enabling Adaptive. Convert the old minute offset to a percentage of the fixed interval, round to the nearest integer, and cap at 99%: 30 minutes with ±5 minutes becomes ±17%. An omitted old offset uses the previous ±5-minute default. When the old interval is zero, use ±20% because a ratio cannot be calculated. Saved settings use the new percentage field, so migration does not compound.

Sign in through the relevant official client first, then connect on the Connections page. There are no account-switching, login, logout, or account-deletion operations. Authentication or permission failures suspend queries, and suspension survives restarts. Fix the official sign-in and reconnect to resume; the cooldown still applies.

Codex requires a Codex CLI supporting the official quota-reading methods. The CLI manages authentication and normal renewal; this project only reads account and quota information. AGY requires an installed, signed-in AGY CLI. Its `models` preflight is reused within the app run for the same account and CLI version; each query runs `/usage` and checks account identity before and after. AGY defaults to off; while disabled, neither its query process nor identity reader is started.

## Query logs (from 0.7.0)

The **Query logs** section in **Settings → General** provides **Record quota queries**, **Open log folder**, and **Clear existing logs**. Logging defaults to on. Changes apply immediately without querying quotas. Clearing requires confirmation, removes only managed logs, and leaves querying and the logging switch unchanged. Disabling stops new records; startup still maintains the retention of existing files.

The default directory is `%APPDATA%\ViewQuotaWithPet\logs\query`, or `logs/query` under `VIEWQUOTA_HOME`. Filenames use `query-YYYY-MM-DD-001.jsonl` with the local calendar date. Each UTF-8 line is one JSON record; `time` uses ISO 8601 UTC. Records include a random session ID, internal query ID, provider ID, manual/automatic/startup/reconnect trigger, start/end event, result, and duration. They exclude accounts, quota values, cookies, tokens, pairing secrets, complete URLs/responses, and raw error text.

Successful records can identify the known parser path used. Failure records supply allowlisted stages, reasons, HTTP status, and structure summaries such as field-presence flags. Full Gemini stages require extension 0.1.5; older extensions still query but provide only coarser desktop-side diagnostics. The extension does not write log files. Diagnostics travel with existing local results, without extra queries or browser permissions.

Retain the latest 7 local calendar days including today, with at most 1 MiB per file and 10 files, roughly 10 MiB total. Rotate on a new day or size limit, and delete the oldest expired/excess files at startup and rotation. Other files and copies manually exported elsewhere are untouched. An incomplete last line left by interruption is repaired before appending, preserving complete records.

Actual queries record starts and ends; merged in-flight requests share records. Entry points blocked by cooldown, suspension, or disabled sources are not actual queries. Local countdowns and animation do not log. An independent serialized queue holds at most 256 pending operations. Disk errors appear on General without stopping queries; a full queue skips new records and displays a cumulative count. Logs remain local and are not automatically uploaded.

## Pairing Gemini Web

**Open extension folder** now copies the bundled bridge to `%APPDATA%\ViewQuotaWithPet\browser-extension\gemini-web` (under `VIEWQUOTA_HOME` if set) and opens this persistent directory. Do not load it from portable `Temp\…\resources`. Changing an unpacked extension directory changes its identity: remove the old entry, load the persistent copy, and pair once again. Normal restarts retain pairing. Reload the extension after updating the same directory. Developer mode must remain enabled in Chrome/Edge; the app cannot enable it or restore a browser-disabled extension. The bridge identifies a browser source, not a verified Google account. The separately displayed current plan is returned by the usage endpoint and is not an identity/plan verification failure.


1. Enable Gemini Web on the Usage page.
2. Open the extension directory from Connections. Enable developer mode in Chrome or Edge's extension manager, then load that directory as an unpacked extension.
3. Sign in to Gemini normally in that browser profile. Prefer a profile with only one signed-in Google account.
4. Generate a pairing code on the app's Connections page. Enter a browser-source name and the code in the extension popup. The code expires after two minutes and can be used once.
5. Query manually when the browser connection is ready. Normal app/browser restarts restore the local connection without pairing again. Background recovery may take about 30 seconds; a missed startup query is not replayed.

The new project's bridge listens only on `127.0.0.1:47616`, separately from the old project's port and pairing identity. Load this project's extension; pairing from the old extension cannot be reused. The browser must be running, but the quota page need not stay open. The app does not automatically launch the browser.

App 0.6.0 includes extension 0.1.3, with Simplified Chinese, English, and Korean. The browser selects its language independently of the desktop app; unsupported languages fall back to English. Reload an existing extension to apply updated resources. Normal pairing is retained; a text-only update does not require pairing again.

Extension 0.1.4 introduced support for the new `if_can_see_usage_limits` wrapper and explicitly sends `includeUsageLimits: true`. The current app 0.7.0 uses extension 0.1.5, which adds log diagnostics. The extension's quota reader still works with published app 0.6.0. Restarting only the desktop app does not update the loaded extension: reload the updated directory at `chrome://extensions` or `edge://extensions`, verify version 0.1.5, then query manually once. Updating/reloading the same directory normally retains pairing. Loading a different directory may create a new extension identity requiring pairing again. A source fix does not automatically update the published 0.6.0 EXE or 0.1.3 ZIP.

This experimental feature uses an undocumented web interface and may break when the website changes. Pairing identifies a browser source, not a verified Google email. A multi-account web session may use its default account. The app does not receive Google cookies or access tokens. The extension does not independently poll Google; it only executes valid query instructions signed by the paired app.

## Reading quotas

Left-click the taskbar to query manually; right-click to open cached details. Opening details does not use the network. Codex shows base quotas, AGY shows only Gemini Models, and Gemini Web is separate. Each group has an icon and `5h/Wk`. Future adapters can declare other numbers and types of fixed periods.

Only source cards scroll in quota details; the top controls and bottom timestamps stay fixed. Each card retains its source's latest query time. The footer shows the next automatic query and the most recent successful query from any source during the current app run. Without a successful query it shows no record. Failed queries, cooldown blocks, disabling a source, and local countdown updates do not advance this successful-query timestamp.

- Percentage and countdown: currently available display data.
- Spinning ring: an actual query is in progress.
- `—`: missing quota/reset data, a failed query, or current unavailability.
- Red `error`: local parsing found an incompatible format or invalid data.

In full layout, all three nonnumeric states use gray tracks. Compact layout retains each period's percentage/state; countdowns remain available in tooltips and details.

General settings and the tray provide four modes:

- **Automatic:** use compact when the full layout is wider than half the distance from the search control's right edge to the tray's left boundary; otherwise use full. Exactly half still uses full. An icon-only search uses that button's right edge. Hidden or unrecognized search falls back to the Start button's right edge, then to the taskbar's left edge if Start is also unavailable. App-icon occupancy is not measured, and automatic selection never enters floating mode. Display scaling and enabled periods affect the calculation.
- **Full:** always show the original icons, quota frames, percentages, countdowns, and time bars.
- **Compact:** arrange periods and percentages in two rows beside each source icon. More than two periods add columns; the period count is not fixed. The current three sources/six periods use about 282 logical pixels, compared with about 588 for full layout.
- **Floating:** manually move the widget out of the taskbar into a separate always-on-top full-layout window, without taking focus or adding a taskbar button. Left-click queries, right-click opens details, and left-drag moves it without querying. The saved position is restored at startup and constrained to visible screens after display changes. Background and border follow the system light/dark theme.

The widget-visibility switch applies to all four modes independently of the desktop pet. The selected mode is saved. Restoring a manually selected floating mode at startup is not an automatic layout decision. Switching modes, dragging, and opening details do not query quotas. The half-width rule is a layout estimate and does not reserve space with Windows, so it cannot guarantee no overlap for every combination of taskbar icons. Select compact or floating manually if needed.

Since 0.7.3, automatic selection excludes the search area. Bounds are read in the background about once a second, while positioning and layout are checked about every half second. Changing the search display normally updates within 1–2 seconds, without a quota refresh or app restart. Manual modes and placement next to the tray are unchanged.

Since 0.7.4, both search and Start buttons are read through UI Automation. Temporary unreadable, offscreen, or invalid readings while opening Start or Quick Settings no longer erase trusted bounds. The last valid result is retained while taskbar position, size, DPI, search display settings, and alignment remain unchanged. Fresh readings replace it; context changes or taskbar recreation invalidate it. Explicitly hiding search is detected from read-only Windows search display settings, stops use of old search bounds immediately, and falls back to Start. Stabilization does not prevent intentional layout changes. Windows settings are not modified and no quota queries are triggered.

Each source on Usage has a **Start countdown automatically after refresh** switch below its query toggle, without explanatory text. Changes immediately affect details and the taskbar without querying. Defaults are off for Codex and on for AGY and Gemini Web, including older configurations without this field. When on, the clock uses the returned reset time even at full quota and advances after local rollover. When off, exact raw 100% or local rollover pauses at a full period, with a full time bar and no estimated absolute deadline; a query confirming raw remaining quota below 100% resumes the server-based countdown. A raw 99.999% still counts despite displaying 100%. If the source itself returns integer 100%, smaller consumption cannot be inferred. The paused full state permits a missing deadline; automatic counting without a deadline shows “—” rather than inventing one. This is a local display policy, not an official guarantee for every provider plan.

Countdowns update locally without requests. When a valid period reaches zero, the display restores 100% and advances time from the previous reset anchor. This only changes the display; it does not prove that the provider has granted new quota. Query for accuracy. Successful results replace local estimates; failure or authentication suspension does not automatically restore normal readings. Query timestamps always represent actual queries.

## Pets and animations

The built-in “星月猫 · Moonstar” is shown by default, stays on top without its own taskbar button, and does not wander autonomously. Single-click plays `Clicked`; double-click plays only `DoubleClicked`. Missing dedicated clips fall back to waving and jumping. Dragging plays directional clips according to horizontal movement; they stop when movement stops. Release does not generate a click. Holding for at least 500 ms is not a click. The app reads Windows' double-click timing and drag threshold, falling back to 500 ms and 4 logical pixels.

In **Settings → Pets & animations**, import a ZIP and preview it, then activate the pet to change the desktop character. Duplicate IDs are rejected. Built-in Moonstar cannot be deleted. Deleting the active imported pet switches back to Moonstar and deletes only the app's copy. Original ZIPs and images are unchanged. WebP is decoded locally and stored as PNG. See the [package specification](PET_PACKAGES.md).

A ZIP downloaded from an animation site can import as a generic package when it contains exactly one `pet.json` and its referenced transparent PNG/WebP, using a 1536×1872 atlas with eight columns, nine rows, and 192×208 cells. No `viewquota.json` is needed. Valid frames must run consecutively from the left of each row; see the specification for counts and action order. Other layouts need conversion. Downloaded artwork follows its author's license. Built-in Moonstar images and animations are authorized under MIT by this project's author; see [third-party notices](../../THIRD_PARTY_NOTICES.en.md).

The built-in artwork introduced in 0.5.2 comes from the user-specified `moonstar-viewquota-v1-useredit.zip`, which actually contains v3 resources. Images and custom timing are preserved: `use-up` is 1730 ms, `long-break` 2000 ms, and `query` 1180 ms. App rules still decide loops and triggers. Old configurations selecting `qingya` migrate to stable ID `builtin` while preserving position, size, and other settings. Imported-pet selections remain selected; choose Moonstar explicitly in Settings if desired.

Since 0.5.0, generic nine-row ZIPs keep their format. Custom resources use `viewquota.json` v3 with `atlases` and `clips`, mapping registered extension clips to atlas/row indices. All extension atlases are 1536×1872. The default duration is 155 ms per frame; optional arrays are truncated or padded. Custom v1/v2 are explicitly rejected without conversion. Preview shows the actual resolution path. Fallback uses the resolved clip's complete visuals and timing; animation definitions still govern loops and interruptions. See [Creating and organizing pet packages](CREATING_PET_PACKAGES.md) for steps and copyable manifests.

Default pet size is 192×208 logical pixels, adjustable from 50% to 200%. Drop positions are saved and constrained to usable screens during restoration or display changes. The tray's pet-visibility switch is independent of taskbar visibility. Hiding stops pet rendering and random interactions while quota scheduling continues. Showing it again displays only the current default state, without replaying temporary animations missed while hidden.

The local 0.7.1 fix treats a normal pet-window close as hiding and updates the tray visibility switch. Show the desktop pet again to restore it. If a system or external action unexpectedly destroys the window, showing it creates a new window with the saved character, size and position. Skip-taskbar is reapplied after resizing and showing. Quitting the app still destroys the window normally; hide-on-close does not prevent exit.

Since 0.5.1, showing or restoring the pet after size/screen constraints reapplies always-on-top. While visible, native topmost state and window order are reapplied every two seconds. Recovery does not activate focus, change geometry or animation, or query quotas. The timer does not reshow a hidden or exiting pet. Windows still controls ordering among multiple topmost windows; recovery prevents one ordering change from leaving the pet persistently behind.

Since 0.4.1, startup requests `Greeting`, single-click `Clicked`, and double-click `DoubleClicked`. They request `greeting`, `clicked`, and `double-clicked`, falling back to `waving`, `waving`, and `jumping`. Different animations restart independently after interruption even when using the same artwork.

Actual queries request `Query`, looping `review` if `query` is absent. Success and failure are mutually exclusive result branches: failure requests only `Failed`; success considers `EndBreak` before `UseUp` for raw remaining quota below 10%. At most one result animation plays per batch. Entry points blocked by cooldown or disabled sources do not trigger failure animations. User actions take precedence; interrupted event animations are not replayed. Clicking during `Query` returns to the default after the click animation, even if the query is still running.

The no-consumption threshold defaults to 180 minutes and observes all enabled quotas together. Only a decrease in a queried raw percentage counts as consumption. A complete query establishes the first baseline; a later complete query confirming the threshold enters `LongBreak`, without an extra request. Increases and local resets do not count as resumed usage. Failure interrupts a pending continuous observation but does not itself end an established break. Restarting, reconnecting, or changing the monitored set rebuilds observation. Save after changing the threshold or random-interaction settings.

Random interactions default to on, with a 10–30 minute wait. At expiry, `Random1` or `Random2` is chosen with equal probability and accepted only while idle; a busy pet skips the attempt and reschedules. Resolution follows `random1 → clicked → waving` and `random2 → double-clicked → jumping`. A click/double-click interrupting a random action starts its interaction from the first frame and reschedules the random wait. Configure positive integer minutes; actual random waits use whole seconds. Wakeup resamples rather than replaying missed actions.

## Configuration and validation

### Historical Gemini bridge update: app 0.4.2 / extension 0.1.1

This records the update procedure introduced with extension 0.1.1. The current 0.6.0 release includes **extension 0.1.3**; load that version for current use.

These changes were in the browser extension, so restarting only the app did not update loaded extension code. The development directory is `browser-extension/gemini-web`; portable builds expose their bundled directory through **Settings → Connections → Open extension folder**. On `chrome://extensions` or `edge://extensions`, check that the extension uses the new directory, reload it, and verify its version (0.1.1 for that historical update). If it points to an old `artifacts` directory, load the newer directory; pair again if this creates a new extension identity. Reloading the same directory retains pairing.

Then use the Gemini card's connect/reconnect action. This clears authentication suspension saved by the old version; ordinary refresh or restart does not. Existing cooldowns still apply. The updated reader discovers quota entry points from `/usage`, supports `UsagePageSurface` and the older `UsagePageLoading`, and excludes translation `messages` scripts. Missing quota scripts produce parse failures; a Google sign-in link alone does not prove logout. HTTP 401/403 still suspend for authentication/permission errors. Unverified redirects count as network failures without following unknown targets.

The default configuration directory is Windows `AppData/Roaming/ViewQuotaWithPet`. `settings.json` stores UI preferences, query policy, cooldowns, and suspension. `gemini-web-bridge.json` stores local pairing, not Google credentials. `VIEWQUOTA_HOME` selects an isolated directory. The app does not automatically read CodePet configuration or modify Codex's `config.toml`.

The `pet` settings store character, visibility, size, position, and animation parameters. Imported copies live in the `pets` subdirectory. No-consumption observation exists only in the current run, is not persisted, and is not shared with the old project.

`quotaDisplay` stores `mode` (`auto/full/compact/floating`) and `floatingPosition`. Old configurations default to `auto` while retaining widget visibility. Floating positions use native-host screen coordinates and are constrained to current monitors on restoration.

`npm test` discovers only this repository's `test` directory, not the local old project. `npm run smoke` uses isolated configuration, simulated quotas, and hidden Electron pages. `npm run test:native` checks C# rendering under a hidden parent window. Screenshots and reports are kept under ignored `tmp/`.

See [validation records (Chinese)](../VALIDATION.md) for completed checks and [Adding quota providers](ADDING_PROVIDERS.md) for source interfaces.
