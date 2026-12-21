# Build 59 failed device acceptance

Five blue notifications across feeding and sleep. The owner read APNs triggers at 18:35:03 and 15:51:31 UTC December 21 using the installed main bundle’s notification center. The production ledger contained claims at 18:35:02 and 15:51:31 for the same recipient. This rules out Web Push, another app, or old scheduled local requests as the origin of those two entries. It does not identify the OS resource used to draw them. No assumption of caching.

## Why earlier changes were insufficient

- 54 contained the blue Capacitor AppIcon. 55–57 changed the primary artwork, retaining the primary name and obsolete splash assets. 58 removed splash remnants. All had the same notification-owning bundle. Launch assets do not supply notification icons.
- 59 changed both Xcode configurations and compiled primary name to SleepyFoxPrimary. The signed export references the 60x60 base for iPhone and additionally 76x76 for iPad. Only the expected @2x standalone files exist. No alternate icons or notification service/content extension. Minimum OS 15 for the app and 16.2 for the widget. The widget’s fox uses its own resource.
- Browser icons, service workers and provider token cleanup cannot choose the small native glyph. APNs supplies alerts with sound. Switching backend code changed text and routing. No identity override in these payloads.
- The submitted archive is not the installed App Store slice. Verifying its pixels is necessary but insufficient. Apple describes automatic notification scaling at https://developer.apple.com/design/human-interface-guidelines/app-icons/ .

## Content

The app and server both report English. The older-install language migration in src/i18n/detect.ts preserves English where a saved choice is missing. A Norwegian OS alone does not override the app. Change language in Sleepy while online, then verify the lab language field and fresh notification. privateNotification.ts intentionally omits names, free text and details. No explicit private-detail opt-in found. Never infer consent from iOS preview settings. Current feeding text is generic, and sleep start/end share a string.

## Controlled sequence

Keep the same login, build, phone, appearance and Focus. Document Home, Settings and Notification Center icons, iOS version, and any paired Watch routing. After recording source times clear only prior Sleepy alerts. Do not change registrations. Test one action at a time and clear between actions. Record channel, short ID, icon, count, timestamp, language, and visible receipt before tapping. Wait at least five seconds between actions.

1. Local → test (15 seconds), lock phone. Then APNs → delayed test (12 seconds), lock again. Repeat individually for feeding, sleep-start, sleep-end and family. Include native nap preparation. Lab replicas exercise content/transport, not the live scheduler or family fanout. Do not induce real household events.
2. Compare unlocked banner with expanded individual and collapsed group presentations. Repeat after restart with new IDs. A blue local excludes provider routing as a necessary condition. A clean local and blue APNs warrant comparison of remote presentation and delivered trigger before changing assets. A clean individual and blue group implicates grouping. A restart-only improvement suggests transient state but does not prove which cache.
3. Only after sync, no active sleep, confirmed account recovery, no pending writes and separate user agreement, compare same-build clean installation. Reauthorization is needed for a new session/installation. Compare a second fresh device if available. Never prescribe deletion as a general fix. Browser probing needs a separately approved session and endpoint. The original single-session scope was superseded by explicit approval for self-tests across existing production accounts. Web probes require an owned subscription and compatible UI.

## Physical and native results

A new LOCAL alert scheduled on the owner's device in build 59 also displayed the blue placeholder. Native testNotice uses UNTimeIntervalNotificationTrigger, a plain UNMutableNotificationContent and a fresh UUID. The lab authorizes the action and returns synthetic text. There is no provider or remote icon on this path. A remote-only explanation cannot account for this reproduction. Test APNs and local after restart before concluding that the old installation is responsible.

Actions 50886103880 (macOS 15, Xcode 16.4) verified both exported signatures and ran assetutil. The referenced phone Icon Image in 54 was AppIcon-512@2x.png, digest prefix 1F925D5A0. In 59 it was SleepyFoxPrimary.png, digest prefix 3E82070CF, same as the reference UIKit project's actool output and iPhone15,2 / iOS 18 filter. Both had a single Any appearance, a 1024 image and named MultiSized Image entry. The filtered Sleepy index digest prefix 6236D88E9 matches the signed index. The old index and the control both use AppIcon and share index digest prefix 8E49D581F despite different artwork. Index equality alone cannot establish identity. The widget has no app-icon entry. The unfiltered reference includes an iPad rendition, while the phone-only archive does not. This compares compiled resources and plist references, not the user’s installed Apple slice or a running reference app. Cross-Xcode sips BMP exports were not byte-identical.

## Lab scope

The first test used one approved session and device. After a separate request, 15 existing accounts received temporary self-only access. No test fanout, custom message, household selector or automatic send. Each remote action verifies ownership of one production installation or endpoint. Lab feeding is a synthetic same-channel comparison, never a forced cron or change to feeding history. The app may show stale metadata until session refresh. The server deadline is 2026-12-21 20:55:09 UTC regardless of UI visibility. Local cleanup is scheduled for the exact temporary metadata marker and expiring settings. If the workstation is unavailable at expiry verify cleanup separately. Revoke early by removing the lab deadline. No App Store submission, new icon or binary.

## Verification addendum

Actions 50886948497 passed. Decoded RGB differences were zero for both 120 and 152 pixel files in all three comparisons (control, filtered reference, filtered Sleepy). Different BMP file bytes were not differences in pixel colors. The filtered master matched the signed master. No native artwork was changed.

After a phone restart the registration RPC returned HTTP 409 repeatedly. PostgreSQL logged duplicate key violations on native_push_tokens_address_key. The same APNs address was presented under a different local installation ID. The cause of the ID change is unknown. This is separate from the LOCAL icon defect. After explicit approval and isolated regression the deployment used only supabase/proposed/20261224123000_native_push_rebind.sql from 9e3c5e3. The prior production body matched the original native registration migration and a function-only rollback was saved. No schema reset, dispatch, or global cleanup. Anonymous execution remains denied. The first subsequent HTTP 200 at 20:08:57 UTC coincided with one superseded disabled identity, one refreshed registration and two active registrations overall. A prior installation cannot reclaim the token via late writes. To revert the RPC if necessary restore only the saved function definition in a transaction, retaining active rows, tombstones and pairings.

Clean 9e3c5e3 passed 645 tests with zero skips, both Vite builds, TypeScript, ESLint, Deno and source icon checks. There is no new TestFlight build. The original physical acceptance failure stays open.
