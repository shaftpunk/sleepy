# Sleepy localization (branch `i18n-ten-languages`)

Languages: Norwegian Bokmål (`no`, source of truth), English (`en`), Danish (`da`), Swedish (`sv`), Finnish (`fi`), German (`de`), Spanish (`es`), French (`fr`), Italian (`it`), Polish (`pl`).

## How it works
- One translation system: `src/i18n/<code>.ts`, each `satisfies Translations`, so a missing or extra key fails the TypeScript build.
- Plurals: `{count, plural, one {…} few {…} many {…} other {…}}` inside a string, resolved with `Intl.PluralRules` for the selected language. `tests/i18n.test.cjs` requires every plural category of each language.
- Formats: dates, times, weekdays, months, numbers and percentages use `LOCALES[lang]` through `Intl`. Durations come from translated templates.
- Language choice: a saved choice always wins. Installations that were already in use keep their language (English if none was saved). Only fresh installs start in the device language, falling back to English.
- Native: `ios/App/SleepyWidgets/<lang>.lproj/Localizable.strings` (Live Activity and widget) and `ios/App/App/<lang>.lproj/InfoPlist.strings` (microphone permission), registered in the Xcode project. Norwegian uses the folder `nb.lproj`.

## Pricing
- Prices are always the App Store `priceString` from RevenueCat, so the storefront decides the currency, not the app language.
- The annual saving line is computed from the two store prices only when both share one currency. It is rounded down and hidden otherwise. No client-side conversion.
- Product IDs, offerings, entitlements and backend subscription logic are unchanged. Norway stays NOK 29 / NOK 249 (App Store Connect configuration).

## Checks
- `node --test tests/i18n.test.cjs tests/pricing.test.cjs`
- `node tests/mobile-layout.cjs <playwright> --all-languages [--langs=de,fi] [--quick]`: the generic layout sweep in all ten languages, both themes and 320/375/390/430 px. It also checks for raw keys, unresolved placeholders, and clipped or truncated text. Screenshots are kept at 390 px.

## Needs owner decisions before release
1. **Legal texts** (`docs/i18n/legal/<lang>.md`): drafts for owner (ideally legal) review. They are not published. The app links non-Norwegian languages to the English pages until translations are approved. Each file ends with "Points for review", for example local consumer law, the local data protection authority and dispute bodies.
2. **App Store metadata** (`docs/i18n/app-store/<lang>.md`): ready to paste. Spanish and French have price placeholders; other files quote NOK. Fill in the storefront prices if the app is released in those countries.
3. **Availability and prices**: the app is sold in Norway only. Other storefronts need App Store Connect availability and price decisions. No change has been made.
4. **Push notifications**: the server sends fixed Norwegian/English text. Per-language pushes need a server change (APNs localization keys whose strings ship in the app). Deploy only after the app build containing those strings is widely installed. Not implemented.
5. **Terminology**: each translator listed uncertain terms in their report, for example "settling", "Sleep Wave", and household roles. A native-speaker review is recommended before release.
