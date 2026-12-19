# Sleepy minimum viable App Store launch plan (19 December 2026)

Proportionate, risk-based reassessment of every open item from the release handover, the physical checklist, the privacy workstream, the legal briefing, the DPIA and the store drafts. Companion documents: [privacy-compliance-pack.md](privacy-compliance-pack.md), [legal-texts-v1.md](legal-texts-v1.md), [app-store-package.md](app-store-package.md).

**Requirement type:** LEGAL (GDPR, Norwegian law) · APPLE (guidelines or App Store Connect) · RELIABILITY (essential product function) · INTERNAL (our own recommendation) · BEST (optional practice).

## Verdict

- **Build 53 is not sufficient for submission.** Three small binary changes are needed (P0-1 to P0-3). They fit in **one final release candidate (build 54)**, with no new features.
- Everything else is configuration, documents, App Store Connect entries and short drills.
- Shortest path: about **2–3 working days of active work**, plus Apple review (typically 1–3 days).

## P0: must be done before submission or paid launch

| # | Item | Type | Why it blocks | Who | Active time |
|---|---|---|---|---|---|
| P0-1 | **Explicit consent at child creation** (statement v2) and a one-time prompt for existing children | LEGAL | The care log may be health data (CJEU C-184/20 reads Art. 9 broadly). Processing it needs an Art. 9 condition; explicit guardian consent is the only practical one. Without it, the core data processing has no safe legal basis. (Alternative: decide it is not health data; see decision A.) | Claude (code, migration), you (approve) | Claude 4–6 h |
| P0-2 | **Deletion text states a deadline** ("within 30 days") instead of "we will contact you to verify identity and explain the timeline" | APPLE | 5.1.1(v): deletion must be offered in the app; Apple expects users to be told the timing and not be sent to another channel to complete it. In-app requests are already authenticated | Claude | 15 min |
| P0-3 | **Automatic-renewal line under the purchase buttons** (NO/EN) | APPLE (Schedule 2 and 3.1.2(c), frequent rejection reason) + LEGAL (consumer information) | Price and period are shown, but renewal is not. Low cost; removes a common rejection cause | Claude | 15 min |
| P0-4 | Publish the approved privacy policy and terms (replace the "pending approval" pages; web deploy) | APPLE 5.1.1(i), Schedule 2; LEGAL Art. 13 | The current pages say "pending approval" and do not describe the processing | You approve texts; Claude deploys | You 1–2 h review; Claude 30 min |
| P0-5 | App Store Connect: App Privacy answers, age rating, category, screenshots, descriptions, URLs, availability, subscription metadata and review screenshots | APPLE | Mandatory fields | You (enter), Claude (texts ready in app-store-package.md) | You 2–3 h |
| P0-6 | Review demo account with synthetic household, plus enforcement and sandbox approval for the review household during review | APPLE 2.1 | Reviewers need a login, and sandbox purchases must unlock Plus for them | Claude (SQL, after approval), you (account creation in the app) | 30 min each |
| P0-7 | Paid Applications Agreement, banking and tax forms active | APPLE | Required to sell subscriptions | You (verify) | 15 min |
| P0-8 | Accept the Supabase, Vercel and RevenueCat DPAs and save copies | LEGAL Art. 28 | Written processor terms are mandatory | You | 30 min |
| P0-9 | Access review after incident 1 (Supabase members and access tokens; rotate if anything is unknown) | Security (LEGAL Art. 32) | An unexplained production change can mean exposed credentials | You | 15–30 min |
| P0-10 | Account deletion drill on the isolated project (one synthetic account) | RELIABILITY + LEGAL Art. 17 | Deletion is completed manually; it must work before real users can ask | Claude | 1 h |
| P0-11 | One backup restore drill (restore to a new, private project; verify; delete it) | RELIABILITY (user-directed) + LEGAL Art. 32(1)(d) | Recovery has never been proven | You start the restore (dashboard, small cost); Claude verifies counts only | You 30 min, Claude 30 min, wait about 30–60 min |
| P0-12 | Final release candidate build 54: P0-1 to P0-3 plus two no-risk config lines (`ITSAppUsesNonExemptEncryption = NO`; iPhone-only if decision B) | APPLE | Carries the binary changes | Claude (after approval) | 1 h plus about 25 min CI |
| P0-13 | Minimum subscription acceptance on build 54 (matrix below) | RELIABILITY | Annual product and cancellation are not yet seen on a device | You (device), Claude (database checks) | You 45 min |
| P0-14 | **Paid launch only:** activate global enforcement after approval, and decide what existing tester households keep | RELIABILITY / business | Without enforcement every household has Plus for free | You decide; Claude runs approved SQL | 30 min |

## P1: within a few weeks after launch

