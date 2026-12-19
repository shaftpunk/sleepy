# Mandatory Sleepy Plus release gate

**Paid launch NO-GO.** This gate supplements the [launch report](launch-report.md) and supersedes its earlier entitlement assessment. Never take test success as permission to activate. Both the checked-in client compatibility switch and the new database gate default to off. An off build is unsuitable for paid distribution.

## Feature inventory

The [registry](../src/entitlements/features.json) and [product allocation](product-review.md) are unchanged. The table describes the enforced candidate. With enforcement off, all implemented paid surfaces remain available to otherwise authorized users. The dev-only Free/expired preview only narrows access. It cannot grant Plus. No storage value changes the server tier.

Test references below use M for the registry matrix in tests/entitlements.test.cjs, B for the isolated browser suite in tests/mobile-layout.cjs, D for tests/entitlement-db.test.cjs, L for tests/live-activity.test.cjs, N for tests/sound-native.test.cjs and tests/sound-status-lease.test.cjs, and R for tests/prediction-reminder.test.cjs. M covers 13 features × three tier states × both enforcement modes. B uses actual React screens and simulated service responses in English and Norwegian.

| Feature | Tier | Implementation and UI | Backend | Locked preview | Bypass or limitation | Tests |
|---|---|---|---|---|---|---|
| core_tracking | Free | Home and Log, start, stop, edit, feeding, diapers and settling | Existing role and child RLS | Full | No paid condition. A viewer cannot become a writer | M, D, Home and settling tests |
| basic_history | Free | Raw records and history editing under existing roles | Existing RLS | Full | Raw history intentionally stays accessible after expiry | M, history tests |
| basic_analysis | Free | Weekly summary, seven-day rhythm, elapsed times and age guidance | Raw RLS data, local calculation | Full | Chart expansion previously exposed longer periods | M, B, rhythm tests |
| basic_live_activity | Free | Timer and authorized wake actions | Existing activity proof and sleep authorization | Full | Basic presentation survives smart downgrade | M, L |
| notifications | Free | Standard sleep and feeding alerts, permission controls | Existing membership, preferences and authenticated scheduler | Full | Predictive reminders handled separately | M, push and phase 1 tests |
| family | Plus | New invitations and explicit family alerts in Settings. Existing members, role management, exit and child creation remain accessible | Invitation insert and redemption trigger checks destination funding. Family endpoint filters linked households by sender membership and funding | Invitation label links to Plus. Join remains visible for a funded destination | Previously direct RPC, stale invite, alternate household and cross-household fanout. Paid UI uses active household | M, B, D. Real push delivery pending |
| sound_monitoring | Plus | Home panel, settings, browser capture, native start, reconciliation and pending-start cancellation | Native issue and revalidation require a funded membership linked to the child. Privacy collection hold remains independent | Settings link, existing Stop stays usable | Previously saved toggle and direct sound settings bypassed the Home link. A modified client can use its own microphone | M, B, N, D |
| sound_activity | Plus | Completed sleep modal mounts timeline and fetches metadata only when allowed | Restrictive read and insert policies in addition to child RLS. Cloud writes remain held | Label and Plus link | Previously modal and direct table reads. No automatic data deletion on downgrade | M, B including absence of fetch, D |
| smart_live_activity | Plus | Native estimates and classification removed on downgrade. Fresh presentations carry the verified end when finite | Estimate computed locally. No paid result RPC | Basic timer | Previously still delivered forecast to the extension. Offline OS state needs device proof | M, L, signed device pending |
| advanced_analysis | Plus | Personalized onset, adaptive clock, active estimate, today's plan, comparisons, patterns, historical probabilities and settling analysis | Local engine on authorized raw records | Age guidance and Plus link | Deep links, open clock sheet, sample count and active detail guarded. Client code is distributable | M, B, predictor and classification suites |
| full_history | Plus | Longer visual trends, 30 days, 15 weeks and rhythm pagination | Local visualization of authorized raw records | Seven days with Plus link | Former second expansion path closed. Downgrade shrinks open chart | M, B |
| export | Plus reserved | Enhanced reports do not ship. Raw JSON download is Free in Account | Existing role-scoped sleep read and separate rights RPC | No enhanced report advertised | No enhanced endpoint exists. Future enhanced export needs a release test before shipping | M, B account controls, settings tests |
| smart_insights | Plus | Continuity changes, recurring slots, opt-in preparation reminders | Local calculations and OS queue | Weekly summary, reminder label and Plus link | Stored preference cannot schedule without access. Known expiry limits preserved and new requests | M, R, Insights tests |

