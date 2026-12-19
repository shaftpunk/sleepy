# Sleepy privacy and GDPR readiness workstream

**Status: working draft, 19 December 2026. Nothing here is approved, published or enabled.** It builds on [privacy-launch-decisions.md](privacy-launch-decisions.md), [privacy-dpia-draft.md](privacy-dpia-draft.md) and [legal-review-drafts.md](legal-review-drafts.md), and checks them against production (read-only counts, 19 Dec 18:20 UTC) and the code on main 632016d. Decisions are recorded in the log at the end, one at a time.

## 1. What the app actually does (verified)

| Area | Verified behaviour | Matches drafts? |
|---|---|---|
| Hosting | Supabase project in **eu-west-1 (Ireland)**; web on Vercel; iOS via Apple | Yes. Vercel region and log retention still to be recorded |
| Third parties in the app | Supabase, Apple (Sign in, APNs, App Store), RevenueCat SDK, browser push services (web push endpoints). **No analytics, crash or advertising SDK** in dependencies or the bundle | Yes |
| Account data | Auth email / Apple ID, profile display name | Yes |
| Child data | Name and **birth date** (10 of 11 children have one), sleep, feeds, diapers, settling attempts, short wakes, free-text **notes** (3 notes in production) | Yes. Drafts already flag birth date and notes for minimisation |
| Guardian authority | A statement is recorded at child creation (2 records). **9 children created before the safeguard have no statement** | **Gap:** transition for existing children is undecided |
| Notifications | Push text is fixed and generic ("Ny søvnoppdatering / New sleep update"); no names, notes or identifiers cross the push boundary (`_shared/privateNotification.ts`) | Yes |
| Sound | Audio analysed on the device. Cloud sound-event writes are blocked by a restrictive policy since 19 Dec 12:19 UTC. The 10 pre-block events were deleted on 19 Dec (decision 2) | Yes |
| Research pilot | Writes blocked since 19 Dec 12:19 UTC; switched off for the last household and the 36 pre-block observations deleted on 19 Dec (decision 2) | Yes |
| Rights requests | In-app request for access, correction, portability, restriction, objection and child erasure (category only, no free text). Account deletion with Apple revocation flow. 0 privacy requests, 1 erasure request so far | Yes. A manual fulfilment procedure is required |
| Export | In-app JSON export covers **sleep records of the selected child only** (start, end, type, rating, note, duration) | Yes ("partial export"); feeds, diapers and account data need the manual route |
| Retention | Weekly job scheduled 19 Dec (decision 4), device categories excluded. Before that, purge functions for 9 categories had **never run**. A dry run today would remove: 55 soft-deleted sleeps and 3 feeds (>30 days), 7 old invitations, 1 sound event, 3 stale web-push and 1 expired Live Activity record | **Gap:** the proposed periods are not yet in effect |
| Backups | 9 daily backups (7-day window plus the newest), PITR off, no restore test | Retention of ~7 days differs from the proposed 35-day target. Erasure replay is untested |
| Subscriptions | Minimal purchase evidence (product, status, period, store ids) in private tables; webhook bodies not stored, only hashes and metadata | Yes |

## 2. Outstanding requirements

**T** = technical work (I can prepare it; it needs approval to deploy). **D** = your decision. **L** = needs professional (Norwegian privacy lawyer or accountant) review.

| # | Requirement | What is missing | Type |
|---|---|---|---|
| 1 | Controller identity and contact | Postal address; a dedicated, monitored privacy mailbox (the current contact is a personal mailbox); version and effective date | D |
| 2 | Pre-safeguard optional data | Fate of 10 sound events and 36 pilot observations; turn the pilot flag off for the 1 household | D, then T (operator SQL) |
| 3 | Legal basis per purpose (register) | Art. 6 basis per purpose; whether care data is health data (Art. 9) and, if so, the condition | **L**, then D |
| 4 | Child data and guardian authority | Adult-only rule, the attestation wording, the transition for 9 existing children, dispute handling, birth date necessity | D, L, T (prompt existing owners) |
| 5 | Consent mechanics (only if any purpose relies on consent) | Unticked purpose-specific consent, record and withdrawal in Settings | T after 3 |
| 6 | Retention schedule | Approve periods and schedule the existing purge job (dry run above) | D, then T |
| 7 | Rights handling | Named operator and backup, identity check, secure delivery, a synthetic access and erasure drill | D, T (drill) |
| 8 | Processors and transfers | Records for Supabase, Vercel, RevenueCat (US), Apple, mailbox; DPAs and transfer basis (EU-US DPF or SCCs) | D (accept terms), L for transfer assessment |
| 9 | DPIA | Finish and sign; decide whether residual risk needs Datatilsynet prior consultation | D, L |
| 10 | Breach and incident procedure | Who assesses; 72-hour notification route; log | D |
| 11 | Backups | Retention period vs promise; restore drill with erasure replay | D, T |
| 12 | Public texts | Approve the privacy notice, terms and support page (NO and EN) and replace the "pending approval" pages | D, then T (deploy) |
| 13 | Apple App Privacy labels | Enter the approved labels; verify the URLs on device | D, then manual |
| 14 | Paid launch only | Subscription terms, cancellation and refund wording; accounting retention (Bokføringsloven) | D, L (accountant) |

