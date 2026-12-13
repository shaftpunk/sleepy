# Sleepy V2 · pre-merge assessment

Baseline a47db8d on feat/restore-premium-analysis. The synthetic review compares fresh captures against the same branch before refinement. The extracted design references and screenshots stay outside Git. The local gallery is Sleepy-Previews/sleepy-v2-review/index.html in the Windows user profile. Screenshots compare screen structure and behavior, not real outcomes.

## Feature matrix

| Experience | Free review | Plus / unrestricted review |
|---|---|---|
| Home, Log | Recording, editing, history, export, clock, age guidance | Also personalized windows and the plan sheet with an upcoming list |
| Overview | Recorded daily median, range, method, links | Also one supported continuity comparison or recurring daytime slot |
| Rhythm | Weekly sleep segments, expandable days and daily totals | Also 30-day series and 15-week miniatures in one disclosure |
| Patterns | Guide and Plus destination | Smart observations, advanced detail, confirmed interruptions, existing settling and prediction evidence |
| Planning | Guide and Plus destination | Historical interval comparison and separate weighted point history |
| Plus | Verified subscription status, included basics and benefits | Verified active state, restore and existing management actions where supported |
| Sound and family | Existing authorization, ability to reach controls for enabled monitoring | Existing sharing and event features. No new microphone behavior |
| Experimental and admin | Independent authorization | Same pilot and administrator rules |

Central review restrictions only affect development preview surfaces. Existing test-family access remains intact. This is not billing enforcement. Prices, trial eligibility and purchase outcomes are never inferred.

## Design decisions

- The existing Log link now explains what Insights offers. Add stays in the header. No new main navigation destination. The four internal tabs use roving focus, arrows, Home and End. Query key section accepts overview, rhythmTab, patterns or planning. Section changes replace the current history entry, return to the top and preserve the Log date. The back link drops section. Exact per-tab scroll positions are not retained.
- Keep the clock's existing plan entry and primary action order. The sheet offers estimated windows without scrolling its time grid. The existing solid records, dashed onset estimates and duration geometry remain. No extrapolated bedtime.
- Retain the existing weekly chart. Total minutes and timing answer different questions. The long comparisons now require one expansion. Avoid a new stacked day/night chart until the two classification methods agree on which definition to present.
- Use the V2 kit's hierarchy and native app palette. Keep planning as a descriptive comparison rather than automatically recommending a winning start. A numeric time control allows exact input. Its native picker follows the device locale. The selected range and alternatives use 24-hour notation.

## Metric definitions and limits

- Overview uses seven completed local calendar dates. Require at least five dates with two or more disjoint recorded spans covering a first-to-last span of at least twelve hours. Merge overlapping sleep, clip at local midnight, exclude clock-change dates and dates touched by an ongoing sleep. Use an unweighted median and observed min–max of recorded minutes. This proxy cannot prove complete logging.
- For five or more matched weekdays, compare medians of each day's longest uninterrupted recorded span across the two preceding seven-day periods. Display changes of at least 15 minutes as a descriptive comparison. This is a display threshold, not statistical significance. Bars share a zero baseline and scale to the larger median. Otherwise choose the most frequently fully covered local half-hour from 08:00 to 18:00 with at least five qualifying dates, breaking ties toward the earlier slot. It is a retrospective observation selected after scanning, not a probability or recommendation.
- Episodes require the existing security-invoker short_wakes view scoped to the selected baby and confirmed continuations. Use complete chains within 30 completed dates, with exact adjacent IDs and endpoints, each gap from zero to under twenty minutes. Reject ambiguous, stale, overlapping or incomplete evidence. Hide the disclosure on unavailable data, truncation or no qualifying episode. Sum actual segment minutes separately from gaps and elapsed span. No backfill or changes to registration-based metrics, including the distinct weighted typical and pooled historical nighttime shares.
- Activity bars show raw counts and fractions of bracketed dates without recorded sleep overlap throughout the selected duration. Each start has its own denominator, with at least five qualifying dates. The full bar height represents all comparable dates. Missing logs can look clear. Cross-midnight activities remain unsupported. The separate weighted point proportion retains the production historical method. No awake probability, causal or medical inference.

## Review and release

Reviewer estimate **8/10** for consistency, previously 7. Log discovery, Overview and Planning are materially easier to reach. The clock remains the strongest surface. Remaining weaknesses are dense Patterns detail, device-dependent time controls, the need to validate the new thresholds with actual usage, and limited discoverability of sound status when collapsed. These scores are heuristic, without parent interviews.

Hold public release. Verify microphone stop and restart, permissions, background behavior, notifications, Live Activities, saving downloads, large type and VoiceOver on physical iPhones. Validate hosted deletion, legal/support destinations, role revocation, two-caregiver synchronization, paid restore/expiry and direct SPA routes in approved environments. No migration, purchase activation, feature rollout, merge or manual deployment required for this review.

## Validation

The a47db8d baseline passed 510 automated tests. The updated suite passed 515, including local PGlite, no failures or skips. New cases cover sparse and duplicate days, continuous half-hour coverage, confirmed interruption chains, stale and invalid links, midnight and repeated local time. TypeScript, ESLint, web, native web and both experimental flag builds passed. The existing Vite inlineDynamicImports deprecation remains.

The Playwright Insights matrix passed 82 checks. Also passed the six quick Log checks, entitlement lifecycle, settling walkthrough and restoration scenarios. Screens span 320, 375, 390, 414, 430, 768 and 1280 pixels. Settling covers both themes and languages at each width. The restoration gallery uses selected combinations at each width. Tested development Free and expired previews, verified Plus fixture, baby switching, synthetic realtime, offline settling, interrupted episodes and learning states. Browser results do not establish native readiness or prospective statistical calibration.
