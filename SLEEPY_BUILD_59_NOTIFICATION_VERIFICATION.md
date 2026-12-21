# Build 59 notification verification — open

Update in place. Leave a newly delivered Feeding reminder untouched. Open Sleepy from Home, Settings → Notifications → Show notification sources (Vis varselkilder). Match the timestamp in UTC and record only the source, local time with zone, icon, language and count. Missing entries are inconclusive. Compare Home and iOS Settings icons. Do not delete or reinstall. The earlier tap opened the current app.

## Evidence

21 December 2026, 06:48 UTC (07:48 Oslo) is a candidate event pending time confirmation. The minute cron succeeded, one reminder advanced at 06:48:03.438 and deployed check-feeding-reminders v15 reported one send at :03.490 and HTTP 200 at :03.493. The corresponding account had one enabled production native registration (no.strandeconsulting.sleepy), refreshed since creation before build 55, and no Web Push subscription at inspection. Native English title lacks the web bottle emoji. APNs is likely for this event. A registration snapshot and provider submission cannot identify displayed pixels or prove receipt.

The Capacitor CLI ios-spm-template.tar.gz App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png matches git blob adf6ba01dbe256605c5152ac1fd78ae99aaa2a8d introduced in 04d4f90 and replaced in af44fca. Signed build 54 contained that blue artwork in the primary CAR and both standalone sizes. Signed 55–58 contained the official fox in those locations under the same AppIcon name. Obsolete splash images through 57 were independent. No notification service extension or APNs per-alert app artwork. Live site touch and web artwork checked separately. The precise reason for the observed old pixels remains unknown.

Build 59 gives the primary catalog a distinct SleepyFoxPrimary name, keeps the bundle and registrations, checks source and exported artwork in CI and adds native source inspection. iOS chooses the displayed identity. This is a targeted upgrade experiment, not proof of an OS cache problem.

## Acceptance matrix

Apply SLEEPY_BUILD_58_IPHONE_ACCEPTANCE.md to 59. For each row record title/body against recipient locale in each supported language, expected vs actual time, count, permitted recipient and child, icon and source. Repeat foreground, background, terminated and in-place upgrades from 56/57/58. Check Lock Screen, Notification Center and paired Watch separately with Focus and summary recorded. OS suppression and mirroring affect presentation. All physical rows pending.

- Feeding due via minute scheduler → APNs or browser push. Compare synthetic local feeding separately. Require one per intended installation and no cross-household delivery.
- Predicted sleep preparation → scheduled native local. Check reschedule, cancellation and disabled settings. No standalone wake, diaper or smart-insight push expected.
- Sleep start/end and family message → separate remote tests per channel. Check sender exclusion and disabled preferences, other devices and paired registrations.
- Diagnostic test → controlled local, APNs and Web Push comparisons only where offered. Match channel and short ID with full synthetic receipt. Use only explicitly designated accounts and devices.
- Live Activity and Dynamic Island → start, update and end timer, check widget artwork separately. Watch mirrors OS identity. No dedicated Android or watch target.

## Production gap and approval boundary

Live v15 still sends English, family-message v12 and sleep-notify v14 predate recipient localization. send-push v18 retired, send-native-push v12 broad self-test must not be used. Lab absent. No deployment authorized. Native icon experiment works independently.

After separate approval, snapshot current versions and grants, verify prerequisites per SLEEPY_BUILD_58_ROLLOUT.md, apply only supabase/proposed/20261224120000_notification_languages.sql, 20261224121000_notification_delivery.sql and 20261224122000_notification_lab.sql in order. Check grants and isolation. Deploy send-native-push retirement, family-message, sleep-notify, check-feeding-reminders then notification-lab with restricted metadata, NOTIFICATION_LAB_USERS and short NOTIFICATION_LAB_UNTIL. Verify denied access first, then designated synthetic probes only. Monitor duplicate claims, invalid registrations and errors. No cron or Plus changes. On failure close lab, disable its allowlist and roll affected senders back to saved revisions in reverse order, retaining claims and additive schema. Keep unsafe test route closed. Legacy senders lose locale and dedup guarantees. Never replay prior events. No change here establishes a physical device match.