Account deletion, Apple authorization revocation, privacy requests and legally required access stay outside the commercial policy. No downgrade code deletes care data, memberships or user preferences. Creation of shares is evaluated for the destination household. An invited user needs no separate purchase. A child-scoped sound event has no household column, so the server requires at least one funded household linked to both that child and the caller. Family delivery is limited to the sender's eligible linked households. Standard automated alerts remain Free. Explicit family alert sending was classified as sharing.

## Authority and remaining limits

- Authenticated resolve_household_entitlements is the tier source. Account, session generation, baby and household must match. Membership updates and foreground checks refresh the context, with 60-second polling as fallback. Resolution expires independently of a stalled request at the earliest of server recheck, finite access end and five minutes. Unknown status with enforcement on retains Free functionality. No RevenueCat client receipt, URL parameter, CSS state or saved tier is authoritative.
- The private database predicate mirrors production-only active grants and current verified funding with purchaser membership. The service-only plus_child_scopes RPC has no client grant. Keep the resolver and predicate in parity when funding rules change. The new migration must precede either updated Edge Function even during compatibility mode.
- The production app routes through Home, Log, Insights and Settings. Legacy History redirects, /analysis redirects home, and direct Settings URLs use the same controls. Admin prediction reporting and research authorization are separate. Neither can be unlocked with Plus. Existing raw records are not a paid API. A modified or old client can compute statistics from data the caregiver is entitled to read. This implementation cannot guarantee secrecy of local algorithms or recall already delivered results.
- No ordinary Free bypass was reproduced for the tested enforced routes. Remaining exposure includes old compatibility builds, previously rendered OS content, delayed membership or refund signals, and the interval before a device receives a revocation. A suspended app cannot instantly retract an already scheduled notification. Verify background cancellation, stale widgets, microphone stop, account switches and reconnect in person. Require a supported-build rollout strategy before selling. If immediate offline revocation or exclusive computation is required, further architecture work is needed.

## Reproducible verification

Use a clean checkout, Node 24 and npm ci. Supply an isolated PGlite module path through SLEEPY_TEST_PGLITE. Run the following without live credentials or customer data.

```powershell
node --test "tests/*.test.cjs"
node tests/mobile-layout.cjs $PlaywrightPath --entitlements-only
node tests/mobile-layout.cjs $PlaywrightPath --entitlements-only --paid-gate
npm run lint
npm run build
npx vite build --mode native
$entries = Get-ChildItem supabase/functions/*/index.ts | ForEach-Object { $_.FullName }
deno check --no-lock --node-modules-dir=none $entries
```

For native asset verification use the existing approved public client build variables. The browser harness intercepts only the local browser module for the enabled run. The server test toggles the operator row only inside an in-memory database. No Vite environment variable, query parameter or local preference activates a paid build. The two payment products, restore, identity fencing, grace, billing failure, refunds, renewal chains, purchaser removal, sandbox exclusion, authenticated retries, duplicate delivery and out-of-order reconciliation have synthetic coverage in revenuecat, subscription-client, subscription-db, subscription-server and apple-subscription-chain tests. Real storefront and provider results remain pending.

## Results and iPhone sign-off

Local implementation c768ae7 passed 533 automated tests with zero skips, both browser modes, TypeScript, ESLint, production and native web builds, and Deno checks of ten Edge Functions. The Swift changes have not been compiled or signed on Windows. The earlier launch report's full three-skin layout figures predate this change. Rerun the full release matrix on the activation candidate.

Record date, build, iOS version, environment, tester and redacted pass/fail evidence for each item. Use the existing no.strandeconsulting.sleepy application only. Do not test with real purchases or production customer accounts.

