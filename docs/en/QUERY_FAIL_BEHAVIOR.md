# Query failures, disconnections, and adaptive scheduling

[简体中文](../QUERY_FAIL_BEHAVIOR.md) | **English**

This describes the current 0.7.6 source. Published versions may differ. See the [usage guide](USAGE.md) for settings.

## Query entry points and display

Startup, automatic, manual, and reconnect queries share provider switches, in-flight requests, a minimum 30-second per-provider cooldown, backoff, and authentication suspension. Disabled providers cannot be queried manually or automatically and are hidden from the widget. Turning automatic mode off disables periodic queries; the startup-query switch remains independent.

An actual query shows a loading ring. Failures or unavailable data normally show `—`; incompatible or invalid parsed data shows red `error`. Each period shares one state for quota and time, with gray tracks for nonnumeric states. Failure does not hide an enabled provider. A request blocked by cooldown, suspension, or a disabled switch is not an actual failed query and does not trigger Failed for that reason.

When an actual query batch ends with failure, the animation event layer requests Failed. Player priorities and interruption rules still determine playback.

## Failure handling and recovery

| Condition | Current behavior | Recovery |
| --- | --- | --- |
| Network error or query timeout | Per-provider network/rate-limit failures back off for 1, 2, 4, 8, 16, then 30 minutes; local backoff is capped at 30 minutes | Wait for a later scheduled query, or query manually after restrictions expire |
| Server rate limit | Same backoff, extended if the server requests a longer wait | Manual requests cannot bypass the wait |
| Authentication or permission failure | Suspend the provider and persist the suspension | Fix login/permissions in the official client or website, then reconnect in Connections; cooldown and existing backoff still apply |
| Parsing or format error | Show `error`; exclude the result from valid observations; no separate exponential parsing backoff | Ordinary scheduled queries can try again; persistent incompatibility requires a parser update |
| Gemini unpaired or bridge already offline before a query | Return unavailable, normally showing `—`; this `unavailable` condition does not accumulate network backoff | Restore pairing/browser connectivity, then wait for a scheduled query or refresh manually |
| Gemini dispatched a job but its result timed out | Treat as a network failure with network backoff | Check the browser and extension, then retry subject to backoff |

Backoff specifies the earliest permitted query time, not a separate retry timer. With a 20-minute base interval, a first network failure's one-minute backoff does not schedule a retry one minute later. Scheduling starts from the base interval plus jitter, then considers eligible providers' cooldowns and backoff. An unhealthy provider does not block healthy ones; providers still waiting are skipped. If all enabled providers are authentication/permission suspended, no automatic query is scheduled.

Each provider's last attempt, failure count, backoff deadline, and authentication/permission suspension are saved. Restarting does not clear suspension or bypass waiting. With automatic mode off, failures do not create automatic retries.

## Gemini disconnection and cached quota

Bridge status and quota results are separate. If the browser disconnects before another query occurs, previously successful quota may remain visible and continue its local countdown. Cached values do not prove the browser is online. The next actual query that detects unavailability changes the widget to its failure state.

The extension attempts local bridge recovery approximately every 30 seconds. This contacts only the local service and does not query Google quota. Reconnection does not immediately request quota or replay a missed startup query; wait for the next schedule or refresh manually.

## How failures affect adaptive scheduling

Adaptive mode maintains one global base interval. It compares raw returned remaining percentages, not rounded display values, local countdowns, or estimated local refills.

- Any comparable valid decrease halves the interval, rounded up and bounded by the minimum. A confirmed decrease can shorten it even if another provider in the batch fails.
- Only a purely automatic batch in which every enabled, nonsuspended provider returns complete valid data identical to its previous successful observation increases the interval by 1.5, rounded up and bounded by the maximum.
- Failed, missing, malformed, or cooldown/backoff-skipped observations do not count as unchanged. Failure without another confirmed decrease leaves the base interval unchanged.
- Manual, startup, and reconnect queries do not lengthen the interval for unchanged results. A manual query confirming consumption against an existing baseline can still shorten it.
- Increases/refills update observations without adjusting the interval on their own. Another period's decrease in the same batch can still trigger shortening.

Temporary failure retains that provider's previous successful observation. Recovery can compare against it if identity and quota windows remain unchanged. Authentication-suspended providers are excluded from later eligible sets, allowing healthy providers to continue adjusting. Reconnection, identity/window-set/enabled-scope changes, and changes to mode, interval, bounds, or jitter rebuild the comparison baseline.

This quota baseline is separate from the animation system's long-break observation; their failure behavior should not be conflated.

## Persistence and the first query after restart

The adaptive base interval is stored as `usageQueryAdaptiveState.currentIntervalMinutes` in the configuration directory's `settings.json`. It is saved after adjustment rather than waiting for a clean exit. Restart restores it, clamped to the current bounds; without a valid saved value, it starts at the minimum. Fixed intervals come from the persisted query policy.

Comparison baselines exist only in memory. The previous jittered schedule is not restored as a pending deadline. Restart draws new whole-second jitter and creates a new schedule. Jitter never changes the saved base interval; cooldown or backoff may delay the actual plan further.

| Situation after restart | First actual query | What follows |
| --- | --- | --- |
| Startup query enabled and provider eligible | Query immediately after UI initialization, without waiting for the base interval. With no prior baseline, valid results establish observations without changing the restored interval | After the batch, schedule using the current base and fresh jitter. The first periodic query can already adjust the interval |
| Startup query disabled, with no intervening manual query | Wait for the restored base plus fresh jitter. The first valid observations establish a baseline without changing the interval | Later queries can compare against those observations |
| First query fails or only some providers succeed | Failed providers establish no baseline; valid successful providers establish their own observations | Later queries compare where a baseline exists. Missing baselines prevent an all-unchanged decision |

“First” refers to establishing valid observations. A startup query blocked by cooldown/suspension creates no baseline. A successful manual refresh before the first periodic query can establish one earlier. Automatic mode off still permits an enabled startup query, but schedules no periodic queries afterward.

Switching from another mode into adaptive starts at the minimum. Changing bounds within adaptive mode clamps the current value and rebuilds observations.

## Implementation

- `src/usage-scheduler.js`: shared query entry points, suspension, backoff, batches, scheduling, and base restoration.
- `src/adaptive-query.js`: valid observations, baselines, and adjustment decisions.
- `src/runtime.js` and `src/config.js`: configuration persistence wiring.
- `src/gemini-web-bridge.js` and `browser-extension/gemini-web/`: browser bridge and recovery.
- `test/adaptive-query.test.js`: adaptive behavior, failures, restart, migration, and scheduling coverage.
