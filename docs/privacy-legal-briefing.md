# Sleepy: briefing for privacy and accounting review

**Prepared 19 December 2026 for an external Norwegian privacy lawyer and the company accountant. Draft; contains no personal data.**

## The service
Sleepy is an app (iOS, plus a web version) from Strande Consulting (org. 833831682, Norway) that lets adults keep a shared care log for a baby: sleep, feeding, diaper changes and optional free-text notes, with on-device sleep-timing estimates. Adults create a household, add a child (name or nickname and date of birth) and invite other adults with roles (owner, parent, caregiver, viewer). The adult adding a child confirms that they are an adult with parental responsibility or a guardian's authorisation; this is recorded. Children have no accounts.

A free tier covers logging and basic history. A paid subscription (Sleepy Plus, sold through Apple's App Store, managed with RevenueCat) adds personalised estimates, longer history, family alerts, invitations and on-device sound monitoring. No audio is recorded or uploaded; cloud storage of sound events and a research pilot are currently switched off, and their earlier data has been deleted.

**Infrastructure:** Supabase (EU region, Ireland) for database and functions; Vercel for the website; RevenueCat (USA) for subscription status; Apple for sign-in, push notifications and payments. No analytics, advertising or tracking SDKs. Push notifications contain only generic text.

**Users and scale:** a small number of Norwegian families during testing; public launch is planned in Norway (Norwegian and English).

## Questions for the privacy lawyer
1. **Health data.** Is a baby's sleep, feeding and diaper log, with free-text notes and derived sleep patterns, "data concerning health" under GDPR Art. 9? If yes, which Art. 9(2) condition is realistic (e.g. explicit consent from a guardian)?
2. **Legal basis for the child's data.** Can processing the child's records rest on the contract with the adult (Art. 6(1)(b)), or is guardian consent required (Art. 6(1)(a))? Who can give it: one guardian, all guardians? How should we handle a guardian who objects, and invited caregivers who are not guardians?
3. **Guardian attestation.** Is a recorded self-attestation of parental responsibility or authorisation adequate? What should apply to 9 children created before the attestation existed (prompt the household owner to attest, restrict, or other)?
4. **DPIA.** Is a DPIA mandatory here (children, potential health data, longitudinal records, optional sound analysis)? If residual risk stays high, is prior consultation with Datatilsynet (Art. 36) needed?
5. **Transfers.** Is the transfer to RevenueCat (USA) and other US-based providers adequately covered by the EU–US Data Privacy Framework or SCCs, given the data sent (pseudonymous customer ID, product, status, purchase dates)?
6. **Consumer terms (paid launch).** Required content of the subscription terms in Norway when Apple sells the subscription (angrerett, refunds, renewal information), and the relationship with Apple's standard EULA.
7. **Review of texts.** Review the proposed Norwegian and English privacy notice (attached from [privacy-gdpr-workstream.md](privacy-gdpr-workstream.md), section 3) and the terms of use once points 1–6 are settled.

## Question for the accountant
8. Which subscription records must Strande Consulting keep under bokføringsloven/bokføringsforskriften, and for how long, given that Apple is the seller and pays out through its settlement reports? Do we need to retain anything from the app's own purchase records, or are Apple's reports and our invoices sufficient?

## Attachments to send
- [privacy-gdpr-workstream.md](privacy-gdpr-workstream.md) sections 1–4 (verified behaviour, gaps, proposed notice, open points)
- [privacy-dpia-draft.md](privacy-dpia-draft.md)
- [privacy-launch-decisions.md](privacy-launch-decisions.md) (retention proposal and operator runbook)
- Do **not** send production data, screenshots with family records or credentials.
