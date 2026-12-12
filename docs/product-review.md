# Sleepy product review

Branch `feat/restore-premium-analysis`, starting at 080c94c. Local implementation commits 6d3f8ab (Insights), e7c30be (Home), fbeeedd (account, routing and browser coverage). Use `git diff --name-only 080c94c HEAD` for the file manifest. No deployment, enrollment, billing changes or migrations.

## What to review

Open the local Sleepy-Previews/consolidation-080c94c/index.html gallery. Before captures come from the prior Phase 1 review. After captures use React screens with synthetic services. Compare the plan, probability and Smart Insights first. Try changing duration, choosing a nearby start, switching babies, then opening the clock plan. Test the active sleep sound button and see Settings → Account for the selected baby's download.

The kit under design/sleepy-ui-kit stays local. Its light and dark examples informed spacing and visual hierarchy. Retained the clock introduced in 6da61db, the pilot controls from 14cfdb3 and the 080c94c Insights disclosures. The old planner’s geometry is useful in a sheet. An additional Home timeline and separate planning tab would duplicate existing interactions. Activity planning lives beside its evidence. No new chart library, permissions, background job or data collection.

## Feature status and recommended tiers

| Capability | Local state | Recommendation |
|---|---|---|
| Sleep start, stop, manual entry, editing, undo, history, feeding and diapers | Existing Home and Log | Free, keep all raw records |
| Settling, returning to sleep, interruptions | Existing confirmed links and editable segments, new plan count | Free registration |
| Sleep Clock, historical segments, awake timer | Existing dial, Free review hides personalized forecast | Free |
| Age guidance | Added to plan learning state and Free preview where an age range exists | Free |
| Basic stats and weekly Sleep Rhythm | Existing Insights graph and navigation | Free including weekly view |
| Personalized onset, adaptive windows | Existing production model unchanged | Plus |
| Today and preliminary planning | Enhanced logged duration and forecast subtotal, no invented bedtime | Plus |
| Advanced analysis, longer trends, Smart Insights | Existing day/month and pattern views plus matched continuity | Plus |
| Historical probability and activity comparison | Interactive historical records, separate from today's forecast | Plus |
| Settling analysis | Existing median, attempts, nap groups and day/night details | Plus |
| Family | Existing invitations and authorized membership | Plus for creating shares, retain access and safe exit for existing members |
| Sound monitoring and activity | Active Home controls, preferences, existing sleep detail event history | Plus, always allow stopping |
| Notifications and preparation | Existing standard alerts and opt-in prediction reminders | Free standard, Plus smart |
| Basic and Smart Live Activity | Existing native timer and qualified wake estimate, device verification pending | Free timer, Plus estimates |
| Onset bands and experimental observation | Existing independent flags and pilot conditions | Pilot only, no paid bypass |
| Account and privacy | JSON sleep log available, deletion destination conditional | Free, reserve enhanced reports for Plus |
| Admin analytics | Existing protected route and checks unchanged | Separate admin authorization |

### Entitlements

The registry and server policy remain unchanged. The existing export key is reserved for future enhanced reports. Raw sleep downloads have no subscription check. The new preview.ts calls the existing feature policy for selected surfaces only. In a development tab run `sessionStorage.setItem("sleepy.review","free")` then reload. Try "expired" for the same restrictions. Remove the key and reload for today's unrestricted test experience. This previews Home, plan and Insights presentation, not a purchase or complete subscription simulation. Family, historical depth, Settings, native actions and backend permissions stay as before. Test the active sound controls outside the preview.

For enforcement later, resolve verified household membership and tier together on each baby switch. A valid household grant should cover invited members within their existing roles. An owner role never grants admin access. A trial needs verified eligibility and expiry. Unknown/loading should retain core access, suppress purchase prompts and refresh verification. Expired users retain raw history and exports. Test access requires a separate explicit grant at rollout. Pilot authorization remains independent. Today global enforcement stays off.

## Evidence and interpretation

