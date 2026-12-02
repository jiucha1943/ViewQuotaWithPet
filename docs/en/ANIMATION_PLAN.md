# Pet and animation behavior (0.6.0)

[简体中文](../ANIMATION_PLAN.md) | **English**

Aligned with the 0.6.0 implementation on 2026-12-02. Behavior was confirmed on 2026-11-28; resource architecture moved to 0.4.0 on 2026-11-30; 0.4.1 separated startup, click, and random animation names; and 0.5.0 introduced custom resource v3. This document describes current triggers and playback. See the [package specification](PET_PACKAGES.md) for file formats and [validation records (Chinese)](../VALIDATION.md) for the actual checked scope.

## Responsibilities

The event layer decides when to request playback. The player handles looping, priorities, interruption, completion, and recovery. The resource layer supplies clips by name. The player does not detect quotas or send quota requests because an animation is playing.

Playback requests use behavior names and categories such as `user`, `event`, and `random`. `Greeting`, `Clicked`, `DoubleClicked`, `Random1`, and `Random2` have separate identities even when their artwork is identical. Callers do not set loop counts or interruption policy. Default state is updated through a separate entry point, regardless of whether a temporary playback request is accepted.

## Resource compatibility and names

Generic nine-row and custom v3 packages are supported. Custom packages add extension clips to all nine base clips. Optional `viewquota.json` uses `version:3`, `atlases`, and `clips` to map atlas/row indices. Custom v1/v2 are unsupported, with no compatibility aliases. Extension frames default to 155 ms; arrays can override this, with truncation or default padding. Timing is not inherited from fallback targets.

Animation names use PascalCase; clip names use lowercase with hyphens. Animation definitions select the target clip and playback properties; the clip registry owns fallback paths. The resource manager first looks for the requested clip, then the nearest available ancestor. The nine base clips are roots with no fallback; extensions must point to registered clips. Resolution returns a complete clip with visuals and timing; the player still follows the animation's looping and other policies. Unknown animation names raise errors. If no resource is resolved, the request is rejected and current playback continues.

| Request name | Target clip | Fallback target | Trigger and playback |
| --- | --- | --- | --- |
| Idle | idle | null | Initial default animation; loops |
| DragRight | drag-right | running-right | Loops while dragging right; stops when movement stops |
| DragLeft | drag-left | running-left | Leftward dragging; otherwise the same as DragRight |
| Greeting | greeting | waving | Requested once at startup, with event priority |
| Clicked | clicked | waving | Requested once for a single click, with user priority |
| DoubleClicked | double-clicked | jumping | Requested once for a double click, with user priority |
| Failed | failed | null | Plays once when an actual query batch ends with an expected quota unavailable or in a parse-error state |
| Query | query | review | Loops during actual querying; stops at batch completion regardless of success |
| Random1 | random1 | clicked | Requested once when randomly selected, with random priority; can continue to waving |
| Random2 | random2 | double-clicked | Requested once when randomly selected, with random priority; can continue to jumping |
| UseUp | use-up | failed | Requested once per successful batch if any raw remaining percentage is below 10% |
| LongBreak | long-break | waiting | Becomes the looping default after a long period without detected consumption |
| EndBreak | end-break | jumping | A decrease detected during LongBreak changes the default to Idle and requests this once |

`UseUp` requests `use-up` and can fall back to `failed`; `LongBreak` requests `long-break` and can fall back to `waiting`. `UseUp` includes low-quota warnings, not just zero remaining. Each batch still below 10% may remind again; multiple low quotas produce one animation.

There are 13 animations and 20 registered clips. Old behavior names `Waving`, `Jumping`, and `Running` have no aliases; the nine base clips, including `waving`, `jumping`, and `running`, retain their names. `EndBreak` uses `end-break → jumping`, without passing through `double-clicked`.

## Query animation and combined results

An actual batch is bounded by its participating requests starting and ending. Merging an entry point into an in-flight query does not start another animation. Disabled providers and requests blocked by cooldown or suspension are not query failures.

`Query` stops after all participating requests end. Stopping affects only that batch's own playback request, never a user action that has already interrupted it. A batch selects at most one result animation through mutually exclusive success/failure branches:

- A failed batch selects only `Failed`, not `EndBreak` or `UseUp`.
- A successful batch evaluates `EndBreak` and `UseUp`. If both apply, `EndBreak > UseUp`: only `EndBreak` plays.
- A successful batch meeting neither condition plays no result animation and returns to the current default.

`Failed` is on a separate failure branch, not part of a single three-way priority order. Rejected or unselected result animations are not queued for replay.

Failure comes from shared quota state, not UI text such as `—` or `error`. Base-state updates happen first. Selecting a result, or a user action obscuring it, does not undo a confirmed default-state change. Confirmed resumption still changes the default to `Idle`.

## LongBreak: observing all quotas for consumption

The threshold defaults to three hours and is configurable. Observe all enabled quotas expected to be monitored, retaining previous successful raw remaining percentages under stable provider, account/browser-source, and period identifiers.

Only a decrease counts as consumption. Recovery, increases, and changes in reset time do not. An increase still updates that quota's comparison baseline so a later decrease can be detected. Ordinary local countdowns and estimated resets to 100% do not participate in comparisons.

