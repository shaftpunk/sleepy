# Sleepy – Real-device test checklist (performance changes)

**Status: not yet performed.** Nothing in this list has been run on a real device. Mark each line only after it has actually been done.

**Use for:** the first TestFlight build that contains the performance changes (build 57 or later), and the web deploy of the same code. Build 56 is out of scope.

**Rules:**
- Use test accounts and test households only, with synthetic baby names.
- Don't write names, e-mails or screenshots with personal data into this file. Record only pass/fail, the time and a short note.

## Setup

| | |
|---|---|
| Devices | **A:** iPhone, build under test. **B:** a second iPhone, or the web app in Safari or Chrome. |
| Accounts | **P1:** Plus household owner. **P2:** second member of P1's household. **F1:** Free household owner (enforcement on). |
| Tools | Supabase dashboard (API requests and Realtime reports), a watch with seconds. |
| Before you start | Run `SLEEPY_PRODUCTION_DIAGNOSTICS.sql` once and keep the CSV. Repeat it after the tests to compare. |

**Pass/fail rule:**
- A test **passes** only if every expected result holds.
- Any data loss, duplicate, data from another household, or premium access without a valid subscription is an automatic **fail**, and a **stop** for rollout.

## 1. Single iPhone (A, account P1)

| # | Steps | Expected result | Pass/fail |
|---|---|---|---|
| 1.1 | Cold start the app, open Home. | Home is complete within 3 s on Wi-Fi: active or last sleep, last feed, diaper, prediction card. | |
| 1.2 | Start a sleep. Lock the phone for 1 minute, then unlock. | The timer continues correctly. The Live Activity shows the same start time. No duplicate sleep. | |
| 1.3 | End the sleep from the Live Activity or Lock Screen. Open the app. | The sleep is ended in the app with the same end time. The prediction updates within 5 s. | |
| 1.4 | Send the app to the background for 60+ minutes, then open it. | Home is fresh within 5 s (compare with device B). No error banner. | |
| 1.5 | Edit a sleep from 3 days ago (start −10 min). | Saved once. History, Insights and the prediction reflect it without a manual reload. | |
| 1.6 | Create a 10-minute gap between two sleeps today, answer "back to sleep?", then edit the earlier sleep so the gap becomes 25 minutes. | The question appears for the short gap. After the edit the gap is no longer listed as interrupted sleep. | |
| 1.7 | Register a breast feed (left), then open Home. | The next-side suggestion is "right". The last feed time is correct. | |
| 1.8 | Kill the app, restart, and open Insights, then History. | Same data as before. Insights shows 35 days without errors. | |

## 2. Two devices, same household (A = P1, B = P2)

| # | Steps | Expected result | Pass/fail |
|---|---|---|---|
| 2.1 | Keep Home open on both. Start a sleep on A. | B shows the active sleep within **5 s** without any touch. | |
| 2.2 | End the sleep on B. | A shows it ended within 5 s. A's Live Activity ends. | |
| 2.3 | Both devices edit **different** old sleeps within 10 s of each other. | Both edits survive on both devices. No duplicate rows. | |
| 2.4 | Both devices edit the **same** sleep within 5 s. | The last saved edit wins on both devices. No error loop, no duplicate. | |
| 2.5 | Delete a sleep on A. | It disappears on B within 5 s. It is not shown again after B restarts. | |
| 2.6 | Register a feed on B while A is in the background, then open A. | A shows the feed at once on return (within 5 s). | |
| 2.7 | Answer the interrupted-sleep question on A. | B shows the same answer, and no question, within 5 s. | |

## 3. Offline, background and reconnection (A)

