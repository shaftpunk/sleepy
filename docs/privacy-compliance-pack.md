# Sleepy privacy compliance pack (proportionate, small business)

**Controller:** Strande Consulting, org. 833831682, Norway. **Version:** draft 1, 19 December 2026. **Status:** prepared without external counsel for owner approval. Supersedes the open "decision" rows of [privacy-launch-decisions.md](privacy-launch-decisions.md) and completes [privacy-dpia-draft.md](privacy-dpia-draft.md). Facts are from the verified behaviour in [privacy-gdpr-workstream.md](privacy-gdpr-workstream.md) section 1. Contact details use the existing published contact (`{{CONTACT_EMAIL}}`) and the registered business address (`{{POSTAL_ADDRESS}}`), filled in at publication.

## 1. Processing inventory and legal basis (GDPR Art. 30 record)

| # | Purpose | Data | Data subjects | Basis (Art. 6) | Art. 9 condition | Retention | Recipients |
|---|---|---|---|---|---|---|---|
| 1 | Account and sign-in | Email or Apple ID, display name, auth logs | Adult users | 6(1)(b) contract | — | While the account exists; deleted on account deletion | Supabase, Apple (Sign in) |
| 2 | Household, roles, invitations | Membership, role, invitation hash | Adult users | 6(1)(b) | — | While a member; invitations 30 days after expiry/use | Supabase |
| 3 | Child care log and history | Child name or nickname, birth date, sleep, feeds, diapers, settling, notes | The child (and adults as authors) | 6(1)(a) consent from the adult with parental responsibility (or authorised by one) | 9(2)(a) explicit consent, *as a precaution* (section 2) | While the household uses the service; user-deleted entries removed within 30 days; deleted with the household or on a child-erasure request | Supabase |
| 4 | Sleep estimates and patterns | Derived from 3, computed on the device | The child | Same as 3 | Same as 3 | Not stored separately | None |
| 5 | Notifications (opt-in) | Device push token, settings | Adult users | 6(1)(b) at the user's request | — | Until disabled, sign-out or device clean-up | Apple APNs, browser push service, Supabase |
| 6 | Subscriptions (Sleepy Plus) | Pseudonymous app user ID, product, status, dates, store transaction IDs | Paying adult | 6(1)(b); 6(1)(c) for accounting records | — | While active and 12 months after it ends; accounting records 5 years (bokføringsloven) in Apple's reports | Apple, RevenueCat, Supabase |
| 7 | Security and abuse prevention | Request metadata, audit rows, rate limits | Adult users | 6(1)(f) legitimate interest (balancing in section 6) | — | Audit 12 months; provider logs per provider defaults | Supabase, Vercel |
| 8 | Privacy requests and support | Request category, account ID, correspondence | Adult users | 6(1)(c) legal obligation (GDPR Art. 12–22) | — | Closed cases 12 months | Email provider |
| 9 | Sound monitoring | Audio analysed on the device only | Child, people nearby | No controller processing: nothing leaves the device (cloud events blocked) | — | None stored | None |

Not processed: advertising, tracking, analytics SDKs, profiling with legal effect, sale of data. The research pilot is switched off and its data deleted (19 Dec 2026).

## 2. Is the care log special-category health data?

**Assessment.** GDPR Art. 4(15) defines health data broadly, and the CJEU reads Art. 9 broadly: data that can *indirectly* reveal health information is covered (judgment C-184/20, *OT*, 2022). An infant's sleep and feeding log is ordinary parenting information in most cases, but free-text notes, feeding amounts, settling difficulties and long-term patterns can reveal health conditions. A case-by-case line cannot be drawn reliably in the app.

**Position (precautionary):** treat the child care log as potentially health data and rely on **explicit consent (Art. 9(2)(a))** from the adult with parental responsibility or a guardian's authorisation, given when the child is added (and once for existing children). This is the most protective available condition, and it fits how the app already works: an adult chooses to create the log.

