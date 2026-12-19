# Privacy safeguards implementation runbook

This is an isolated release candidate. Do not apply the migration or run retention against production until a separately authorized rollout. The operator and legal owner must review the bilingual notices, Article 6 and Article 9, and the DPIA before public launch.

## Rights cases
Use Settings → Account → Privacy requests for access, correction, portability, restriction, objection and child-data erasure. The RPC binds the request to the session and deduplicates open requests by category. Account erasure continues through the separate Apple-aware workflow. Requests are private, and the receipt confirms queue intake only. No email is sent automatically. The controller should review private.privacy_requests daily over a secure administrative session and use the verified account channel. Acknowledge within two business days, target 21 calendar days, and observe the GDPR time limits. Verify authority, redact other members' information, use a short-lived secure delivery channel and close the queue entry only after completion or a documented decision. Until a broader export is automated, compile authorized exports manually and remove export files on delivery or within seven days.

## Guardian authority and optional collection
The two creation RPCs require an explicit adult statement and selected authority. The old direct creation signatures and direct baby inserts are closed to clients. Existing children are not backfilled or modified. Membership does not prove guardian status. Caregivers and viewers cannot add children through the household wrapper. Hold a request if authority is contested and do not accept ID or custody documents in ordinary email. Versioned optional consent, withdrawal and any reassessment of existing records are pending legal review. The staged migration blocks new sound events and pilot observations. Existing records remain scoped and readable. Test upgraded clients together with the migration.

## Retention and recovery
Use a trusted postgres session without a user JWT. Run only `select * from private.run_privacy_retention(false,false)` for review. No scheduler is installed. The first flag authorizes deletion, the second independently includes device cleanup during deletion. Dry runs always count all eligible categories. Require a recoverable backup, short statement and lock timeouts, owner authorization, and review of category holds before applying. Compare aggregate audit counts afterwards. A hold in private.privacy_retention_holds persists until deliberately removed, even after review_at. Cascades are blocked by retaining referenced sleep and device rows. Recount after dependencies clear. Investigate persistent exceptions manually.

| Category | Implemented eligibility |
|---|---|
| Soft-deleted sleep and feeding | 30 days after deletion, subject to history, observation, reminder and activity references |
| Sound events and pilot observations | Older than 90 days after end or capture |
| Invitations | More than 30 days after use or expiration, whichever comes first |
| Rights requests | Closed more than 12 months ago |
| Web and native push | Last update or last seen older than 90 days, with activity references protected |
| Live Activity | At expiry, with device cleanup enabled |

Confirm device refresh frequency before enabling pruning. Active care data, dormant households, case correspondence, audit evidence, provider logs, backups and billing records need separately approved limits. Never infer a global purge from these counts.

### Restore drill

1. Maintain an encrypted, access-controlled ledger outside the backup domain. Record completion order, subject, ticket, reviewed household and child arrays, succession map and proof references. Retain only through the approved recovery horizon. Verify integrity and coverage through the incident cutoff with two operators. Missing evidence blocks reopening.
2. Restore into a disconnected environment. Disable credentials, outbound traffic, user access, jobs and push. Check schema versions. Load scripts/restore-erasure.sql into the same postgres session. Begin a transaction and set `SET LOCAL sleepy.restore='offline'`. Execute `select pg_temp.replay_erasure($1,$2,$3,$4,$5)` with bound ledger fields in order. Compare replayed and absent counts against the ledger. Never include bindings in logs.
3. Roll back and quarantine on ambiguity, changed scope, expired proof or a snapshot predating a request. Reconstruct the verified case through the reviewed erasure process with the controller. Never fabricate an Apple proof. Reapply child deletions, membership revocations, restrictions, corrections, subsequent holds and device invalidations separately. Check providers and invalidate restored sessions before releasing access.
4. Prove erased identities and exclusive records are absent, shared history and ownership correct, and cross-family reads denied. Review retention counts, commit only after reconciliation, recheck independently and record two-person sign-off before reconnecting. The synthetic test covers SQL replay only.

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
