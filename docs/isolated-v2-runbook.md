# Sleepy V2 isolated test setup

Local changes based on 7d19f24. **Do not use the old preview for test writes.** It predates these guards and inherits live settings. Do not use ordinary npm run dev with the existing .env. The dedicated sleepy-v2-test project is provisioned. Skip section 1 for this project. Never rerun the fixture on it.

## Verified state · 13 December 2026

- Project eegkbjvnxhiovislzcbo matched the exact CLI project name and was separate from the linked source. The project was empty before provisioning. Recheck that identity before every administrative change. Never use an unqualified linked command to write.
- A schema-only catalog export of the 10 base tables plus 14 tracked migrations was tested locally and applied in one transaction. The base contained the extra profile RPC and notification columns. The legacy notification webhook was excluded. No production rows, secrets or billing integrations were copied. This is a snapshot, not a CLI migration ledger. Reconcile before later migrations.
- 26 application tables have RLS. No legacy delivery trigger, outbound extensions or deployed Edge Functions. Public signup and anonymous login disabled. Password sign-in verified. Check for integration drift after every project change. The marker cannot detect all external configuration.
- Five test accounts, two families, three babies, 67 sleep rows, one confirmed interruption and one pilot. The guest has been revoked. Client and account files are already in the Windows user profile outside Git. Do not send their contents to logs.
- The authenticated suite passed against the real service, including the guest session after revocation. Isolated web and native web builds passed against the real marker with production values deliberately inherited and excluded from the generated JavaScript.
- Branch-scoped Preview values and GitHub Actions variable and secret are configured. Signing secret names verified only. No new deployment or workflow run. The old remote workflow at 7d19f24 uploads automatically. Do not dispatch it.

## 1. Create the permanent boundary

