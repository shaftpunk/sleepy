# Sleepy 1.1 · Sleep Intelligence · source release candidate

Branch `rc/sleepy-1.1` from remote main 7206a52. This is a source candidate. No signed binary, production deployment, schema migration, purchase configuration or App Store change.

## Changelog

| Phase | Commit | Changes |
| --- | --- | --- |
| A | c23ac6f | Encrypted pending tracking for previously verified writers, manual recovery, scope and revision checks, visible food logging failures |
| B | ccd8b00 | Plan disclosure, prior-wake replay and comparable-day evidence |
| C | 32b1292 | Wake, duration, skip, move, late nap and tomorrow scenarios. Weighted bedtime estimates with support gates |
| D | 2d8f6a6 | Completed-week comparison, nap-count transition and local chronological replay |
| E | 2c6c953 | Aggregate administrator view, route fallback, improved sign-out and retry handling, bias and MAE, ten-language consumer copy and synthetic tests |

[Candidate guide](Guide-EN.md) · [Cost model and benchmark](Performance.md) · [Privacy and architecture audit](../sleepy-11-audit.md)

[Synthetic move interaction](previews/move.png) · [English duration adjustment](previews/en-dark.png) · [Norwegian](previews/no-light.png) · [German at 320 px](previews/de-light.png). These are component fixtures assembled for review, separate from the production Home and Insights layouts.

## Access and privacy

Tracking, basic timers, history, existing basic statistics, pending entries, account and privacy features retain existing access. Plan explanations and What If use advanced_analysis. Weekly comparisons, transition analysis and personal replay use smart_insights. Both are existing Plus capabilities subject to server policy. Where enforcement is off the existing preview behavior still applies. Membership and writer roles remain independent.

All scenarios and backtests use authorized history already loaded for the child. No new child analytics persistence, research writes, external AI, notification requests or Live Activity commands. The sole new persistence is the approved encrypted tracking queue. Device storage eviction remains possible. Existing settling synchronization remains separate. Review account expiration and device loss before rollout.

A week needs five usable days for comparison and six for nap-count detection. Bedtime spread is median absolute deviation. Starts from midnight to 06:00 are a proxy, not verified awakenings. This version detects sustained nap-count changes. It describes changes in bedtime and wake intervals without classifying specific developmental stages. No diagnosis or clinical validation.

Bedtimes come from matched continuations ending in a logged night, with at least five days, effective sample at least three, support share at least 60%, and plausible same-day timing. A skip conditions on remaining awake past the selected window. Later sleep may be unknown. Tomorrow assumes a typical night to the chosen wake. Estimates are conditional scenarios, not intervention effects. The regular daily planner continues to use the production model.

## Shadow Statistics

The read-only production inspection on 31 December verified the route and chunks, two admins, disabled enrollment, zero observations, zero outcomes and a restrictive INSERT block. Privacy decision 2 removed 36 observations on 19 December 2026 at 18:16:24 UTC. No exact last capture survives. See [decision record](../privacy-gdpr-workstream.md). Removal explains the empty data. No authenticated white-screen failure was reproduced. The release does not restore deleted research data.

The client retains only counts and paired aggregate errors, with a minimum of ten paired observations to show MAE. Individual filters and row-level diagnostics have been removed from this route. The existing administrator RPC still returns pseudonymous facts to authorized clients if any exist. No permission or grant changed. Before any future study, require privacy review and a server-side aggregate-only contract. The privacy note describes the documented closure, not a live audit of INSERT policies. Missing API versions and script failures offer recovery, without asserting an exact deployment mismatch. No new general administration console.

## Verification

- 656 Node tests passed, zero failed or skipped, including isolated PostgreSQL, PostgREST and PGlite. No production test writes. Set SLEEPY_TEST_POSTGRES, SLEEPY_TEST_POSTGREST and SLEEPY_TEST_PGLITE as documented in the respective fixtures, then run `node --test --test-concurrency=3 "tests/*.test.cjs"`.
- `npm run build`, `npm run lint` and `vite build --mode native` passed. Native web assets only. Check the existing chunk size warning before shipping.
- `node tests/preview11.mjs <playwright-core-path> <output-directory>` checked 240 synthetic Chromium layouts across ten languages, three skins, light and dark, 320/375/390/430 px. Basic label, overflow, keyboard slider, offline reload and isolation checks. No external requests from those fixtures.
- `node tests/mobile-layout.cjs <playwright-core-path> --prediction-review --clock` exercised synthetic administrator, history and settling flows. Scripts use local synthetic data. No physical device, signed IPA, live administrator, VoiceOver, WKWebView or production load verification.

## Release blockers and device matrix

1. Confirm the next number with authenticated App Store Connect builds and upload history. Build 60 is a prior candidate, not evidence of the next available number. Local Apple credentials and Xcode are unavailable. The existing status script and signed workflow check 1.0. Only rc/build-60 is approved for RC uploads. Simulator CI is restricted to main and an older feature branch. Obtain explicit release-owner approval for an isolated 1.1 workflow and internal-only group. Do not reuse the submission workflow unchanged.
2. Verify both targets, app group, push environment, sandbox purchases, expiration and private previews on physical devices. Exercise VoiceOver, Dynamic Type, Reduce Motion, different themes, long copy, keyboard, compact and large screens.
3. Test pending records through airplane mode, force quit, restart, hours offline, household switch, role revocation, expired authentication, concurrent caregivers and interrupted acknowledgement. Cold starts need access revalidation. Network errors when the browser still reports online require checking the log. Validate that the offline banner, wake and save actions stay reachable and no live timers are fabricated.
4. Compare synthetic schedules through DST and travel on device, measure slider latency on older iPhones, verify push and native timers are unchanged by simulation. Recheck the originally reported blank page with a real approved administrator.

## Rollback

Before distribution, leave this branch unmerged and continue the existing release. To back out in a separate review branch, revert the release commits in reverse order through phase A. First reconcile pending entries on every affected test device or explicitly discard them. Earlier clients do not understand this queue. No server rollback is needed. Never restore deleted observations, change enrollment, relax privacy policies or replace the submitted build as part of rollback.
