# Sleepy App Store submission package (minimum complete)

Reuses [store-submission.md](store-submission.md) for the descriptions and keywords (Norwegian and English, already drafted). Requirements checked against Apple's current App Review Guidelines, screenshot specifications and DSA help pages (19 Dec 2026). **M** = mandatory, **O** = optional.

## App information

| Field | Value | M/O |
|---|---|---|
| Name | Sleepy (existing App Store Connect record, bundle `no.strandeconsulting.sleepy`) | M |
| Subtitle | NO: "Søvn og stell i hverdagen" · EN: "Sleep and daily care" | O (recommended) |
| Primary language | Norwegian Bokmål; add English (U.K. or U.S.) localisation | M (one) |
| Category | Primary **Lifestyle**; secondary Health & Fitness (optional). Not the Kids category: the app is for adults | M (primary) |
| Description, keywords, promotional text | From store-submission.md (NO and EN). Add one line to each description: NO "Sleepy Plus er et valgfritt abonnement som fornyes automatisk. Bruksvilkår: https://sleepy-vert-ten.vercel.app/terms" · EN "Sleepy Plus is an optional auto-renewing subscription. Terms of Use: https://sleepy-vert-ten.vercel.app/terms" | Description and keywords M; promo text O |
| Privacy policy URL | https://sleepy-vert-ten.vercel.app/privacy | **M** (Guideline 5.1.1(i)) |
| Support URL | https://sleepy-vert-ten.vercel.app/support | **M** |
| Marketing URL | — | O |
| Terms of Use (EULA) | Link in the description (above) to the custom terms, which reference Apple's standard EULA; or leave Apple's standard EULA and still link the terms. Must be reachable in the app (already: Plus page links) | **M for subscriptions** (Schedule 2) |
| Copyright | "2026 Strande Consulting" | M |
| Age rating | Complete the questionnaire: no violence, sexual content, gambling, horror; no unrestricted web access; no user-to-user public messaging (family alerts are fixed text within a private household); "Medical or treatment information": **none** (general guidance only, with disclaimer). Expected result: lowest rating (4+). Do not mark "Made for Kids" | M |
| Pricing and availability | App free. **Availability: Norway** at launch (see DSA below). Release: manual release after approval | M |
| App Privacy | Answers in [privacy-compliance-pack.md](privacy-compliance-pack.md) section 11 | **M** |
| Export compliance | Verified for build 54: networking uses only iOS system TLS (Supabase, RevenueCat, Sign in with Apple); the only cryptographic call in app code is a SHA-256 hash of the Sign in with Apple nonce (authentication, exempt); no custom or bundled cryptography. Build 54 declares `ITSAppUsesNonExemptEncryption = NO`, so App Store Connect no longer asks per build. No export documentation needed | Done in build 54 |
| EU DSA trader status | **Decision C: Norway only at launch.** No trader declaration is needed, because no EU storefront is selected (Apple asks only when one is). In Pricing and Availability select **Norway only**. If EU countries are added later, declare trader status first (address, phone and email are then shown publicly) | Not needed for launch |
| Content rights | No third-party content | M (declaration) |

## Screenshots (mandatory sets)

| Device class | Size | Count | Needed? |
|---|---|---|---|
| iPhone, Dynamic Island (medium display) | 1206 × 2622 portrait. Apple: "At least one screenshot for iPhone with Dynamic Island (medium display)". Final set: store-assets/build-54 (see app-store-submission-v1.md) | 5 per language | **M** |
| iPad 13-inch | 2064 × 2752 portrait | min 1 | **Not needed:** version 1.0 is iPhone only (decision B, build 54) |

Suggested set (both languages, synthetic demo household): Home with active sleep timer, Log, Insights (Free), Family roles, Sleepy Plus page. Capture on an iPhone 16/17 Pro Max class device or simulator with the demo account. No app preview video (O).

## Subscription metadata (Sleepy Plus group)

| Item | Value | M/O |
|---|---|---|
| Group | Sleepy Plus; display name NO "Sleepy Plus" / EN "Sleepy Plus" | M |
| Products | `sleepy_plus_monthly` (1 month, NOK 29), `sleepy_plus_yearly` (1 year, NOK 249); same level? Yearly level 1, monthly level 2 (upgrade path) | M |
| Display name / description per locale | NO "Sleepy Plus månedlig" / "Personlige søvnanslag, lengre historikk og familievarsler for husstanden." EN "Sleepy Plus monthly" / "Personal sleep estimates, longer history and family alerts for your household." (yearly analogous) | M |
| Review screenshot | One screenshot of the Plus page showing the price buttons (each product) | **M** |
| Review notes | "Purchases apply to the reviewer's household. The review household is enabled for sandbox test access, so a sandbox purchase unlocks Plus." | O (strongly recommended) |
| First submission | Attach both subscriptions to the app version in the same submission (first subscriptions must be submitted with a binary) | **M** |
| Paid Applications Agreement, banking, tax forms | Active in App Store Connect (sandbox purchases already work, which suggests the agreement is active; verify banking and tax are complete) | **M** before selling |

## Review account and instructions

- **Demo account (M, Guideline 2.1):** a dedicated synthetic account (email sign-in) with a synthetic household, a fictional child and about 2 weeks of sample entries. No real family data. Provide email and password in App Review Information.
- **Purchases during review:** the reviewer buys in Apple's sandbox. Production gives sandbox purchases Plus only in an approved test household, so the review household needs **household enforcement plus a sandbox approval** for the review period (max 30 days; renew if review takes longer). Otherwise the reviewer sees "Sandbox purchases do not unlock Plus" and may reject under 2.1 or 3.1.1.
- **Instructions (EN):** reuse store-submission.md "Reviewer instructions" steps 1–4, and add:
  - "Account deletion: Settings → Account → Request account deletion → confirm. The request is tied to the signed-in account (Sign in with Apple accounts re-authenticate with Apple). We complete deletion within 30 days and confirm by email; no further steps are needed from the user."
  - "Adding a child asks the adult to confirm they are an adult with parental responsibility (or authorized by a guardian) and to give explicit consent to storing the child's care log. Families created before this version see a one-time, dismissible consent request on Home; the app is fully usable either way."
  - "Sleepy Plus: the auto-renewal terms are shown under the purchase buttons; Terms and Privacy links are on the same screen."
- **Device:** iPhone only (build 54 sets the device family to iPhone). Apple may still review on iPad in compatibility mode; no iPad screenshots are required.

## Release build

**Build 54 (final release candidate)**, once approved and uploaded, attached to version 1.0. Build 53 is not submitted. Build 54 contains only:

1. Explicit guardian consent when a child is added (statement `consent-v1`), and a one-time, non-blocking prompt for existing children. Consent records are private and auditable (who, when, version, authority, source). Withdrawal: request removal of the child's data in Settings → Account; erasing a child or account removes its consent records.
2. Deletion wording: completion within 30 days, confirmation by email; the separate email identity step is removed (runbook updated).
3. Automatic-renewal disclosure under the purchase buttons (NO and EN).
4. iPhone-only device family (app and widget).
5. `ITSAppUsesNonExemptEncryption = NO`.

Requires database migration `20261222100000_guardian_consent` in production **before** build 54 reaches users. The migration is additive: build 53 and the current web app keep working unchanged.
