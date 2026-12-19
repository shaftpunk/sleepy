# Sleepy 1.0 · final App Store submission content (build 54)

For owner approval. Enter in App Store Connect only after approval; do not submit for review without explicit authorisation. Norway only, iPhone only, manual release.

Supersedes the draft fields in [store-submission.md](store-submission.md) and the screenshot sizes in [app-store-package.md](app-store-package.md).

## Feature accuracy (checked against build 54 code)

Gates come from `src/entitlements/features.json`. Global enforcement is **off** today, so everyone currently has every feature. The descriptions below mark Plus features explicitly. That stays accurate when paid access is switched on, and is required by Guidelines 2.3.2 and 3.1.2.

| Free | Sleepy Plus |
|---|---|
| Sleep, feeding and diaper logging, sleep timer, adding times afterwards | Next-sleep estimate and the day's sleep plan on Home (`advanced_analysis`) |
| Log for recent days, weekly sleep rhythm (7 days) | Full history and longer rhythm (`full_history`) |
| Notifications, basic Live Activity | Smart insights and estimate reminders (`smart_insights`), smart Live Activity |
| Export of the raw sleep log, privacy requests, account deletion | Sharing with family members and invitations (`family`) |
| | Sound monitoring during sleep (`sound_monitoring`, `sound_activity`) |

Not in the release: research pilot (off; its data was deleted), Live Activity diagnostics (`live_activity_diagnostics=false`), purchase test panel (`VITE_ENABLE_PURCHASE_TEST_PANEL` not set). Family "messages" send a fixed push notification only; no text is stored.

## App information

| Field | Norsk (primary) | English |
|---|---|---|
| Name (30) | Sleepy – babysøvn | Sleepy – Baby Sleep |
| Subtitle (30) | Søvn, mat og bleier i én logg | Sleep, feeds and diapers |
| Primary category | Lifestyle | |
| Secondary category | (none) | |
| Age rating | 4+ expected (see questionnaire below) | |
| Privacy policy URL | https://sleepy-vert-ten.vercel.app/privacy#nb | https://sleepy-vert-ten.vercel.app/privacy#en |
| Support URL | https://sleepy-vert-ten.vercel.app/support#nb | https://sleepy-vert-ten.vercel.app/support#en |
| Marketing URL | (optional, leave empty) | |
| Copyright | 2026 Strande Consulting | |
| Contact email (Support URL page) | sleepyapp@outlook.com | |
| Price | Free with in-app subscriptions | |
| Availability | Norway only | |
| Content rights | Does not use third-party content | |

Name availability is checked by App Store Connect on entry. If taken, use "Sleepy: Babysøvn og logg" / "Sleepy: Baby Sleep Log".

### Promotional text

- **NO:** Når sov barnet sist? Se dagens søvn, måltider og bleieskift med ett blikk.
- **EN:** When did your baby last sleep? See today's sleep, feeds and diaper changes at a glance.

### Description · Norsk

Sleepy er en enkel logg for søvn, måltider og bleieskift. Start søvn med ett trykk, eller legg inn tidspunktet etterpå. Hjem viser dagens søvn på en klokke, og Logg viser alt som har skjedd.

Gratis:
• Registrer søvn, mating og bleieskift
• Søvntimer og Live Activity på låseskjermen
• Logg og søvnrytme for den siste uken
• Varsler
• Eksport av søvnloggen

Med Sleepy Plus (valgfritt abonnement):
• Anslag for neste søvn og dagens søvnplan
• Smart innsikt og påminnelser
• Del loggen med familien og inviter andre omsorgspersoner
• Lydovervåking mens barnet sover (lyden analyseres på enheten og tas ikke opp)
• Full historikk

Anslagene er veiledende og bygger på tidligere registreringer. Følg barnets signaler. Sleepy er laget for voksne og erstatter ikke tilsyn eller medisinske råd.

Sleepy Plus koster 29 kr per måned eller 249 kr per år og fornyes automatisk til du sier opp senest 24 timer før perioden utløper. Administrer abonnementet i innstillingene for Apple-kontoen.

Bruksvilkår: https://sleepy-vert-ten.vercel.app/terms#nb
Personvern: https://sleepy-vert-ten.vercel.app/privacy#nb

### Description · English

Sleepy is a simple log for sleep, feeds and diaper changes. Start sleep with one tap, or add the time afterwards. Home shows today's sleep on a clock, and Log shows everything that has happened.

Free:
• Log sleep, feeds and diaper changes
• Sleep timer and a Live Activity on the Lock Screen
• Log and sleep rhythm for the past week
• Notifications
• Export of the sleep log

With Sleepy Plus (optional subscription):
• Next-sleep estimate and today's sleep plan
• Smart insights and reminders
• Share the log with family and invite other caregivers
• Sound monitoring while your baby sleeps (sound is analysed on the device and not recorded)
• Full history