1. Supabase Dashboard → New project → choose your organization, name sleepy-v2-test, select a suitable EU region and save a new database password in the organization vault. Review recurring cost before confirming. Use a dedicated project because the linked project is live, the second project is inactive, and a fresh migration replay lacks the historical base tables. Do not restore a production backup or reuse signing secrets, users, push credentials or storage. Keep the existing CLI link unchanged.
2. In the new project, disable public signup and anonymous sign-ins. Keep password login for manually provisioned users. Leave external email/SMS, schedules, outbound webhooks, billing integrations and push delivery disabled. Use separate test callback URLs only. Record the test Project ID (ref) and the **publishable** key from Settings → API Keys in a local password manager. No service-role or secret key is needed by the app or tests.
3. Have the database owner provide a reviewed **schema-only** baseline matching the tracked migrations through 20261213100000. With Docker running, from the already linked source directory the read-only export is:

       node_modules/.bin/supabase.cmd db dump --linked --schema public,private --file "$HOME/sleepy-schema-review.sql"

   Keep the output outside Git, access-restricted and never paste it into chat. Follow only the schema portion of [Supabase's CLI guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore). No data dump, roles dump, Vault contents, auth identities, storage, migration rows or production URLs. Review before import. Remove embedded keys, hardcoded live URLs and outbound integrations, especially the notify_sleep_event destination from 20260921120000. Keep the sleep_notify_event trigger disabled. Review grants, owners, SECURITY DEFINER search paths, RLS, extensions, auth.users profile trigger, publication membership and any functions outside public/private separately. A public/private export cannot establish all of these. Provision only required extensions and reviewed non-system definitions. No unattended migration replay or database push.
4. On the **new test project only**, restore the reviewed schema from a secured shell with PostgreSQL tools. Use the dashboard's session-pooler host, port and username for this test project. Verify the username ends in the new test ref. Let psql prompt for the password.

       psql -X -W -h TEST_POOLER_HOST -p 5432 -U postgres.TEST_REF -d "dbname=postgres sslmode=require" --single-transaction --set ON_ERROR_STOP=1 --file "$HOME/sleepy-schema-review.sql"

   Verify installed objects and grants, including public.sleep, auth profile initialization, private helpers, prediction views, reporting, settling, breaks and entitlement RPCs. Reconcile the schema snapshot with the migration history before any future migration. Never apply the untracked traffic migration. Enable Realtime only for the matching reviewed tables. Do not deploy copied Edge Function secrets. The initial isolated app can test database behavior without notification delivery. Separately review server functions and supply test-only destinations before any delivery tests.
5. Authentication → Users → Add user → Create new user, auto-confirm without sending mail. Create exactly sleepy-a@example.com, sleepy-b@example.com, sleepy-care@example.com and sleepy-view@example.com. Use distinct random passwords. In the test SQL editor verify the project ID again, then run [isolated-fixture.sql](../scripts/isolated-fixture.sql) once. It requires four exact accounts and no households, babies or sleep rows. It disables the legacy sleep delivery trigger locally in that transaction and refuses detected active outbound triggers. Never install it in shared migrations. After success create a **fifth** auto-confirmed user sleepy-guest@example.com for the invitation test. Do not give admin roles to any account.
6. Synthetic A has an owner, invited caregiver and viewer, Clover with 21 days plus an interrupted episode, Mint with sparse history, a diaper change, successful settling and sound levels. A has a 90-day local beta grant and a pilot row. The resolver's production environment label here is a test database enum value only. Synthetic B is a separate Free, non-pilot owner with Sage. Neither experimental build switch nor subscription enforcement is enabled. Enrollment tests check SQL access only.

## 2. Local authenticated checks

Node 24. Create two private files **outside the repository**. In $HOME/sleepy-v2-client.env put SLEEPY_TEST_REF and SLEEPY_TEST_PUBLISHABLE_KEY as NAME=value lines. In $HOME/sleepy-v2-accounts.env put SLEEPY_PASSWORD_A, SLEEPY_PASSWORD_B, SLEEPY_PASSWORD_CARE, SLEEPY_PASSWORD_VIEW, SLEEPY_PASSWORD_GUEST. Quote passwords. Never pass the account file to a build or share it with Vercel or Actions.

    node --env-file="$HOME/sleepy-v2-client.env" --env-file="$HOME/sleepy-v2-accounts.env" scripts/check-isolated.mjs

This makes real Auth and PostgREST calls only after the project and marker checks. Run before family testing. It writes a synthetic diaper row, a static observation without predictions and a guest invitation. No admin token. The owner and guest must be distinct. When prompted, the test operator may revoke **only the disposable guest** in the test SQL editor after confirming the project. The following statement depends on the test-only marker and should affect exactly one row.

    delete from public.household_members m
    using public.households h, auth.users u
    where public.sleepy_test_marker()='sleepy-isolated-v2'
      and m.household_id=h.id and h.name='Synthetic A'
      and m.user_id=u.id and u.email='sleepy-guest@example.com'
      and m.role='caregiver';

The same JWT must lose access within five minutes. Record only pass/fail and phase. This checks export source rows, not file delivery. Do not run against a shared project. For local web testing in a fresh browser profile use a separate port to avoid old service workers:

    node --env-file="$HOME/sleepy-v2-client.env" node_modules/vite/bin/vite.js --mode isolated --port 5199 --strictPort

## 3. Preview and TestFlight

- Review and push the guarded changes to feat/restore-premium-analysis only after approval. Record the resulting SHA. Commit 7d19f24 alone has no safeguards. Keep main unchanged.
- Vercel → Sleepy → Settings → Environment Variables. Set SLEEPY_TEST_REF and SLEEPY_TEST_PUBLISHABLE_KEY for Preview only on this branch. Confirm system environment variables are exposed so VERCEL_ENV identifies Preview. Leave production untouched. All Preview builds containing this guard require a verified test target. Vite ignores inherited VITE_* values for isolated builds. For stronger separation use a dedicated Vercel project with no production credentials. After authorized deployment verify the exact SHA, check requests in a fresh browser profile and stop on any live origin. Old previews remain unsafe for writes.
- GitHub → Settings → Secrets and variables → Actions. Add SLEEPY_TEST_REF as a repository variable and SLEEPY_TEST_PUBLISHABLE_KEY as an Actions secret. Do not change VITE_SUPABASE_* or add test passwords. Retain existing signing secrets BUILD_CERTIFICATE_BASE64, P12_PASSWORD, BUILD_PROVISION_PROFILE_BASE64, BUILD_WIDGET_PROVISION_PROFILE_BASE64. Check matching valid profiles for no.strandeconsulting.sleepy and no.strandeconsulting.sleepy.widgets, Apple sign-in, APNs and team. App and widget version 1.0, build GITHUB_RUN_NUMBER. Verify the next number is unused. No local signing on Windows.
- GitHub Actions → iOS App Store release → Run workflow → select **feat/restore-premium-analysis**, verify guarded SHA, leave both checkboxes off. The default branch workflow may show only its existing diagnostics input. An omitted upload input is false for this branch. **Never select main** because its existing release workflow automatically uploads. If the chosen SHA lacks the guard, stop. The branch creates a signed artifact, verifies its embedded test host and skips App Store Connect. No workflow was dispatched here. For stronger control restrict signing access to reviewed runs.
- Use a dedicated test phone or clean test installation, never install over a caregiver's unsynced production app. Same app ID and APNs environment. Test Live Activity wake commands use separate Keychain storage and verify the test host. Validate permission denial, session change, microphone stop, widget link from Settings and cold start, Files export, offline replay and two devices with the [family checklist](iphone-closed-test.md). Delivery through APNs and test Apple login need independent configuration. An App Store IPA cannot be sideloaded as a development build.
- **Stop before TestFlight upload.** Only after explicit approval, verify APP_STORE_CONNECT_ISSUER_ID, APP_STORE_CONNECT_KEY_ID and APP_STORE_CONNECT_PRIVATE_KEY, review distribution groups, select the same reviewed branch and enable upload_testflight for a new run if the input is available. Otherwise prepare a separately approved upload of the verified artifact on macOS. Never substitute the main workflow.

## Evidence and limits

The test marker checks an operator-provisioned project, not a substitute for RLS. Build validation rejects the linked project fingerprint, custom endpoints, secret keys and failed marker requests. Local PGlite tests exercise fixture setup, idempotence refusal, roles and blocked webhook. Simulated successful marker builds tested conflict with inherited VITE settings. Signed IPA, physical-device behavior and production upgrades remain unverified.
