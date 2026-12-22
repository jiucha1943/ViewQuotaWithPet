# Project purpose and scope

[简体中文](../PROJECT.md) | **English**

Direction confirmed on 2026-11-28. Source functionality is aligned with local, unreleased 0.7.6 as of 2026-12-08; the public release remains 0.7.2. The version history below retains each stage's historical scope.

## Purpose

ViewQuotaWithPet is a desktop companion centered on monitoring and clearly displaying AI service quotas. Character animations express quota information and provide everyday desktop interaction.

## Confirmed direction

1. Display quotas and periods, with feedback based on quota changes.
2. Animate low-quota and long-without-consumption situations. Only quota decreases count as consumption for break detection.
3. Retain clicks, dragging, movement-related animation, and idle interaction.
4. Do not migrate the old project's agent work-state monitoring; focus on quotas and quota-driven animation.
5. Migrate and reorganize quota queries, shared query policy, account identity checks, and taskbar display in phase one.

## Current features

The current version queries Codex, AGY, and Gemini Web quotas; provides automatic/full/compact taskbar layouts and manually selected floating mode; and includes quota details, built-in Moonstar, character interactions, quota-event animations, and generic nine-row/custom v3 package imports. Settings has General, Connections, Usage, and Pets & animations. The interface supports Simplified Chinese, English, Korean, and system-language selection, with English fallback for unsupported system languages.

The author licenses built-in Moonstar images and animations under MIT. Other imported artwork retains its own license. See [third-party notices](../../THIRD_PARTY_NOTICES.en.md) for sources and authorization, the [usage guide](USAGE.md) for current behavior, and [validation records (Chinese)](../VALIDATION.md) for the checked scope.

## Constraints for implementation and future extension

Local 0.7.4 adds the UI Automation StartButton fallback and trusted-boundary caching scoped to taskbar geometry, DPI, search display settings, and alignment. Temporary read failures when opening system panels no longer immediately widen the budget.

Local 0.7.3 bases automatic compact selection on half the distance from the search control's right edge to the tray's left edge, falling back to Start's right edge when search is hidden or unrecognized. Bounds are read in the background; manual modes and quota-query rules are unchanged.

Version 0.7.2 fixes pet-window recovery after closing or unexpected destruction, and registers the outer portable EXE for launch at sign-in with system-state verification. Run the new EXE from a fixed location and enable startup once; register again after moving or renaming it. The browser extension remains 0.1.5, with quota queries and animation rules unchanged.

Version 0.7.0 adds local query logs, enabled by default, and management controls in General. Gemini extension 0.1.5 supplies filtered stage diagnostics. Published 0.6.0 does not include logging; see the usage guide for retention, rotation and clearing.

The current layout groups the logging switch, open-folder action and clearing under **General → Query logs**. Usage retains query-policy configuration, with the apply button on the random-offset input row, aligned right, saving interval and offset together.

- Keep querying separate from animation playback; ordinary animation updates do not send quota requests.
- Share source switches, a minimum 30-second cooldown, rate-limit backoff, and authentication-failure suspension. Ordinary refresh does not clear authentication suspension. See the usage guide for details.
- Use existing sign-ins. Do not restore the removed account-switching, proxy-chat, or voice-conversation features.
- Distinguish retrieval failure, invalid formats, and normal quota states.
- Record reused code/artwork sources and retain applicable licenses.

## Version history: phase-one quota monitoring

Use Electron, Node.js, and native Windows C# taskbar rendering. Phase one targets Windows only and includes Codex, AGY, and Gemini Web, without other providers. It first delivers taskbar quotas, details, settings, connections, and pairing, without displaying a pet or migrating work-state monitoring.

Separate provider adapters, pure parsers, and the shared quota model. Generate taskbar, details, and settings from registrations rather than fixed source/period counts. Extend by adding and registering source adapters; do not introduce a runtime plugin system.

Phase-one settings had only General, Connections, and Usage, with Simplified Chinese and system-language selection and Chinese fallback. Pet settings, English, and Korean came later. The new app has independent configuration and pairing without automatically importing old-project data. See the [phase-one plan (Chinese)](../PHASE_ONE.md) for historical scope and later query-policy updates.

Phase-one code has been migrated. Pets and animation were added afterward; “no pet display” is not a limit of the current version.

Version 0.3.0 added automatic/full/compact/floating display modes. Automatic selection uses the strict half-width threshold between the taskbar's left edge and the system tray. Floating is explicitly selected and saved by the user, reusing the full renderer and query entry points, without automatically entering or leaving taskbar mode.

## Version history: pets and animation

Support both generic nine-row and project-specific packages, maintaining fallback paths that ultimately reach the nine base clips. Events decide when to request animation; the player owns playback policy. Fallback does not change the request's meaning.

Version 0.4.0 separated animation definitions and clip indices and added multi-level fallback to registered ancestors. The nine base clips cannot fall back. At that stage, custom resources used v2, `clips`, and lowercase hyphenated names; custom v1 was unsupported. Generic packages continued to work, with unchanged triggers/playback.

Version 0.4.1 separated startup `Greeting`, single-click `Clicked`, double-click `DoubleClicked`, query `Query`, and random `Random1`/`Random2`. `Query` requests `query`, falling back to `review`. Random paths are `random1 → clicked → waving` and `random2 → double-clicked → jumping`. Different animations restart independently even when sharing artwork.

Version 0.5.0 introduced custom resource v3: multiple shared-grid extension atlases; zero-based atlas/row mappings; a fixed default extension frame duration of 155 ms; and truncation/padding of duration arrays. Each clip encapsulates frames and timing as one unit. Fallback does not imply frame-by-frame correspondence. Base nine-row format/timing remain unchanged; custom v1/v2 are no longer supported.

`LongBreak` observes all enabled quotas together, with a default three-hour threshold. Only quota decreases count as consumption; increases and local estimates do not end a break. `Random1` and `Random2` default to a 10–30 minute interval range.

See [Animation behavior](ANIMATION_PLAN.md) for actions, fallback, priorities, and boundaries. Version 0.2.0 introduced the independent player, quota events, mouse and random interactions, the then-built-in Qingya artwork, ZIP import management, and pet settings. Version 0.5.2 switched to built-in Moonstar; Qingya is no longer preinstalled. See the [package specification](PET_PACKAGES.md) for custom resources.

## Future scope not yet decided

- Additional animation semantics and new character artwork.
- Other platforms, more languages, and other providers.

These are not automatically decided by old-project implementations. Record formal decisions in this project's documentation; local reference material is not a specification for the new project.