- Explicit means an affirmative, specific statement (a separate, unticked confirmation naming the data and purpose), recorded with time and version.
- Withdrawal: the child-erasure request in Settings → Account (already in the app), or by email. Withdrawal stops processing and the child's log is deleted. The app cannot provide the service for that child without the log, which is stated up front.
- Consent is not "bundled": the data is strictly necessary for the service the guardian asks for (Art. 7(4) concerns unnecessary data).

**Residual legal uncertainty (one narrow question, optional advice):** whether one guardian's consent suffices when another guardian with parental responsibility disagrees. Under Norwegian law (barnelova), parents with joint parental responsibility decide together on matters of some importance; everyday care is decided by the parent the child lives with. Recording a baby's sleep is everyday care. **Practical rule:** a guardian who objects can request erasure or restriction for that child via Settings → Account or email; we then restrict the child's log and resolve it with the household. This is a reasonable, documented approach; a one-hour consultation with a privacy lawyer can confirm it later but is not a launch prerequisite.

## 3. Parental authority and roles

- Only adults may create accounts (terms). The adult adding a child confirms adulthood and either parental responsibility or a guardian's authorisation (recorded, `guardian_authority`).
- Invited members act within their role (owner, parent, caregiver, viewer). Invitation does not give authority to consent for the child.
- Disputes: section 2 practical rule. No ID documents collected by default.
- Existing children without a statement (9): a one-time prompt for the household owner (decision 5), now combined with the explicit consent statement.

## 4. Retention and deletion rules

| Data | Rule | How |
|---|---|---|
| Account, household, child log | While in use; deleted on account deletion (exclusive data) or child-erasure request | Operator procedure (section 8) |
| User-deleted log entries | Removed within 30 days | Weekly job (Mondays 03:15 UTC), audited |
| Invitations | 30 days after expiry or use | Weekly job |
| Closed privacy cases | 12 months | Weekly job |
| Push and Live Activity tokens | On disable, sign-out, membership loss; automatic clean-up later (P2, after a web fix) | App flows |
| Subscription evidence | While active and 12 months after end | Manual review (P1) |
| Accounting records | 5 years | Apple financial reports and bookkeeping (outside the app) |
| Backups | Up to 7 days (Supabase daily backups) | Provider |
| Inactive households | Review after 24 months without activity (first possible case 2028) | P2 |

## 5. Processors and international transfers

| Provider | Role | Location | Agreement | Transfer basis |
|---|---|---|---|---|
| Supabase (database, auth, functions) | Processor | EU region Ireland; support and some subprocessors outside EEA | Supabase DPA (click-through in dashboard) | SCCs (Commission Decision 2021/914) in the DPA; Supabase publishes a transfer impact assessment |
| Vercel (website) | Processor | Global edge | Vercel DPA (incorporated in terms) | EU–US Data Privacy Framework (Vercel states it is certified) plus SCCs |
| RevenueCat (subscription status) | Processor | USA | RevenueCat DPA | SCCs in the DPA; verify DPF listing on dataprivacyframework.gov (owner, 5 minutes) |
| Apple (Sign in, APNs, App Store) | Independent controller for App Store and its own services | Global | Apple Developer Program License Agreement | Apple's own responsibility |
| Email provider for the contact address | Processor | Provider's region | Provider terms | Per provider; prefer EU storage |

**Transfer assessment (proportionate):** data sent to the USA is limited to a pseudonymous customer ID and purchase status (RevenueCat), and website delivery metadata (Vercel). No child data or care log is sent to RevenueCat or Vercel. Supabase stores the care log in the EU; access from outside the EEA is limited to provider operations under SCCs. Risk to individuals from these transfers is low. Owner action: accept the three DPAs and keep a dated PDF copy.

## 6. Legitimate interest balancing (purpose 7)

Interest: keeping accounts, invitations and family data secure. Necessity: minimal metadata, short retention, no profiling. Impact: low; expected by users of any online service. Result: legitimate interest applies; objection is handled through the rights procedure.

## 7. Proportionate DPIA (Art. 35)

**Is a DPIA required?** Two of the EDPB (WP248) criteria are met: potentially sensitive data (section 2) and vulnerable data subjects (infants). Two or more criteria normally means a DPIA is required. This short DPIA meets that requirement.