## 3. Proposed public texts (draft for decision, not approved)

Brackets mark points that depend on a decision or professional review. The wording follows the verified behaviour above; if a decision changes the behaviour, the text changes with it.

### Privacy notice · English (proposed)

**Who is responsible.** Strande Consulting (organisation number 833831682), [postal address], Norway, is the controller for Sleepy. Contact us about privacy at [privacy mailbox]. Version [1.0], effective [date].

**What we process and why.**
- *Your account:* email address or Apple ID, display name and sign-in data, to let you sign in and connect you to your household. [Basis: contract, Art. 6(1)(b).]
- *Your child's care log:* name or nickname, date of birth, sleep, feeding and diaper entries and optional notes that you and the people you invite enter. We use them to show the log, history and patterns and to calculate sleep estimates on your device. Estimates are guidance, not medical advice. [Basis and any special-category condition: pending legal review.]
- *Household and roles:* who belongs to which household and with which role, so that only the people you invite can see the log.
- *Notifications:* if you turn them on, we store a device token to send reminders and family updates. Notifications contain only general text such as "New sleep update" and no names or details.
- *Sound monitoring (optional):* sound is analysed on your device while monitoring is running. Sleepy does not record or upload audio and does not currently store sound events.
- *Subscriptions:* Apple handles payment. We receive a pseudonymous customer ID, product, status and period from Apple and RevenueCat to give your household the right access. We do not receive your card details.
- *Security and abuse prevention:* limited technical data to protect accounts and invitations. [Basis: legitimate interests, Art. 6(1)(f), after the documented balancing test.]

We do not sell data, show ads, use analytics or tracking SDKs, or use data for profiling with legal effects.

**Who receives data.** Supabase (database and functions, EU region Ireland), Vercel (website hosting), RevenueCat (subscription status, USA), Apple (Sign in with Apple, push and App Store) and browser push services if you use web notifications. They act for us under data processing terms, apart from Apple's own App Store role. Transfers outside the EEA are based on [the EU–US Data Privacy Framework and/or standard contractual clauses].

