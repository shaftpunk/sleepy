# Build 55 help center verification • 19 December 2026

## Passed locally

- 16 chapters, ten FAQ answers, 16 distinct in-app views reproduced with an isolated synthetic family. App screens use the actual React components. Offline preview images, official AppIcon and sleeping fox illustration are local WebP files. No customer profiles, codes or transactions. All image assets together are under 0.86 MB. Screenshots use lazy loading.
- 128 chapter, size and theme combinations in Chromium at 320, 375, 390 and 430 CSS pixels. No document overflow or runtime errors. Visual review included desktop and mobile light/dark screens and the screenshot set.
- Checked 107 link occurrences through unique targets, 16 direct chapter reloads, mobile contents, previous and next, search, matching FAQ expansion, no results, clearing and support navigation. Opened the file-based guide from the local support link, refreshed a deep link, searched for restore and decoded all 21 image elements.
- axe-core WCAG A/AA checks at 390 pixels across all chapters in both color modes reported zero violations. Automated checks do not certify full accessibility. Manual VoiceOver and large Dynamic Type checks remain.
- 17-page PDF including contents and 16 chapter pages. Checked all 16 internal contents destinations, text extraction, rendered page thumbnails and sample pages. No external image links in the PDF.
- Signed-out GETs to /privacy, /terms and /support returned 200. Compared whitespace-normalized page content with af44fca. All matched before adding the preview-only support links.

## Evidence and qualifications

- Source navigation, controls and translations checked in App.tsx, pages/Auth, Onboarding, Home, Settings, History, About and SleepInsights, i18n/en.ts and the corresponding feature components. Authentication, deletion, invitations, microphone and StoreKit transactions were not executed against production.
- The clock model uses 8 hours before and 4 after now. Only the Rhythm view is described as a full day. No public probability-band control, standalone Sleep Wave, advanced export or enroll-yourself pilot is promised. In-app history statistics and personal estimates are distinct. Access follows the registry, household state and device eligibility. No live flag, App Store or signed iPhone parity claim.
- Sound evidence includes src/sound/cloudAvailability.ts, SoundMonitorPanel, nativeSoundMonitoring.ts and ios/App/App/SleepySoundMeter.swift. Capture of new derived events is disabled in this source. The privacy page describes saved timestamps and levels with 90-day deletion. Clarify the distinction between historical metadata and new local-only monitoring with the policy owner. No policy text was changed.
- Family roles and child consent were checked against the membership and guardian migrations. The guide avoids claiming an in-app role editor or removal action that could not be verified. A household invitation is not legal authority.
- Apple reference checks used https://support.apple.com/en-us/118428 and https://support.apple.com/guide/iphone/change-notification-settings-iph7c3d96bab/ios for system controls. OS labels vary by version.
- No public deployment or review submission. Vercel behavior and real iPhone permissions, notifications, Live Activities, billing and assistive technology need final device or hosting verification.