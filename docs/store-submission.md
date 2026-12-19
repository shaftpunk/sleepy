# Sleepy 1.0 · App Store Connect working copy

Use the existing no.strandeconsulting.sleepy record. These are draft fields for an adult caregiver app. Keep unpublished until the release report gates close.

## Norsk bokmål

**Undertittel** · Søvn og stell i hverdagen

**Promotekst** · Når sov barnet sist? Se dagens søvn og måltider, og del oversikten med dem som passer barnet.

**Beskrivelse**

Med Sleepy kan dere føre en felles logg over søvn, mating og bleieskift. Start en søvnøkt med et trykk, eller legg inn tidspunktet i etterkant. Når noen andre overtar, kan de se hva som har skjedd i løpet av dagen.

Se hvordan søvnen fordeler seg gjennom døgnet. Sleepy bruker tidligere registreringer til å anslå når barnet kan bli trøtt igjen. Anslagene er veiledende. Følg barnets signaler.

Du velger hvem du inviterer til husstanden og hvilken rolle de får. Under Konto kan du be om innsyn eller sletting. Sleepy er laget for voksne og erstatter ikke tilsyn eller medisinske råd.

**Søkeord** · baby,søvnlogg,dupp,hviletid,amming,mating,bleieskift,foreldre,døgnrytme,familie

## English

**Subtitle** · Sleep and daily care

**Promotional text** · When did your baby last nap? See sleep and feeds at a glance and share the day’s care log with the people you choose.

**Description**

Keep sleep, feeds and diaper changes in one shared log. Start a sleep timer with a tap or add the times later. When another caregiver takes over, they can see how the day has gone.

Look back at naps and overnight sleep. Sleepy uses past entries to estimate when your child might be ready to rest again. Treat these times as a guide and follow your child’s cues.

Choose who joins your household and what role they have. Request access to your information or deletion in Account settings. Sleepy is designed for adults and does not replace supervision or medical advice.

**Keywords** · baby,nap,tracker,feeding,diaper,caregiver,routine,parents,bedtime,nursing,log,family

## Review packet

Supply a working synthetic review account in the secure review fields, with no customer records, no expiring invite and no dependence on a personal verification code. Confirm access on the final build. Use fictional records and a separate disposable account for deletion.

Reviewer instructions for the approved build

1. Sign in with the provided details. The example household contains a fictional child and sample history. Open Home to start and end sleep. Open Log to review or correct entries and Insights to view patterns.
2. Open Settings → Family to see roles. Adding a child requires an adult authority statement. Notifications and microphone access are optional. Start sleep before testing local sound monitoring under Settings → Notifications. Stop monitoring afterwards.
3. Open Settings → Account to request access or deletion. Deletion starts a reviewed process. Shared records require a scope check and Apple-linked accounts require fresh Apple authorization.
4. For paid review only, use Settings → Sleepy Plus on iOS as the eligible household account. Select monthly or yearly, then use Restore Purchases after relaunch. Access follows the verified household funding record. Restore must never attach a purchase to an unrelated household. Include the final benefit list, auto-renewal disclosure, review screenshot of the localized offer and working privacy and terms links before submitting either product.

Use the Norwegian storefront to confirm NOK 29/month and NOK 249/year. Capture the price and duration in the system sheet. Use StoreKit sandbox only. Confirm cancellation retains access through expiry, renewal extends it, grace and retry follow provider access, and refunds or revocations reconcile. Retest account switch, multiple homes, offline recovery and a duplicate webhook delivery.

## Assets and metadata

- Capture real final UI in both languages with synthetic data. Suggested sequence is Home, active timer, Log, Insights and Family. Use portrait 1320 × 2868 iPhone and 2064 × 2752 iPad for the two supported families. Check the [Apple screenshot table](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) before upload. Layout QA images are diagnostic only.
- Recommend Lifestyle and an adult audience outside Kids. Complete the rating questionnaire honestly for caregiver sharing, messaging capability, health information, parental controls and external access. Accept the computed rating after review. Adult account eligibility is a separate policy.
- Proposed URLs are [privacy](https://sleepy-vert-ten.vercel.app/privacy), [terms](https://sleepy-vert-ten.vercel.app/terms) and [support](https://sleepy-vert-ten.vercel.app/support). Check signed-out access, #nb and #en, redirects and the native overrides after approval. Contact Lars Marius Strande, Strande Consulting, 833831682, larsmstrande@outlook.com.
- Draft [App Privacy](https://developer.apple.com/app-store/app-privacy-details/) answers for app functionality linked to account include email, names if supplied, user ID, device identifiers where applicable, purchase history, care and sleep data (review Health and Sensitive Info), notes and other user content. Assess birth dates, diagnostics, usage and support separately with provider evidence. Check historical sound metadata separately from on-device audio. Verify no raw recordings leave the device. Confirm all SDK practices before declaring no tracking. Compare the signed privacy report with actual network traffic.
- For [export compliance](https://developer.apple.com/help/app-store-connect/manage-app-information/overview-of-export-compliance/), inventory transport, authentication, crypto dependencies and embedded SDKs in the signed archive. Distinguish server-side Apple signing from shipped code. Complete Apple's questionnaire, retain its decision and supply documentation if required. No exemption or Info.plist declaration assumed.
