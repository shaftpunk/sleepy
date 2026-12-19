# Privacy safeguards implementation runbook

This is an isolated release candidate. Do not apply the migration or run retention against production until a separately authorized rollout. The operator and legal owner must review the bilingual notices, Article 6 and Article 9, and the DPIA before public launch.

## Rights cases
Use Settings → Account → Privacy requests for access, correction, portability, restriction, objection and child-data erasure. The RPC binds the request to the session and deduplicates open requests by category. Account erasure continues through the separate Apple-aware workflow. Requests are private, and the receipt confirms queue intake only. No email is sent automatically. The controller should review private.privacy_requests daily over a secure administrative session and use the verified account channel. Acknowledge within two business days, target 21 calendar days, and observe the GDPR time limits. Verify authority, redact other members' information, use a short-lived secure delivery channel and close the queue entry only after completion or a documented decision. Until a broader export is automated, compile authorized exports manually and remove export files on delivery or within seven days.

## Guardian authority and optional collection
The two creation RPCs require an explicit adult statement and selected authority. The old direct creation signatures and direct baby inserts are closed to clients. Existing children are not backfilled or modified. Membership does not prove guardian status. Caregivers and viewers cannot add children through the household wrapper. Hold a request if authority is contested and do not accept ID or custody documents in ordinary email. Versioned optional consent, withdrawal and any reassessment of existing records are pending legal review. The staged migration blocks new sound events and pilot observations. Existing records remain scoped and readable. Test upgraded clients together with the migration.

## Retention and recovery
The postgres-only private.run_privacy_retention(false) returns counts for aged invitation hashes, sound events, observations and closed rights requests. Passing true performs the reviewed purge. A hold pauses the entire category until manually removed even after its review date. Before every execution, confirm target identity, back up and verify recoverability, review the counts and holds, set transaction timeouts, then compare actual counts. No scheduled job is enabled. Keep case correspondence out of the database and age it separately. No automatic purge currently covers soft-deleted care records, dormant households, billing events, push endpoints, external logs or backups. Review dependencies and notices before implementing each purge, and never assume cases are covered by the SQL helper. Use candidate counts to validate the legal-approved scope first. For restoration, isolate networking, replay the protected erasure and access ledger through the restore time, double-check family isolation and revive service only after sign-off.

## Provider verification checklist
For every provider, store dated evidence in the controller's restricted records. Record the role, actual product, region, enabled collection, agreement, subprocessors, international transfer mechanism, retention, deletion contact and any exception. Check applicability of adequacy decisions or SCCs and prepare an assessment where required. Review annually and on material change. Do not put credentials, customer data or support transcripts in this repository.

- [ ] Supabase: project region, Auth/Edge logs, database access, storage, backup plan and manual archive expiry. Record deletion/export APIs and support regions.
- [ ] Vercel: production aliases, CDN/runtime and logs, analytics, log drains, access and retention. Confirm actual enabled products before declaring collection.
- [ ] RevenueCat: project environment, SDK collection, storefront user attributes, webhook audit, customer deletion, reconciliation after deletion and handling of retained transactions.
- [ ] Apple and APNs: distinguish App Store payment, sign-in and notification roles, user revocation, payload privacy and retention. Confirm processor versus independent controller role by purpose.
- [ ] Browser push and mail: enumerate active providers, minimize payloads and inbox access, confirm regional handling and deletion/export options.
- [ ] Apply Apple labels only after signed archive and provider checks. Verify connected identifiers, care/health data where applicable, purchases, diagnostics, message and audio classifications. Confirm no tracking only after partner settings review.

## Review evidence
Record the migration revision, isolated test outputs, operator contact, role tests, restore drill and processor requests. Reopen review after any change in data categories, partner settings or deployment.
