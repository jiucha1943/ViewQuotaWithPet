# Changelog

[简体中文](CHANGELOG.md) | **English**

## v0.7.2 — 2026-12-06 / Gemini browser extension remains 0.1.5

- Fix portable launch-at-sign-in registering a temporary extraction path. Register the outer portable EXE under the existing entry name and verify the saved system state.
- Reflect the Windows startup entry for the current executable instead of a saved checkbox. Stale paths and Task Manager disabling show as off, without automatically overriding that choice. Disable the switch in source and smoke runs.

- Fix the tray retaining a closed pet window and throwing “Object has been destroyed” on show. Normal close now hides the pet.
- Recreate unexpectedly destroyed windows on show, preserving character, size and saved position without duplicate IPC or animation listeners.
- Reapply skip-taskbar after pet resizing and showing; screen constraints, dragging and resume callbacks safely handle unavailable windows.

## v0.7.0 — 2026-12-02 / Gemini browser extension 0.1.5

- Add local query logs, enabled by default, recording actual query starts and success/failure/cancellation. General settings provide a switch, open-folder action, and confirmed clearing.
- Adjust settings layout: query logs are grouped under General; the Usage page's **Apply query settings** button shares the random-offset input row and aligns to the right.
- Append daily JSONL files, retaining 7 days, at most 1 MiB per file and 10 files. Serialized writes, a bounded queue, and write failures do not block querying.
- Extension 0.1.5 supplies fixed-field stages, HTTP status and structure summaries for logs, without accounts, quota values, full responses, credentials or pairing secrets.

- Fix quota parsing after Gemini moved usage info to `viewer.if_can_see_usage_limits.rpcs.getUsageInfo`, while retaining the old direct path.
- Explicitly send `includeUsageLimits: true`, without changing query frequency, authentication suspension, pairing, or browser permissions.
- Update the extension independently with published app 0.6.0. Reload it in the browser extension manager; restarting only the desktop app does not update the loaded extension.
- Full logging requires app 0.7.0. Older apps can continue using the extension's quota parser.

## v0.6.0 — First public release

- Monitor Codex, AGY, and Gemini Web quotas, with five-hour and weekly periods displayed side by side.
- Provide automatic, full, compact, and manually selected floating layouts, local countdowns, and quota-event animations.
- Support generic nine-row and custom v3 multi-atlas pet packages. Built-in Moonstar artwork is provided under MIT.
- Provide Simplified Chinese, English, Korean, and system-language selection. Browser extension 0.1.3 independently supports all three languages.
- Document AI-assisted development, third-party sources, data-access boundaries, and known limitations.
- Remove test dependencies on the author's local artwork paths; an environment variable supplies the optional external ZIP.

The GitHub Release record determines the exact first-publication date.

## Local versions before public release

### 0.6.0 development

Added complete English and Korean resources and language options. Save, fully exit, and restart to apply a change. System-language selection recognizes Chinese, English, and Korean and otherwise falls back to English. Browser extension 0.1.3 independently selects Chinese, English, or Korean from the browser language and otherwise uses English.

### 0.5.4

Fixed missing localization in windows, the extension, taskbar, ZIP type names, and image errors. Removed three duplicate resource keys and added checks for dynamic names and extension states.

### 0.5.3

Fixed the next automatic query and latest successful query at the bottom of quota details, retaining each source's own timestamp in its card. Reduced the minimum query cooldown from 60 to 30 seconds.

### 0.5.2

Replaced the built-in pet with Moonstar, preserving the original atlases, custom clips, and durations. Used the stable ID `builtin`, automatically migrated the old Qingya selection, and preserved imported-pet selections.

### 0.5.1

Added pet always-on-top recovery without activating the window or changing size or position. A deliberately hidden pet is not automatically shown.

### 0.5.0

Implemented custom package v3: multiple extension atlases using the shared nine-row grid, zero-based atlas and row indices, alpha-based frame detection, a default extension frame duration of 155 ms, and padding/truncation of duration arrays. Fallback replaces the complete visuals and timing. Custom v1/v2 are no longer supported.

### 0.4.2

Fixed Gemini Web quota discovery and authentication-error classification. Updated the extension to 0.1.1.

### 0.4.1

Separated startup greetings, single clicks, double clicks, queries, and random animations, with independent clips and chained fallback.

### 0.4.0

Separated animation names, playback definitions, and clip fallback chains. Added previews of the actual resolution path.

### 0.3.0

Added automatic, full, compact, and floating quota-widget modes, with saved floating positions.

### 0.2.1

Fixed continuous pet growth while dragging under fractional display scaling, and the inability to shrink immediately after enlargement.
