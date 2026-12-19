# Sleepy DPIA draft for legal review

Controller: Strande Consulting, organisation number 833831682, Norway. Privacy contact: larsmstrande@outlook.com. Status: engineering controls in development. Article 6 basis, Article 9 condition, and residual-risk sign-off are pending. This draft does not authorize new processing.

## Scope and necessity
Adults create care households and may add a child only after attesting to age and authority. Household roles control access. The child is a vulnerable data subject regardless of whether they have an account. Adults log sleep, feeding and diapers, and the app uses care history to provide estimates. A separate sound path analyzes audio locally and can create sound events. The research pilot is separable. New cloud sound events and pilot observations are blocked by the staged privacy migration while legal review is open. Payments use store and subscription identifiers. Rights cases use a category and account identifier without a free-text field.

Evaluate whether child birth date, notes and long historical retention are necessary for each purpose. Encourage nicknames. No routine identity document collection. Compare shorter retention of telemetry and local-only sound analysis with cloud storage. Record the approved Article 6 basis, whether Article 9 applies and, if it does, the applicable condition for each purpose. Keep optional collection disabled pending that decision. Adult authority attestation is not verified parental responsibility, permission to process health data or consent.

## Risk assessment

|Risk|Inherent risk|Safeguard and evidence still needed|Provisional residual risk|
|---|---|---|---|
|Unauthorized household access or mistaken guardian authority|High|Role-based RLS, invitations with expiry, new authority statement and deny-by-default legacy create endpoints. Verify invitation replay and define contested authority workflow.|Medium to high pending jurisdiction and verification review|
|Sensitive history or notification revealed to another person|High|Minimize stored details, use system permissions, keep new sound and pilot data disabled. Review lock-screen delivery and browser endpoint handling. Family message text still needs a separate delivery design or launch disablement.|High while message previews remain|
|Misleading sleep estimates cause reliance|High|Estimates advisory. Keep experimental pilot separate. Review user-facing limitations and decide whether health inferences require special-category treatment.|Medium to high pending review|
|Deletion erases another guardian's history or fails to erase exclusive data|High|Reviewed scope, successor explicit approval, Apple proof, isolated transaction rollback test, operator holds. Test actual provider cleanup and restored-access replay.|Medium pending operational drill|
|Long-lived identifiers, backups or processor access|High|Short retention targets, category holds, private rights queue, restoration checklist, least privilege. Confirm provider contracts, actual regions and expiry dates.|Medium to high pending verification|
|Freedom of choice or withdrawal is unclear|High|Keep optional remote writes off, distinguish authority from consent, avoid bundled consent. Design versioned purpose and withdrawal controls only after legal review.|Open for optional processing|

## Review and consultation
Obtain guardian-facing feedback without collecting child histories, seek Norwegian privacy/legal advice, and record decisions and dates. Assign an accountable owner and backup operator. Reassess with any provider, algorithm, sound or audience change. Strande Consulting must document the risk determination and mitigations. If high residual risk remains, assess whether prior consultation with Datatilsynet is required under Article 36 before processing proceeds. [GDPR Articles 35–36](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng).