| Item | Type | Why not P0 |
|---|---|---|
| Narrow legal consultation (one question: one guardian's consent when another guardian objects) | INTERNAL | A documented practical rule exists (compliance pack section 2) |
| Ask Skatteetaten (free) how App Store proceeds count toward the NOK 50,000 VAT registration threshold | LEGAL (only once the threshold approaches) | No VAT duty before the threshold is reached |
| Bookkeeping: keep Apple's monthly financial reports and payouts as documentation for 5 years | LEGAL (bokføringsloven) | Starts with the first payout (about one month after the first sale) |
| Audit trigger on plus_gate and compatibility switches | INTERNAL | The change-control rule covers it manually now |
| Subscription evidence 12-month review; webhook metadata clean-up | INTERNAL | Small volumes |
| Remaining physical checklist rows (owner succession, invitations, minimum-version hold, widgets) | RELIABILITY | Covered by automated tests; not on the critical purchase path |
| Localised microphone permission text (Norwegian) | BEST | English text is accepted by Apple |

## P2: optional or later

Custom domain, dedicated mailboxes, PITR, monitoring tools, the web push clean-up fix and device purge, the 24-month inactivity review, app preview videos, marketing, EU storefronts (these need DSA trader details), iPad layout and screenshots, self-service full export.

## Not required (checked)

- **Lawyer or accountant as an approval step:** not required. One narrow legal question is optional (P1).
- **Custom domain or dedicated mailbox:** not required. The existing contact address and vercel.app URLs are valid.
- **Prior consultation with Datatilsynet:** not required. Residual risk is low to medium (DPIA, compliance pack section 7).
- **DSA trader status:** not required for a Norway-only launch.
- **PITR:** not required.

## Production safety review

- **Retention job:** keep it active. It only removes entries users deleted more than 30 days ago, expired or used invitations, and closed cases older than 12 months, exactly as the policy states. Recovery is unaffected: backups still hold the previous 7 days, and the first run (Monday 03:15 UTC) is audited per category. It can be paused per category or unscheduled in one statement.
- **Global enforcement:** stays off until P0-14 is approved.
- **Contact:** use the existing published contact address and the registered business address; this supersedes privacy decision 1 (domain and mailbox become P2).

## Minimum subscription acceptance matrix

| Scenario | Evidence already | Still needed (build 54, approved test household) |
|---|---|---|
| New monthly | Physical, build 53 (19 Dec) | — |
| Annual | Automated only | **Buy yearly once** (5 min) |
| Automatic activation | Physical, build 53 | — |
| Restore | Physical, build 53 | — |
| Renewal | Automated; sandbox renewal due 21:48 UTC tonight | Read-only database check tonight (Claude) |
| Cancellation and expiry | Automated; expiry seen in production (Nov sandbox row) | **Cancel the sandbox subscription, confirm Free after expiry** (sandbox periods are short; 10 min plus waiting) |
| Revocation and refund | Automated (apply with revoked access; webhook tests) | — (sandbox refunds are hard to trigger; automated evidence is sufficient) |
| Household isolation | Automated (DB tests); physical household switching not confirmed | **Switch to another household: no Plus** (5 min) |
| Free and Plus access | Automated and browser checks; physical Free→Plus | — |
| Offline | Automated; not physical | **Airplane mode cold start keeps Plus, then ends at the approval or 24 h** (5 min) |
| Duplicate purchase | Automated; buttons hidden when Plus | Glance during the annual test (1 min) |

## Shortest-path execution plan

| Step | Task | Who | Active | Waiting | Parallel with |
|---|---|---|---|---|---|
| 1 | Decisions A–C below | You | 10 min | — | — |
| 2 | Review and approve legal texts (legal-texts-v1.md) | You | 1–2 h | — | 3, 4, 5 |
| 3 | Build 54 code: P0-1 to P0-3 (+ config), tests, migration rehearsal on isolated | Claude | 5–7 h | — | 2, 5 |
| 4 | Account deletion drill (isolated) | Claude | 1 h | — | 2, 3 |
| 5 | DPAs, Paid Apps/banking/tax check, access review (incident 1) | You | 1 h | — | 2, 3 |
| 6 | Approve and deploy: migration, web (legal pages + client), build 54 upload | Claude after your approval | 1 h | CI about 25 min, Apple processing about 15–30 min | — |
| 7 | Restore drill | You + Claude | 1 h | 30–60 min | 8 |
| 8 | Subscription matrix on build 54 (test household, 2-hour sandbox approval) | You + Claude | 45 min | — | 7 |
| 9 | Screenshots (demo account, NO and EN), App Store Connect fields, review account setup | You + Claude | 3 h | — | 7, 8 |
| 10 | Submit for review (manual release) | You | 15 min | Apple 1–3 days | — |
| 11 | On approval: activate enforcement (approved SQL), release | You + Claude | 30 min | — | — |

**Total:** Claude about 9–11 h, you about 8–10 h; elapsed about 3 working days plus Apple review.

## Decisions (made 19 Dec 2026)

- **A. Health data:** precautionary explicit guardian consent at child creation, plus a one-time non-blocking prompt for existing children (build 54 + small migration).
- **B. Devices:** iPhone only for version 1.0 (build 54 sets `TARGETED_DEVICE_FAMILY = 1`); no iPad screenshots.
- **C. Availability:** Norway only at launch; no DSA trader declaration.
- **Contact:** existing published contact address and registered business address (supersedes privacy decision 1).

**Final release candidate (build 54) scope, nothing else:** consent statement v2 and existing-children prompt (with migration), deletion deadline text, automatic-renewal line, iPhone-only, `ITSAppUsesNonExemptEncryption = NO`. Creating it requires separate approval.

## Readiness (revised)

| | Before | Now (documents prepared) | After P0 |
|---|---|---|---|
| Public launch | 60% | 70% | ready to submit |
| Paid launch | 50% | 60% | ready after enforcement approval |

**Public: NO-GO until P0-1 to P0-13 are done. Paid: NO-GO until P0-14 is approved.**