- SleepProbabilityCard retains calculateSleepProbability and recency weighting at one local instant. New analytics/activity.ts uses usableCompletedDays, merged recorded intervals and localClockInstant. Five or more eligible days are required per start. Compare 15–120 minute activities at nearby half-hour offsets. The numerator counts days without a logged overlap, the denominator includes days with records spanning the whole interval. Days count equally and denominators may differ. This is neither continuous wake probability nor a mean of point estimates. Missing logs bias results. Midnight-spanning windows and clock-change days are omitted. Local device time applies even after travel.
- Continuity uses the median of the longest uninterrupted logged span per local date. At least five paired weekdays in the last two completed weeks must pass the logging proxy. Overlaps merge, positive wake gaps split, midnight clips and active days are excluded. This measures logged stretches, not physiological night waking or medical outcomes. Existing session metrics retain their original semantics.
- DailySleepPlanner uses the existing wave layout and dailySleepForecast. Logged time is the union of visible actual periods clipped to today and now. Confirmed returns use current baby links matched to onset and registration. Estimated nap time sums only displayed nap durations if all are present, rounded to five minutes. A subtotal cannot establish remaining sleep needs. The model abstains near ambiguous evening sleep. No new bedtime or reminder engine.
- PlanPreview reuses age guidelines. SleepExport uses paginated getAllSleeps, a stable secondary ID order, a baby check and a field allowlist. It excludes deleted records, account IDs and other profiles. Export is a synced sleep log, not a complete portability archive or transactional snapshot. Concurrent edits can affect pagination. Notes can be sensitive.

## Validation and performance

510 automated tests passed including local PGlite, zero skipped. Baseline 506. ESLint and TypeScript passed. Standard, native web and both-flags builds passed. Vite warns about inlineDynamicImports. Playwright restoration, settling, entitlement lifecycle, quick Log and quick Insights passed. Settling covered 320/375/390/414/430/768/1280 in both themes and languages. Restoration used selected theme/language combinations at each width. Synthetic events cover updates, active sleep, missing history and profile switching. No production connectivity or physical device claim.

ClockPlan stays lazy (5.46 kB gzip), SleepInsights 13.91 kB gzip, native entry 81.10 kB gzip. Calculations run inside expanded analysis, with minute-rounded inputs. No historical queries on clock ticks. Export holds the log in memory on demand. Bundle sizes do not measure cold-start, VoiceOver behavior or memory on real devices.

## Release gates and backlog

1. **P0 account and privacy.** Supply approved HTTPS VITE_SLEEPY_PRIVACY_URL, VITE_SLEEPY_TERMS_URL, VITE_SLEEPY_SUPPORT_URL and VITE_SLEEPY_DELETE_URL as web build settings and GitHub iOS repository variables. The deletion link appears only when configured. Build and verify an authenticated deletion flow with reauthentication, ownership transfer for shared households, confirmation, server authorization, token revocation, retention handling and completion feedback. No deletion backend was activated. Extend raw portability to other data types.
2. **P0 native.** Exercise iPhone permission denial/revocation, lock, interruption, route changes, force quit, reconnect, profile switch and remote stop. SleepySoundMeter.swift can continue native capture in background, whereas web monitoring is route scoped. Confirm event-only storage, no retained audio and clear stop behavior. This is not a safety monitor. Check SleepLiveActivity.swift and the widget on lock screen, stale estimates, wake action and account changes. Verify standard and preparation notifications offline, time changes, cancellation and duplicate suppression. Test native JSON saving or supply a share-sheet fallback.
3. **P0 before monetization.** Validate StoreKit/RevenueCat sandbox purchase, restore, cancellation, grace, expiration, shared household changes and unknown status. Align registry and server policy before enabling any gates. No subscription enforcement or experimental flags were enabled.
4. **P1 deployment QA.** Explicit Vercel rewrites cover known SPA paths only. Verify direct refresh, PWA, auth returns, static assets and API on a separately approved preview. Check real two-caregiver sync, permission changes, chart accessibility, reduced motion, small-device memory and VoiceOver.
5. **P2 intelligence.** Validate episode-level nap trends, sufficiently sampled settling comparisons, travel-aware history and bedtime evidence before expanding forecasts. Defer experimental onset promotion pending prospective calibration.
