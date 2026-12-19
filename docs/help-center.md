# Sleepy help center (/guide/)

Status: prepared on branch `help-center`, not published. Publishing needs owner approval.

## What is where
- `site/guide/`: the English help center as served (16 chapters, search, FAQ, themes, PDF, synthetic screenshots). Web-only: a Vite step copies it into `dist/guide/` for the web build. It is never in `public/`, so it never ships inside the iOS app, and the service worker does not precache it.
- `docs/guide-source/`: the single source of truth (`en.json`, `ui-en.json`, `locales.json`) and the generator and QA scripts from the help-center package (`make.py`, `localize.py`, `qa.cjs`, `capture.cjs`, `print.css`). The text edits made before publication were applied to both `en.json` and `site/guide/index.html`. The PDF was regenerated from the edited page with the package's print settings.
- `vercel.json`: `/guide` redirects to `/guide/`. Vercel serves the folder statically.
- `public/legal/support.html`: a guide link under the Support heading in English and Norwegian.
- App (next app update only): one Settings row, "Help & User Guide", opening `/guide/` like the legal pages (the system browser on iOS). `src/lib/helpGuide.ts` lists published guide languages and falls back to English.

## Publish (after approval)
1. Commit "Add public help center at /guide/" only: cherry-pick it onto `main` and push. Vercel deploys the website. No iOS build is needed.
2. Check signed-out: `/guide`, `/guide/`, `/guide/#plus`, `/guide/Sleepy-Guide-EN.pdf`, `/support#en` and `/support#nb` (guide link).
3. The Settings row ships with the next app build (commit "Add Help & User Guide entry to Settings").

## Adding a language
Translate `docs/guide-source/en.json` and `ui-en.json` into `<code>.json`, capture localized screenshots and regenerate with `localize.py` into `site/guide/<code>/`. Proofread against the app's actual labels. Set `published: true` in `locales.json`, and add the HTML language code (for example `nb`) to `PUBLISHED_GUIDE_LANGUAGES` in `src/lib/helpGuide.ts` in the next app build. Until then the app opens the English guide.

## Before publishing
- Owner decision on the privacy policy sound wording (proposed separately; the guide already describes the current behaviour).
- On a real iPhone: open Settings → Help & User Guide during an active sleep, return to the app, and check that the timer and selected baby are unchanged.
