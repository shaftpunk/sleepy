# Sleepy pre-merge review

Baseline 7253a22 on feat/restore-premium-analysis. Reviewed every entry in the 175-image local gallery as contact sheets. Three before/after examples reuse gallery files, giving 172 distinct paths. Checked selected captures at greater detail, traced data and controls in React and ran synthetic Playwright workflows. Scores below apply after the local changes. They are reviewer judgments, with no participant interviews, formal accessibility certification, controlled forecasting study or physical device sign-off.

**Recommendation — continue closed testing.** The core sleep task is strong. The largest remaining risk is trust in what the app knows about the child, microphone and subscription. Hold public rollout.

## Product scorecard

Scores reflect task completion, discoverability, clarity of evidence and failure handling. Overall consistency is a separate judgment.

| Area | /10 | Decision and remaining weakness |
|---|---:|---|
| Home | 8 | The primary action changes with state and leaves feeding and diaper actions close by. Preserve it. The small top plan link is a long reach and today's progress takes a tap. |
| Sleep Clock | 9 | Elapsed time, now, recorded arcs and the central action work together. The estimated nap label reduces false precision. A midnight next sleep can still be called a nap. Narrow segment hit areas need device testing. |
| Daily Sleep Plan | 7 | Keep one sheet and date. Solid sleep answers what happened, dashed windows answer when sleep might start. Scrolling inside a sheet makes later events easy to miss. Estimated sleep is a subtotal, never a quota. |
| Log | 8 | Preserves edits and grouped interruptions. Long lists support retrieval more than analysis. The icon leading to Insights is a weak discovery point. |
| Insights | 7 | Smart observations and planning now come before detailed metrics. Graph and Data still describe formats instead of parent goals. Test task-based labels with parents before renaming. |
| Sleep Rhythm | 8 | Aligned daily rows reveal timing shifts. The sequence of rhythm, seven daily totals, 30-day line and 15-week miniatures is too long. Keep rhythm and daily totals visible, test one expandable longer-range view. |
| Advanced Analysis | 7 | Clearer periods and missing longest-sleep display. Day and month drill-downs remain dense. Distinguish duration from time in bed and avoid treating fewer recorded minutes as a warning. |
| Smart Insights | 7 | Lead with material weekly differences, retain rhythm and typical wake/nap summaries, disclose raw counts. Still mostly descriptive. Missing logs can mimic a shift. |
| Activity Planner | 7 | Makes past logs usable for outings. Nearby options, duration, sample counts and keyboard access help. Start times can have different eligible days. Do not rank them as optimal. |
| Sound Monitoring | 6 | Active controls and event detail are useful. Collapsed status obscures whether the mic is running. Review consent and stop persistence across navigation before release. |
| Settings | 7 | Strong grouping and clear download scope. Sound is nested under notifications. About can lack legal links and deletion depends on a configured external flow. |
| Free experience | 7 | Logging and rhythm have standalone value. Partial preview only. The clock can imply learning when personalization is deliberately unavailable. |
| Plus experience | 6 | The verified plan screen now explains benefits. Conversion should start from a planning need. The settings screen cannot prove actual subscription or shared household access on a device. |
| Overall product consistency | 7 | Strong typography and clock identity. Secondary screens still mix long statistical reports with concise actions. |

## Evidence behind the changes