Estimates are a guide based on earlier entries. Follow your child's cues. Sleepy is for adults and does not replace supervision or medical advice.

Sleepy Plus costs NOK 29 per month or NOK 249 per year and renews automatically unless cancelled at least 24 hours before the period ends. Manage it in your Apple Account settings.

Terms of use: https://sleepy-vert-ten.vercel.app/terms#en
Privacy: https://sleepy-vert-ten.vercel.app/privacy#en

### Keywords (100 characters each, comma-separated, no spaces)

- **NO:** baby,søvnlogg,dupp,lur,amming,mating,bleieskift,foreldre,døgnrytme,søvnplan,spedbarn
- **EN:** baby,nap,tracker,feeding,diaper,routine,parents,bedtime,nursing,newborn,infant,schedule

## Screenshots (iPhone, Dynamic Island medium, 1206 × 2622)

Files in `store-assets/build-54/`: JPEG, RGB without alpha, exactly 1206 × 2622. Real build 54 UI with synthetic data (fictional child "Emma") at documented prices.

| # | Norsk | English | Shows |
|---|---|---|---|
| 1 | no-1-home.jpg | en-1-home.jpg | Home clock, quick actions, recent activity |
| 2 | no-2-sleeping.jpg | en-2-sleeping.jpg | Sleep timer running |
| 3 | no-3-log.jpg | en-3-log.jpg | Log |
| 4 | no-4-rhythm.jpg | en-4-rhythm.jpg | Weekly sleep rhythm (free) |
| 5 | no-5-plus.jpg | en-5-plus.jpg | Sleepy Plus offer with prices and renewal terms |

Apple marks this category as required. The page also says Face ID (large) screenshots (1284 × 2778) are "required if … Dynamic Island (large) aren't provided". If App Store Connect asks for that set on upload, generate it from the same screens (Claude, about 15 minutes). No iPad set: build 54 is iPhone only.

## Subscriptions (group "Sleepy Plus")

| Field | sleepy_plus_monthly | sleepy_plus_yearly |
|---|---|---|
| Duration | 1 month | 1 year |
| Price (Norway) | NOK 29 | NOK 249 |
| Display name NO / EN | Sleepy Plus månedlig / Sleepy Plus Monthly | Sleepy Plus årlig / Sleepy Plus Annual |
| Description NO (55) | Søvnplan, innsikt, deling og lydovervåking | Søvnplan, innsikt, deling og lydovervåking |
| Description EN (55) | Sleep plan, insights, sharing and sound monitoring | Sleep plan, insights, sharing and sound monitoring |
| Review screenshot | store-assets/build-54/review/sleepy_plus_monthly-review.jpg | store-assets/build-54/review/sleepy_plus_yearly-review.jpg |
| Group display name NO / EN | Sleepy Plus | Sleepy Plus |

Review notes for each subscription (EN):

> Sleepy Plus unlocks the next-sleep estimate and daily sleep plan, smart insights and reminders, sharing the log with family members, sound monitoring during sleep and full history. Logging, the past week's log and rhythm, notifications and export stay free. Purchase: Settings → Sleepy Plus → Monthly or Annual. Restore: same screen → Restore purchases. Access is per household and follows the verified App Store transaction. Auto-renewal terms, Terms of Use and Privacy links are shown on the purchase screen.

Submit both subscriptions with the app version (first subscriptions must be submitted together with a new app version).

## App Review information

**Sign-in required:** yes. **Demo account:** a dedicated synthetic account, created before submission (below). Enter its email and password in App Review Information, not in notes.

**Contact:** first and last name, phone number, email **sleepyapp@outlook.com** (App Store Connect fields; not published).

**Notes for review (EN):**

> Sleepy is a baby sleep, feeding and diaper log for adults.
>
> 1. Sign in with the demo account (email and password). The household "Demo" has a fictional child (Emma) with two weeks of sample entries.
> 2. Home: tap Sleep to start the timer and Wake up to stop it. Diaper and Feed add entries. Log lists all entries; tap one to edit.
> 3. Log → Sleep insights shows the weekly rhythm.
> 4. Sleepy Plus: Settings → Sleepy Plus. Choose Monthly or Annual and complete the sandbox purchase. Plus features unlock for this household (sleep plan on Home, insights, family sharing in Settings → Baby & family, sound monitoring in Settings → Notifications). Restore purchases is on the same screen. The auto-renewal terms and the Terms and Privacy links are under the buttons.
> 5. Adding a child (Settings → Baby & family → New child) asks the adult to confirm they are an adult with parental responsibility (or authorised by a guardian) and to give explicit consent to storing the child's log.
> 6. Account deletion: Settings → Account → Request account deletion → confirm. The request is tied to the signed-in account (Sign in with Apple accounts re-authenticate with Apple). We complete deletion within 30 days and confirm by email; no further steps are needed. Please do not delete the demo account; if you need to test deletion, create a new account from the sign-in screen.
> 7. Microphone access is optional and only used for sound monitoring that the user starts. Audio is analysed on the device and never recorded or uploaded. Notifications are optional.
>
> The app is iPhone only and available in Norway. Health-related wording is guidance only; the app gives no medical advice.