| Risk | Likelihood / severity before | Measures in place | Residual |
|---|---|---|---|
| Another household sees a child's data | Possible / high | Row-level security on every table, household membership checks, automated cross-household tests, private schema without client access | Low |
| Account takeover exposes a family log | Possible / high | Supabase Auth, Sign in with Apple, no passwords stored by Sleepy, session handling | Low–medium (user-side passwords) |
| Lock-screen notification reveals details | Likely / medium | Generic push text only; no names or details | Low |
| Deletion fails or deletes another guardian's history | Possible / high | Reviewed deletion procedure, shared history preserved for remaining guardians, Apple token revocation | Medium until the drill is done (P1), then low |
| Data loss | Unlikely / high | Daily managed backups, restore drill (P0/P1 below) | Low after drill |
| Misleading estimates relied on medically | Possible / medium | "Guidance only, not a medical assessment" in the app and description | Low |
| Unauthorised production configuration change (incident 1) | Occurred / medium | Change-control rule (section 10), access review | Low after access review |
| US transfer of subscription status | Certain / low | Pseudonymous, minimal, SCCs/DPF | Low |

**Conclusion:** residual risk is low to medium. No prior consultation with Datatilsynet is required (Art. 36 applies only if high residual risk remains). Review on any new data category, provider or feature, and at least yearly. **Owner signs:** name, date.

## 8. Data subject request procedure (simple)

1. **Channels:** Settings → Account in the app (category only, from the signed-in account) or email to `{{CONTACT_EMAIL}}`.
2. **Identity:** in-app requests are already authenticated. Email requests: reply only to the email address registered on the account. Ask for more only if there is real doubt. No ID documents by default.
3. **Deadline:** without undue delay and within **one month** (extendable by two months for complex cases, with notice within the first month). Internal target: 21 days.
4. **Access/portability:** export the account's data and the child's log as JSON (operator query on the household), deliver as a password-protected file via an expiring link; password by a separate channel.
5. **Erasure:** account deletion removes the account, memberships and data only that account holds; shared child logs stay for the remaining guardians. Child-erasure removes the child's log (consent withdrawal). Revoke Apple sign-in where used. Confirm completion and mention up to 7 days in backups.
6. **Record** the request (category, dates, outcome) for 12 months.

## 9. Incident and breach response (simple)

As adopted in [privacy-gdpr-workstream.md](privacy-gdpr-workstream.md) section 9: contain, assess within 24 hours, record every incident privately, notify Datatilsynet within 72 hours unless unlikely to cause risk (Altinn form), inform families if the risk is high. Incident 1 (global gate change) is open.

## 10. Production change control (one rule)

Every production change to switches (plus_gate, enforcement overrides, sandbox approvals, compatibility minimums, grants), cron jobs or data is made only with the owner's explicit approval, using SQL recorded in the release handover with date, time and reason, and verified afterwards. Dashboard access is limited to the owner; personal access tokens are reviewed after incident 1. (P1 technical aid: an audit trigger on plus_gate and client_compatibility.)

## 11. Apple App Privacy answers

Data **linked to the user**, **not used for tracking**:

| Apple category | Collected | Purpose |
|---|---|---|
| Contact Info → Name (display name), Email Address | Yes | App Functionality |
| Health & Fitness → Health (child's sleep, feeding, diaper log, as precaution) | Yes | App Functionality |
| User Content → Other User Content (notes) | Yes | App Functionality |
| Identifiers → User ID | Yes | App Functionality |
| Identifiers → Device ID (push token) | Yes | App Functionality |
| Purchases → Purchase History | Yes | App Functionality |
| Other Data → Other Data Types (child's name and date of birth) | Yes | App Functionality |
| Audio Data | **No** (analysed on device, not sent) | — |
| Usage Data, Diagnostics, Location, Contacts, Financial Info, Browsing, Search, Sensitive Info | No | — |

Tracking: **No**. Privacy policy URL: `https://sleepy-vert-ten.vercel.app/privacy`.