1. Use a signed internal build, synthetic households A and B, an unrelated account and a second caregiver. Use Apple's sandbox purchase environment. Confirm the sheet explicitly indicates sandbox before any confirmation. Abort if uncertain. Test both languages. Verify the production resolver gives Free for sandbox-only receipts even when RevenueCat CustomerInfo reports Plus.
2. Check offering default, entitlement plus, $rc_monthly → sleepy_plus_monthly and $rc_annual → sleepy_plus_yearly. Compare product.priceString to the Apple sheet and the Norwegian storefront targets of NOK 29 and NOK 249. Cancel each sheet once and verify no funding. Complete each plan with separate sandbox identities. Verify the correct package, renewal date, authenticated event receipt, scoped funding and zero production access from sandbox.
3. In an isolated backend only, use a separately authorized, time-limited synthetic grant for A to exercise the enforced paid UI. Never relabel sandbox receipts as production. Verify A's viewer sees insights but cannot edit, B stays Free and the purchaser cannot fund B with Restore. Switch accounts during refresh. Remove the purchaser and then the viewer in separate fixtures. Verify loss of access and unchanged role permissions.
4. Reinstall, sign in as the original purchaser and restore. Check that restore creates neither an extra subscription nor a new household assignment. Test cancellation through Apple subscription management, accelerated renewal, expiration, refund/revocation, retry, grace and recovery. Compare each event with fresh provider state and the sandbox funding record. Test duplicate and older events against synthetic infrastructure. No access beyond a verified period without another valid source.
5. With temporary authorized access, expand history, open a premium sheet, start monitoring, schedule a preparation alert and start a smart Live Activity. Let access end in foreground and again while locked. Check the clock, direct links, cached views, old invitations, audio shutdown, widget and pending notification after reconnect. Verify logging, basic timer, raw download, deletion and rights requests still work. Compare pre/post record counts. Repeat offline and verify no indefinite grant.
6. Verify the final signed build on the original backend, including native asset identity, webhook authentication, scheduled reconciliation and absence of test overrides. A grant-based UI test alone does not prove StoreKit-to-production fulfillment. Keep NO-GO until the owner accepts provider evidence, client rollout protections, device results and remaining local-computation limitations.

## Activation and rollback

**Do not run production writes now.** Require all launch gates, signed sandbox evidence and separate explicit owner activation approval. No paid approval is implied by App Store or migration approval.

1. Follow the launch report's ledger reconciliation first. Verify the original project, reviewed backup and all earlier migrations through 20261218130000. From a clean export, rehearse the following against staging, using an explicitly targeted postgres operator session and verified project reference. Record the migration in the deployment ledger through the approved process. Never use a blanket push.

```powershell
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261219100000_plus_gate.sql
npx supabase functions deploy family-message --project-ref $ProjectRef
npx supabase functions deploy sound-monitor-status --project-ref $ProjectRef
```

2. Verify exactly one false row with `select enabled from private.plus_gate where singleton`. Verify permissions, RLS, both handlers, RevenueCat webhook, subscription-reconcile and subscription-maintenance. Test with server enforcement on and off in isolation. Hold public sales. Keep the original project and app identity. Inventory older clients and cached web deployments. Block paid go-live if unrestricted clients remain supported.
3. The client change is a reviewed source change in src/entitlements/features.ts from `export const ENTITLEMENT_ENFORCEMENT_ENABLED = false;` to `export const ENTITLEMENT_ENFORCEMENT_ENABLED = true;`. No local storage or environment flag can do this. Run both browser modes against the off source before changing it. Update the compatibility-default assertions for the activation branch while retaining explicit both-mode tests. Run the full suite, lint and builds. Verify the enabled release without browser interception. Produce the signed IPA with diagnostics off and upload off. Require separate distribution approval.
4. In the approved cutover window, with sales still held, use an operator transaction on the verified original database. Check exactly one returned row before committing. Roll back if absent or unexpected.

```sql
begin;
set local lock_timeout = '3s';
update private.plus_gate set enabled=true where singleton and not enabled returning enabled;
-- Inspect the single true row before commit.
commit;
```

5. Release the reviewed enabled client using the existing release process. Check Free, paid, expired and unrelated households, direct endpoints and notification health. Do not open sales until those checks pass. The backend row alone cannot disable locally calculated features in an older client.
6. On failure pause sales, restore compatibility with `update private.plus_gate set enabled=false where singleton returning enabled` in a reviewed transaction and redeploy the previous verified off web build. Halt phased iOS distribution and issue an approved replacement build with the constant false. Installed iOS clients cannot be rolled back remotely by this SQL. Keep membership RLS, privacy holds, payment history, grants and user data intact. Never downgrade a handler to bypass authorization. Reconcile pending purchases before reopening.