### Demo account setup (before submission, with approval)

1. Owner creates the account in build 54 with email sign-in (a dedicated mailbox alias you control; not your personal address), a household "Demo family" and a fictional child.
2. Claude adds about 14 days of synthetic sleep, feed and diaper entries to that household only (production write; needs approval).
3. For the review period: household enforcement override **and** sandbox approval for that household only (production write; needs approval), so the reviewer's sandbox purchase unlocks Plus. Max 30 days; remove after the review.
4. Owner signs in once on a device to confirm, then signs out.

## App Privacy questionnaire

Data collection: **Yes**. Tracking: **No** (no tracking SDKs, no data shared with data brokers, no advertising). All types below: **linked to the user**, **not used for tracking**, purpose **App Functionality** only.

| Apple data type | Collected | What it covers |
|---|---|---|
| Contact Info → Name | Yes | Display name (optional), Sign in with Apple name if shared |
| Contact Info → Email Address | Yes | Account sign-in |
| Health & Fitness → Health | Yes | Child's sleep, feeding and diaper log (declared as a precaution) |
| User Content → Other User Content | Yes | Notes on entries, household and child names |
| Identifiers → User ID | Yes | Account ID |
| Identifiers → Device ID | Yes | Push notification tokens |
| Purchases → Purchase History | Yes | Sleepy Plus subscription status (via RevenueCat) |
| Other Data → Other Data Types | Yes | Child's date of birth; sound-level events during sleep (time and loudness only, no audio) |
| Audio Data | **No** | Sound is analysed on the device; no recordings are sent |
| Location, Contacts, Financial Info, Browsing History, Search History, Usage Data, Diagnostics, Sensitive Info, Fitness, Photos/Videos, Gameplay, Customer Support, Other Usage | No | |

No analytics or crash-reporting SDK is in the app (checked: dependencies are Capacitor, Sign in with Apple, push notifications, RevenueCat and Supabase only).

## Age rating questionnaire (expected 4+)

All content descriptors (violence, sexual content, profanity, horror, alcohol/tobacco/drugs, gambling, contests): **None**. Medical or treatment information: **None** (guidance only, with an in-app disclaimer). Unrestricted web access: **No**. User-generated content shared publicly: **No** (notes are visible only to invited household members). Messaging or chat: **No** (family notifications are fixed texts). Advertising: **No**. Parental controls: **No**. Age assurance: **No**. Made for Kids: **No**. If a question asks about health or wellness topics, answer **Yes**, infrequent/mild. Accept the computed rating.

## Compliance declarations

| Item | Answer |
|---|---|
| Export compliance | Answered in the binary: `ITSAppUsesNonExemptEncryption = NO` (system TLS and a SHA-256 nonce for Sign in with Apple only) |
| EU DSA trader status | Not needed: Norway only |
| Content rights | No third-party content |
| Advertising identifier (IDFA) | Not used |
| Sign in with Apple | Offered alongside email sign-in (4.8 satisfied) |
| Account deletion | In the app (5.1.1(v)) |
| Kids category | No |

## Legal pages for approval

Drafts in `docs/legal-pages-v1/` (privacy.html, terms.html, support.html). They are not served. On approval, Claude:

1. (company details filled 19 December 2026);
2. copies the files to `public/legal/`;
3. pushes `main`, which deploys to Vercel production;
4. checks `/privacy`, `/terms` and `/support` in both languages.

Text source: [legal-texts-v1.md](legal-texts-v1.md).

## Build 54 physical acceptance checklist (about 30 minutes)

Use the owner's test household with a 2-hour sandbox approval, as for build 53.

1. Install build 54 from TestFlight. The app opens on Home after sign-in; existing data is unchanged.
2. A one-time "Consent for your child's log" card appears on Home. "Not now" hides it; give consent the next time. The card does not return afterwards.
3. Settings → Baby & family → New child: the button stays disabled until all three items are completed. Create the child, then delete it again via privacy requests or keep it as test data.
4. Settings → Sleepy Plus: monthly 29 kr and annual 249 kr shown, the renewal line under the buttons, Privacy and Terms links open.
5. Buy **annual** in the sandbox. Plus activates within a minute; the purchase buttons disappear.
6. Switch to another household (if available): no Plus there.
7. Airplane mode, force quit, reopen: Plus stays available offline.
8. Cancel the sandbox subscription in Settings → Apple Account → Subscriptions. After the sandbox period expires (minutes), the app returns to Free after Refresh.
9. Settings → Account → Request account deletion → Cancel (do not confirm on the owner account). The confirmation dialog shows the permanent-deletion warning.
10. iPad (if available): the app runs in iPhone compatibility mode.
11. Start a sleep: the Live Activity appears on the Lock Screen; stop it.