**How long we keep data.** As long as your account or household uses Sleepy. Deleted log entries are removed within 30 days, checked weekly. Invitations are removed 30 days after they expire or are used. [Unused device tokens: period to be stated once device clean-up is enabled.] Backups expire after [7 days]. [Inactive households: proposed review after 24 months with 30 days' notice.] Records we must keep by law, such as accounting records, are kept separately for the required period.

**Your rights.** You can ask for access, correction, deletion, restriction, objection and data portability in Settings → Account or by writing to [privacy mailbox]. We confirm your identity and reply within one month. You can export your child's sleep log in the app. Deleting your account removes your access and the data only you hold; a shared child log stays available to the other authorised guardians in that household. You can complain to Datatilsynet (datatilsynet.no).

**Children.** Sleepy is for adults. The adult who adds a child confirms that they have parental responsibility or permission from a guardian.

### Personvernerklæring · Norsk bokmål (foreslått)

**Hvem som er ansvarlig.** Strande Consulting (organisasjonsnummer 833831682), [postadresse], Norge, er behandlingsansvarlig for Sleepy. Kontakt oss om personvern på [e-post for personvern]. Versjon [1.0], gjelder fra [dato].

**Hva vi behandler og hvorfor.**
- *Kontoen din:* e-postadresse eller Apple-ID, visningsnavn og innloggingsdata, for at du skal kunne logge inn og knyttes til husstanden. [Grunnlag: avtale, art. 6 nr. 1 bokstav b.]
- *Barnets logg:* navn eller kallenavn, fødselsdato, søvn, måltider, bleieskift og eventuelle notater som du og de du inviterer registrerer. Vi bruker dem til å vise logg, historikk og mønstre og til å beregne søvnanslag på enheten din. Anslagene er veiledende og ikke medisinske råd. [Grunnlag og eventuelt unntak for særlige kategorier: avventer juridisk vurdering.]
- *Husstand og roller:* hvem som hører til hvilken husstand og med hvilken rolle, slik at bare de du inviterer kan se loggen.
- *Varsler:* hvis du slår dem på, lagrer vi en enhetsnøkkel for å sende påminnelser og familievarsler. Varslene inneholder bare generell tekst som «Ny søvnoppdatering», uten navn eller detaljer.
- *Lydmåling (valgfritt):* lyden analyseres på enheten mens målingen pågår. Sleepy tar ikke opp eller laster opp lyd, og lagrer for tiden ikke lydhendelser.
- *Abonnement:* Apple håndterer betalingen. Vi mottar en pseudonym kunde-ID, produkt, status og periode fra Apple og RevenueCat for å gi husstanden riktig tilgang. Vi får ikke kortopplysningene dine.
- *Sikkerhet og misbruk:* begrensede tekniske opplysninger for å beskytte kontoer og invitasjoner. [Grunnlag: berettiget interesse, art. 6 nr. 1 bokstav f, etter dokumentert interesseavveining.]

Vi selger ikke opplysninger, viser ikke reklame, bruker ikke analyse- eller sporingsverktøy og bruker ikke opplysningene til profilering med rettsvirkning.

**Hvem som mottar opplysninger.** Supabase (database og funksjoner, EU-region Irland), Vercel (drift av nettsiden), RevenueCat (abonnementsstatus, USA), Apple (Logg på med Apple, varsler og App Store) og nettleserens varseltjeneste hvis du bruker varsler på nett. De behandler opplysningene på våre vegne etter databehandleravtaler, unntatt Apples egen rolle i App Store. Overføring utenfor EØS skjer på grunnlag av [EU–US Data Privacy Framework og/eller EUs standardavtaler].

**Hvor lenge vi lagrer.** Så lenge kontoen eller husstanden bruker Sleepy. Slettede registreringer fjernes innen 30 dager, med ukentlig kontroll. Invitasjoner fjernes 30 dager etter at de er utløpt eller brukt. [Ubrukte enhetsnøkler: periode oppgis når opprydding av enheter er slått på.] Sikkerhetskopier utløper etter [7 dager]. [Inaktive husstander: foreslått gjennomgang etter 24 måneder med 30 dagers varsel.] Opplysninger vi må oppbevare etter loven, som regnskapsopplysninger, lagres atskilt i den påkrevde perioden.

**Dine rettigheter.** Du kan be om innsyn, retting, sletting, begrensning, protest og dataportabilitet under Innstillinger → Konto eller ved å skrive til [e-post for personvern]. Vi bekrefter identiteten din og svarer innen én måned. Du kan eksportere barnets søvnlogg i appen. Når du sletter kontoen, fjernes tilgangen din og opplysninger bare du har. En delt logg for et barn forblir tilgjengelig for de andre autoriserte foresatte i husstanden. Du kan klage til Datatilsynet (datatilsynet.no).

**Barn.** Sleepy er for voksne. Den voksne som legger til et barn, bekrefter å ha foreldreansvar eller fullmakt fra en foresatt.

Terms of use and the support page follow the existing drafts in [legal-review-drafts.md](legal-review-drafts.md) once decisions 1, 3 and 14 are made; I will propose final wording for them at those steps.

## 4. Points that need professional review

1. **Is a baby's sleep, feeding and diaper log health data (Art. 9)?** Possibly yes, as data concerning health. The answer decides the legal condition (likely explicit guardian consent, Art. 9(2)(a)) and the consent design. *Norwegian privacy lawyer.*
2. **Basis for the child's data:** whether the adult's contract can cover processing of the child's data, or whether guardian consent is needed; how shared parental responsibility and one guardian's objection work. *Lawyer.*
3. **Whether a DPIA is mandatory** and whether residual risk requires prior consultation with Datatilsynet. *Lawyer; you decide and sign.*
4. **Transfer assessment for RevenueCat (USA)** and other US providers: DPF certification or SCCs. *Lawyer, or verify certification yourself.*
5. **Accounting retention** for subscription records (Bokføringsloven: generally 5 years for primary documentation). *Accountant.*
6. **Consumer terms** for subscriptions (angrerett and refunds go through Apple). *Lawyer, before paid launch only.*

## 5. Decision sequence

1. Controller identity and privacy contact
2. Pre-safeguard optional data (pilot and sound) and switching the pilot off
3. Engage professional review (scope from section 4)
4. Retention schedule and purge job
5. Existing children without a guardian statement
6. Rights handling: operator, identity check, delivery, drill
7. Processor records and DPAs
8. Backups: retention and restore drill
9. Breach procedure
10. Legal basis register and consent design (after review)
11. DPIA sign-off (after review)
12. Public texts, App Privacy labels and publication

## 6. Subscription renewal check (read-only, after 21:48 UTC on 19 Dec)

Run in the SQL Editor. A renewal shows as `verified_access_until` later than 21:48, a RENEWAL inbox event that is `processed`, and `auto_renewal_status = will_renew`. Expiry shows as `subscription_status` `expired` with `status` no longer `active`.

```sql
select environment, status, subscription_status, auto_renewal_status, product_id,
       verified_access_until, verified_access_until > now() as access_now,
       verified_at, updated_at
from private.entitlement_funding_sources
where funded_household_id = '3052a949-0c7f-4bf2-a802-93d783178cdc'
order by updated_at desc;

select event_type, environment, status, attempts, received_at, processed_at
from private.revenuecat_webhook_inbox
where received_at > '2026-12-19 17:40'
order by received_at;
```

Run the two statements separately; the editor shows the last result.

## 7. Provider register

| Provider | Data | Role | Region (verified?) | DPA evidence | Transfer basis | Review |
|---|---|---|---|---|---|---|
| Supabase | All app data, auth | Processor | eu-west-1 Ireland (verified 19 Dec) | [pending] | EU hosting; [subprocessors and support access to check] | [date] |
| Vercel | Web delivery, request logs | Processor | Global edge; [log retention to record] | [pending] | [DPF/SCCs] | [date] |
| RevenueCat | Pseudonymous app user ID, purchase status | Processor | USA | [pending] | [DPF/SCCs, lawyer question 5] | [date] |
| Apple | Sign in, APNs, App Store | Own controller for App Store; developer terms | Global | Apple developer agreement | n/a | [date] |
| Browser push services | Encrypted push payloads | Independent | Global | n/a | n/a | — |
| Privacy mailbox | Requests, support | Processor | [EU provider to choose] | [pending] | [EU] | [date] |

## 8. Restore drill (before public launch)

1. **Prepare (read-only):** note the backup timestamp to restore and the production row counts per table (households, members, children, sleep, feeds, diapers, funding) at that time if possible; list deletions and erasures completed after it (audit tables).
2. **Restore to a new project only** (Supabase dashboard → Database → Backups → restore to a new project; never restore over production). Keep it private: no app, web or webhook points to it; do not enable its cron jobs, or unschedule them immediately.
3. **Verify:** the migration ledger matches production at that time; row counts are plausible; RLS policies and private schema revocations exist.
4. **Replay:** apply deletions, member removals and erasures recorded after the backup time; confirm the deleted rows are gone and erased users cannot sign in.
5. **Record** the timings (restore duration, total time to usable) and evidence in the release handover, then **delete the drill project**.

## 9. Breach and incident procedure

1. **Responsible:** the owner (Strande Consulting). Processors notify the owner under their DPAs.
2. **Contain** at once: revoke or rotate keys and tokens, disable the affected function or feature, preserve evidence (no deletion of logs).
3. **Assess within 24 hours:** which data, how many households, whether people can be identified, likely consequences.
4. **Record every incident** in the private incident log (date found, description, data and households affected, consequences, actions, notification decision and reason), even if not reported.
5. **Notify Datatilsynet within 72 hours** of awareness (Altinn form) unless the breach is unlikely to result in a risk; if the risk is high, inform the affected families without undue delay in clear language.

**Incident 1 (for the private log):** 19 Dec 2026, 15:53 UTC: `private.plus_gate.enabled` found true (global Plus enforcement for all households) without a recorded change or approval; it was false at 13:51 UTC. Reset at 16:03:53 UTC on owner decision. Effect: households may have seen Free restrictions for up to about 2 hours 12 minutes; no data was exposed, changed or deleted. To do: identify the actor (dashboard team members, access tokens, SQL Editor history), review and rotate access if unexplained, and record the outcome. Not a personal data breach on current evidence; no notification expected.

## Decision log

| # | Decision | Date | Status |
|---|---|---|---|
| 1 | Controller identity and privacy contact: a **dedicated privacy and support mailbox on a domain Strande Consulting owns**, with MFA and a backup operator; the controller section shows the **registered business address** of Strande Consulting (833831682), which the owner fills in at text approval. Follow-ups: register or choose the domain, create the mailbox, and decide whether the legal pages move to that domain (App Store URLs). | 19 Dec 2026 | Decided by owner; mailbox not yet created |
| 2 | Pre-safeguard optional data: **option A**. Pilot switched off for the 1 household; 36 pilot observations and 10 sound events deleted in one guarded transaction at 18:16:24 UTC (audit run in private.privacy_retention_audit). Fingerprints of households, members, children, sleep, feeds, diapers and funding are unchanged. The collection blocks stay in place. | 19 Dec 2026 | Done |
| 3 | Professional review: **Norwegian privacy lawyer** (fixed scope: section 4 points 1–5, plus 6 for paid launch and a text review) and **accountant** (retention of subscription records). Briefing pack: [privacy-legal-briefing.md](privacy-legal-briefing.md). Owner chooses and contacts the advisers. Decisions 10–12 wait for the answers. | 19 Dec 2026 | Decided; advisers not yet engaged |
| 4 | Retention: **option A**. Periods approved as implemented: deleted sleep and feed entries 30 days after deletion, invitations 30 days after expiry or use, sound events and pilot observations 90 days, closed rights cases 12 months. pg_cron job `sleepy-privacy-retention` (id 3, `15 3 * * 1`, runs as postgres) created 19 Dec 2026 running `run_privacy_retention(true, false)`; **device categories excluded** (web push, native push, Live Activity). First run Monday 21 Dec 03:15 UTC; expected removal: 56 deleted sleeps, 3 deleted feeds, 7 invitations. Each run is audited per category. Pause a category: insert into `private.privacy_retention_holds`. Stop: `select cron.unschedule('sleepy-privacy-retention');`. **Technical follow-up (needs a web deploy):** refresh `push_subscriptions.updated_at` on app start; the current rule would purge active web subscriptions that never reopen notification settings. Then decide on enabling device categories. Not implemented and not promised: 24-month inactivity review, 90-day webhook metadata purge, billing evidence period (accountant). | 19 Dec 2026 | Done; first run pending |
| 5 | Existing children without a guardian statement (9 of 11): **option B**. One-time, non-blocking statement prompt for the household owner on next app open, using the same statement as for new children; no data locked or deleted. Implement only after the lawyer confirms the wording (briefing question 3); needs a new build and a web deploy, each approved separately. | 19 Dec 2026 | Decided; waits for legal review |
| 6 | Rights handling: **owner is the sole operator** (no backup; owner accepts the absence risk against the one-month deadline). Identity: in-app requests come from the signed-in account; email requests are answered only at the account's registered address; no ID documents by default. Delivery: password-protected file via an expiring link (7 days), password by a separate channel, never as an attachment. Internal target 21 days. Before launch: one synthetic access and one synthetic erasure drill on the isolated project. The open erasure request of 19 Dec 12:59 UTC is the **owner's own test**; complete or withdraw it later. | 19 Dec 2026 | Decided; drill pending |
| 7 | Processors: **option A**. Keep Supabase, Vercel and RevenueCat; owner accepts and saves each DPA and chooses an EU-hosted mailbox provider with a DPA (decision 1). Apple and browser push services are named in the notice (not processors under a Sleepy DPA). The lawyer confirms the US transfer basis (briefing question 5). Register: section 7. | 19 Dec 2026 | Decided; DPAs not yet accepted |
| 8 | Backups: **option A**. Keep managed daily backups (about 7 days; the notice says "up to 7 days"); no PITR for now (revisit at launch). Restore drill before public launch: section 8. | 19 Dec 2026 | Decided; drill pending |
| 9 | Breaches: **procedure in section 9 adopted**, the owner is responsible; the incident log is kept privately outside the repository. The unexplained global gate change of 19 Dec is logged as **incident 1** for investigation. | 19 Dec 2026 | Decided; incident 1 open |
| 10 | Legal basis register and consent design | — | Waits for legal review (decision 3) |
| 11 | DPIA sign-off | — | Waits for legal review |
| 12 | Public texts, App Privacy labels and publication | — | Waits for decisions 10–11 and the mailbox (decision 1) |