| # | Steps | Expected result | Pass/fail |
|---|---|---|---|
| 3.1 | Airplane mode on. Open the app, start a sleep. | The app shows the offline state. The start is kept locally (existing behaviour). No crash, no repeated error toasts. | |
| 3.2 | Stay offline for 2 minutes, then turn airplane mode off. | Within 10 s the sleep is saved once and appears on B. | |
| 3.3 | While A is offline, end a sleep on B. Bring A back online. | A shows the ended sleep within 10 s of reconnecting. | |
| 3.4 | Toggle Wi-Fi ↔ cellular while Home is open. | Live updates continue. No duplicate events, no second copy of a row. | |
| 3.5 | Background 1 min → foreground; then 10 min; then 60+ min. | Each return shows current data within 5 s. No visible reload flicker after the 1-minute return. | |

## 4. Free and Plus

| # | Steps | Expected result | Pass/fail |
|---|---|---|---|
| 4.1 | Log in as F1 (Free, enforced). | Plus features are locked. Core tracking works. No Plus content flashes on screen. | |
| 4.2 | Purchase Plus with a sandbox account on A. | Plus unlocks on A within 10 s of the purchase confirmation. | |
| 4.3 | On another device of the same household, open the app after 4.2. | Plus is shown on return (immediately), or within 15 min if the device stayed open the whole time. | |
| 4.4 | Restore purchases on a fresh install. | Plus unlocks within 10 s of the restore confirmation. | |
| 4.5 | Let a sandbox subscription expire, with the app open. | Plus features lock at the expiry time. Server-enforced features (sharing invitations, sound) are refused at once. | |
| 4.6 | Log out of P1 and log in as F1 on the same device. | No Plus access, no P1 data or babies, and no P1 Live Activity. | |

## 5. Reminders

| # | Steps | Expected result | Pass/fail |
|---|---|---|---|
| 5.1 | Enable a feeding reminder of 15 min. Register a feed and close the app. | Exactly **one** notification 15–20 min after the feed ends (scheduler interval). | |
| 5.2 | Register a new feed before the reminder fires. | The reminder is for the new feed only. No notification for the old one. | |
| 5.3 | P1 and P2 both have reminders for the same baby. | Each gets exactly one notification. | |
| 5.4 | Keep the app unopened for 24 h with reminders on. | Reminders keep arriving (not disabled for inactivity). | |
| 5.5 | Remove P2 from the household (see 6.1). | P2 receives no further reminders for that baby. | |

## 6. Household access revocation (A = P2 being removed, B = P1 owner)

| # | Steps | Expected result | Pass/fail |
|---|---|---|---|
| 6.1 | A on Home (visible). B removes P2 from the household. | A cannot load any new data for the baby (RLS). Within **6 min** A switches away from the baby, or shows no baby. History, Insights and the question for that baby disappear. | |
| 6.2 | Same, but A is in the background. Bring A back. | On return, within 5 s after the next check, A drops the baby. If the last check was less than 5 min ago, it can take up to 6 min. | |
| 6.3 | A offline, B removes P2, A comes back online. | Data already on screen stays visible while offline (documented limitation). Within 10 s of reconnecting, A drops the baby. | |
| 6.4 | While B removes P2, toggle A's network (Realtime interrupted). | Same as 6.3. No new rows for the baby appear on A after the removal. | |
| 6.5 | B deletes the baby, or transfers it to another household. | Same as 6.1 on A. On B (if it no longer has access), the same as well. | |
| 6.6 | P2 logs out. | All P2 data is gone from A's screens and caches. The next login (any account) shows only that account's data. | |
| 6.7 | Delete the P2 account (Settings). | The app returns to the signed-out state. Nothing of P2 is shown after reopening. | |
| 6.8 | Switch account P2 → F1 without closing the app. | No P2 data, babies, household names or Live Activity appear for F1, even briefly. | |

## 7. Request and load check (optional, Supabase dashboard)

| # | Steps | Expected result | Pass/fail |
|---|---|---|---|
| 7.1 | A on Home, visible and idle for 30 min (single test user). | About 15–25 API requests in that period (measured locally: 31–43 per hour). Before: about 230. | |
| 7.2 | A in the background for 30 min. | 0 API requests from A. | |

Record: date, build number, device model and OS, tester initials, and a note for each fail.