The first complete valid observation set establishes the no-consumption baseline. Any later decrease moves the overall starting point to now; no decrease preserves it. A subsequent complete successful query confirming that the threshold has elapsed changes the default to `LongBreak`. Time passing alone neither sends extra requests nor establishes a break.

During `LongBreak`, any successfully retrieved decrease confirms resumed usage. Change the default to `Idle` immediately, then use the batch success/failure branch to decide whether to play `EndBreak`. On success, `EndBreak` outranks `UseUp`. An increase neither ends `LongBreak` nor plays `EndBreak`.

Observation boundaries:

- Incomplete or failed queries cannot prove that all quotas have gone unused and cannot establish `LongBreak`. Failure interrupts a pending continuous observation; complete valid results establish a new baseline afterward.
- Once in `LongBreak`, query failure itself does not trigger `EndBreak`. Keep the default until consumption is observed or the observation scope becomes invalid.
- Observation is session-local. Restart, account/source changes, manual reconnection, or changes to the enabled monitored set rebuild the baseline. Invalidating the scope returns the default to `Idle`, without reporting `EndBreak`.
- When all querying is off, stop break detection and default to `Idle`. Partial queries cannot prove an overall break, but a decrease in their successful results can prove consumption.
- Gemini source identity is unverified. Reconnect rebuilds observation rather than comparing readings across different sources/accounts.

## Interruption, recovery, and mouse input

Priority is **user action > event action > random action > default animation**. Completion or interruption returns to the current default, without resuming an earlier interrupted animation.

The agreed simplification is that clicking interrupts `Query`, and completion of `Clicked` returns to default even if querying continues. A startup query may also replace `Greeting`; the greeting is not guaranteed to finish.

For equal priority, an active drag session retains user control. Other temporary actions use the newer request without queueing. Repeating the same currently playing animation does not reset it to the first frame. Rejected lower-priority requests are discarded.

When a click interrupts `Random1` with `Clicked`, or a double click interrupts `Random2` with `DoubleClicked`, the interaction is a different animation and starts at frame one. This remains true if both resolve to the same base clip; playback positions are not handed over. No extra takeover rules are defined. Random scheduling still restarts after completion or interruption.

Single clicks wait until double-click detection finishes before requesting `Clicked`; a double click requests only one `DoubleClicked`. Dragging or a long hold does not generate a click at release. Windows supplies drag thresholds and double-click timing; the long-hold threshold is an internal interaction constant. A drag session runs from confirmed dragging to release. Directional animations follow horizontal movement and stop when movement stops.

## Random animations

Enabled by default, with a configurable 10–30 minute wait range. Independent candidates `Random1` and `Random2` have equal probability. Paths are `Random1 → random1 → clicked → waving` and `Random2 → random2 → double-clicked → jumping`. Dedicated `clicked`/`double-clicked` clips therefore also serve random animations missing their own dedicated clips.

Sample the first wait at startup. At expiry, attempt playback only if the current animation is the default. A temporary action causes the attempt to be skipped, without queueing or replacement. Completion, interruption, or a skipped attempt samples another wait. Minimum wait must be positive; maximum must be at least minimum. Wakeup resamples instead of replaying missed random actions.

## Resources and validation conventions

### Selected artwork and import/deletion acceptance checks

Since 0.5.2, the built-in pet uses the user-selected “星月猫 · Moonstar” v3 package. Base/extension PNGs and `viewquota.json` are preserved unchanged, including user-edited timing. `pet.json` uses stable ID `builtin`. On 2026-12-02, the author confirmed the reference originated from an original text description and authorized MIT for built-in images/animations. `SOURCES.txt` was updated accordingly and no longer matches the original ZIP byte for byte. Source ZIP metadata and separate original/current SHA-256 values are recorded in `src/assets/pets/builtin/provenance.json`. Old Qingya selections migrate automatically; imported selections remain unchanged. The original ZIP is not modified. Qingya is no longer preinstalled.

The subsequently supplied `nappy-owl-codex-pet.zip` (Nappy Owl) is a real ZIP import/deletion acceptance fixture, not preinstalled release artwork. Import selects a ZIP containing `pet.json` and its referenced transparent PNG/WebP nine-row atlas. The app uses its own copy afterward and does not require the original ZIP to remain available.

Acceptance covers importing, detecting names/actions, activation, restoring selection after restart, and deleting imported copies. Deleting the active imported pet releases its resources and switches to built-in Moonstar; the built-in pet has no delete action. Deleting imports does not delete the user's ZIP or modify original images or creation directories. Moonstar supplies `use-up`, `long-break`, and `query` directly; other missing clips resolve through registered chains. Nappy Owl verifies generic fallback.

### Implementation and other checks

Resource parsing, playback, event control, and settings are maintained separately. Nine-row resources must have continuous valid frames. Missing custom clips use shared fallback while playback preserves the requested behavior.

Validation covers concurrent/merged queries, competing batch results, drag/single-/double-click exclusion, no resumption after `Query` interruption, overall consumption observation, increases not ending a break, local resets not counting as consumption, failure and scope changes, rescheduling skipped random attempts, and default-state updates despite temporary-animation coverage. Tests use simulated quotas and controllable clocks/random sources, without querying real accounts to test animations.