- **Home and Insights.** SleepInsightsData previously asked useNextSleepPrediction for a moving estimate while Home requested a stable wake window. Both now request the existing stable window. Insights suppresses elapsed point estimates and unavailable history, refreshes on minute boundaries, sleep updates and resume, and pauses its timer when hidden. Home has additional source and freshness checks, so identical forecasts cannot be assumed with different data. No engine, reminder, observation or pilot code changed.
- **Charts.** The seven-day bars answer how much was logged. The rhythm rows answer when it happened. The 30-day chart provides trajectory and the 15-week blocks provide longer history, but the latter are hard to compare. SleepInsights supplies text equivalents and sleepInsights.ts merges overlaps. Blank days remain unknown. A still-open overnight registration contributes only to today in this graph until it closes. Avoid interpreting the current partial day as a decline.
- **Different denominators.** In the same synthetic history, the profile showed 79% typical night share while registered totals showed 89%. recentSleepProfile.ts uses a recency-weighted median of eligible daily shares with inferred classification. insights.ts pools individual durations and sleepType.ts falls back to start hour 19:00–06:59. The raw breakdown now explains this difference and shares a disclosure with subjective ratings. Neither percentage is a universal quality score. Overlapping raw entries can inflate pooled totals. The new labels do not correct the records.
- **Continuity.** Positive awake gaps break uninterrupted stretches even when a parent confirms a return to sleep. Matched-weekday comparisons split at local midnight and require five pairs. Equal medians after rounding no longer take the lead. A difference is descriptive, with no statistical significance claim. Nap frequency, typical durations and settling sequence can still count registrations separately. Before changing them, validate a separate confirmed-episode metric against multiple interruptions, edits, deletions and unknown classifications. Preserve actual awake time and the production model.
- **Planning.** A selected clock time answers how often sleep was logged there, weighted toward recent days. Duration comparisons use unweighted counts of windows with no overlap. In one fixture 81% at 09:30 and 3/12 windows without sleep for 30 minutes are compatible. Bracketing evidence does not establish complete observation. The UI now offers alternatives with enough data even when the chosen interval lacks it, explains midnight limits and exposes complete spoken labels. No inference about uninterrupted wakefulness. Native time input formatting follows device locale.
- **Privacy.** SleepExport checks the selected baby, deduplicates by rejecting duplicate IDs and exports notes in plaintext. It is a sleep log only. Preserve the warning and test sharing destinations on iPhone. Probability evidence checks pilot and baby scope. No authorization paths, RLS or flags changed. These checks and local database tests cannot certify live policies. Sound events are evidence of noise only. Never infer awakenings, distress or successful settling from a meter peak.
- **Commerce.** Keep all registration, corrections, personal data access, basic rhythm and timers useful. Offer personalized planning, longer comparisons and proven convenience as Plus benefits. A verified status can explain these benefits without urgency or fabricated results. No checkout, grants or production gating changes. Avoid promising pilot bands to paying families.

## Release gates

1. Validate mic indicators and stop behavior in both platforms. Web starts when enabled and eligible on mount. A manual stop does not clear the saved preference, so navigation may restart listening. iOS has a separate native lifecycle. Test background, revoked permission, Bluetooth changes, remote wake, account and baby switches. Verify notifications, Live Activity expiry and native downloads on physical devices.
2. Confirm hosted account deletion, privacy/support/terms destinations, household ownership transfer, export scope and revocation with the actual release configuration. Verify SPA refresh on an approved deployment.
3. Test paid purchase, restore, expiry, unknown status and invited members with sandbox accounts before monetization. Keep enforcement off during review.
4. Observe parents finding the planner and correcting an interruption one-handed. Test Dynamic Type, VoiceOver, low brightness, narrow rhythm targets and nested scrolling. Measure cold start and memory on an older phone. Build sizes alone do not establish responsiveness.

## Validation scope

Local suite with PGlite, TypeScript via build, ESLint, standard web, native web and shadow plus bands builds. ClockPlan 5.47 kB gzip, SleepInsights 14.14 kB gzip and native entry 81.10 kB gzip. The Insights chunk increased by about 0.23 kB gzip relative to the consolidation report. The restoration harness now supplies the settling mock instead of showing a fixture-specific loading error. It exercises keyboard selection, midnight guidance, separate raw totals, verified Plus copy and existing switching and export scenarios. The browser assertion for the removed accuracy placeholder now checks its absence. Original planner title assertions remain intact.
