# Privacy operations proposal · Controller review

## Lawful basis decisions by purpose

Do not apply a single basis across the service. For each row document the controller’s decision, rationale, necessity, data classes, recipient roles and what happens when processing stops.

| Purpose | Assessment and approval required |
|---|---|
| Account security, sign-in and household invitations | Assess account service necessity and a separate security or abuse-prevention rationale. Confirm the invitation recipient's notice and safeguards. |
| Core child care tracking and household sharing | Identify whose data is being processed and the applicable Article 6 basis for each subject. Assess guardian authority and the possible need for an Article 9 condition. |
| Sleep estimates, optional predictions pilot and sound events | Distinguish essential processing from optional monitoring and experimentation. Assess consent or other grounds separately, document withdrawal where applicable and perform DPIA screening. |
| Notifications and device identifiers | Document user choice, what the platform permission covers, and the basis for token handling and sharing payloads. Assess lock-screen exposure. |
| Subscription administration, support and retention | Distinguish service fulfillment, documented statutory retention and fraud prevention. Confirm external provider roles and necessary fields. |
| Logs, reliability, backups and rights handling | Identify the purpose and necessity for each category, and any statutory obligation. Approve deletion and restoration controls separately. |

## Retention register

The following are proposed triggers. The controller must approve actual periods, maximum periods, exceptions and owners before launch. The source does not establish any blanket automatic purge schedule.

| Record group | Proposed lifecycle trigger and disposition | Controller decision |
|---|---|---|
| Account, profile, Auth identities and sessions | Active account or valid session. Revoke sessions and erase account on verified request. Expire dormant accounts under a documented rule. | Approve dormancy treatment, authentication log retention and security exceptions. |
| Child profiles, sleep, feeding, diaper and settling | Active household use. Review exclusive data on deletion and retained shared data against guardian rights. Cover soft-deleted rows and free text. | Approve ordinary and soft-delete retention, eligible roles and what survives departure. |
| Invitations, push and activity identifiers | Expiry, redemption, revoked permission, invalid endpoint or membership loss. Purge stale identifiers and quarantined legacy rows. | Approve review and purge cadence and any abuse-detection hold. |
| Sound events and pilot prediction observations | End of care purpose or approved pilot. Delete or irreversibly anonymize metrics only when reidentification is addressed. | Approve pilot scope, signal retention, authorization and withdrawal policy. |
| Subscription and webhook metadata | End of purchase reconciliation or documented legal obligation. Minimize identifiers in audit and inbox rows. | Approve legally required billing retention, exceptions and provider deletion schedules. |
| Deletion tickets, rights requests and support | Resolve request, remove unnecessary correspondence and keep only justified evidence. The deletion ticket validity is a workflow limit. | Approve operator, response timing, case retention and evidence rules. |
| Logs, backups and exports | Expire per approved operational need. Users control downloaded copies. Restrict operator-generated exports. | Approve regions, observation and deletion periods, disaster recovery and access review. |

## Deletion and shared child history

- Start from the in-app request or verified rights channel. Assign one accountable owner. Confirm identity through a secure existing channel. Record request, expected date and completion.
- Do not infer that an account creator is the legal guardian. Check authority and exactly which child and household relationships are affected. Obtain guardian or successor evidence proportionate to the dispute. Restrict access during a legitimate dispute where appropriate.
- Apple-linked requests require revocation proof before operator completion. Check the subscription implications and let people know account deletion does not cancel an Apple subscription. Verify related provider steps before considering the request closed.
- Require exact approved household and child scope. Remove sole-family records where appropriate, detach attribution where shared history is retained, and confirm a qualified successor before removing a departing sole owner from a shared household. Escalate disputed ownership, legal holds or contested child rights. Confirm all resulting access and inform the requester of any justified retained records.
- Restore backups in isolation. Reapply verified deletion and access changes since the restore point before making a restored system accessible. Limit restore permissions and record proof of replay. Verify both managed snapshots and restricted recovery copies. No provider retention or deletion guarantee is assumed.

## Rights requests and providers

- Offer a verified channel for access, correction, deletion, restriction, objection and applicable portability. In-app sleep JSON is one input. Review account, child and household information, pilot data, identifiers, subscriptions and processors, and redact other people’s information where appropriate. Provide secure delivery and log the outcome. Set the internal deadlines to meet applicable GDPR deadlines, including the rules for any extension. [GDPR Articles 12–22](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng).
- Inventory Supabase, Vercel, RevenueCat, Apple/APNs, web push and email providers. Assign controller or processor roles per service. Review agreements, subprocessors, transfers, support access, retention, incidents and deletion assistance. For deletion requests, record each external action and any justified retention. Verify rather than assume international transfer safeguards. [GDPR Articles 28 and 44–49](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng).
- Assess whether sleep, feeding, diaper and inferred developmental or health information reveal health status. Confirm Article 6 grounds and any Article 9 condition. Document guardian authority, optional microphone and pilot use, access controls, minimization, and whether a DPIA is required given children, behavioral predictions and background monitoring. If required, complete it before expansion. [GDPR Articles 5–9, 25 and 35](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng).

## Apple App Privacy submission proposal

| Type | Purpose | Linked to a user | Tracking |
|---|---|---|---|
| Name, email address, user ID, device ID | App Functionality | Yes | No evidence found |
| Purchase History | App Functionality | Yes | No evidence found |
| Health, interpreted conservatively for care logs | App Functionality, Product Personalization | Yes | No evidence found |
| Other Data Types, including birth date, roles and measured sound levels where not classified elsewhere | App Functionality, Product Personalization | Yes | No evidence found |
| Other User Content and applicable message category | App Functionality | Yes | No evidence found |
| Product Interaction, Other Usage Data and diagnostics | Confirm SDK, dashboard, pilot and provider collection before submission | Confirm | Confirm |

Raw audio and payment card data have no inspected app collection path. Verify that fact against the release build and Apple’s definitions. Check signed manifests, device identifiers, SDK diagnostics and log drains. Controller approval is required for data types, purposes and linkage, including partner data handling, before this proposal becomes the final disclosure. [Apple App Privacy Details](https://developer.apple.com/app-store/app-privacy-details/).

## Controller approval required

Approve controller identity, contacts, jurisdiction, launch languages, legal bases, guardian and access policy, retention and holds, support and rights owners, processor contracts and transfers, Article 9 and DPIA decisions, backup continuity plans, Plus terms, and final privacy labels. Sign off on both text versions and the live links before publication.
