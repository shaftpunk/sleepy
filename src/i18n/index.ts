import { useCallback } from "react";

import no from "./no";
import en from "./en";
import da from "./da";
import sv from "./sv";
import fi from "./fi";
import de from "./de";
import es from "./es";
import fr from "./fr";
import it from "./it";
import pl from "./pl";
import type { Language, TranslationKey, Translations } from "./types";
import { LANGUAGES } from "./types";
export { detectLanguage, initialLanguage, isLanguage } from "./detect";
import { useAppStore } from "../stores/appStore";

export type { Language, TranslationKey, Translations };
export { LANGUAGES };

export const RESOURCES: Record<Language, Translations> = { no, en, da, sv, fi, de, es, fr, it, pl };

export const LOCALES: Record<Language, string> = {
  no: "nb-NO", en: "en-GB", da: "da-DK", sv: "sv-SE", fi: "fi-FI",
  de: "de-DE", es: "es-ES", fr: "fr-FR", it: "it-IT", pl: "pl-PL",
};

// Native names shown in the language picker; never translated.
export const LANGUAGE_NAMES: Record<Language, string> = {
  no: "Norsk", en: "English", da: "Dansk", sv: "Svenska", fi: "Suomi",
  de: "Deutsch", es: "Español", fr: "Français", it: "Italiano", pl: "Polski",
};

/** BCP 47 tag for the HTML lang attribute. */
export function htmlLang(lang: Language): string {
  return lang === "no" ? "nb" : lang;
}

type Params = Record<string, string | number>;

function lookup(resource: Translations, key: string): string | undefined {
  let node: unknown = resource;

  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }

  return typeof node === "string" ? node : undefined;
}

// Minimal ICU plural support: "{count, plural, one {# dzień} few {# dni} other {# dni}}".
// `#` is replaced by the locale-formatted number. Exact matches use "=0", "=1" ...
const PLURAL = /\{(\w+), plural,((?:\s*(?:=\d+|zero|one|two|few|many|other)\s*\{[^{}]*\})+)\s*\}/g;
const BRANCH = /\s*(=\d+|zero|one|two|few|many|other)\s*\{([^{}]*)\}/g;

function pluralize(template: string, lang: Language, params?: Params): string {
  if (!template.includes(", plural,")) return template;
  return template.replace(PLURAL, (match, name: string, body: string) => {
    if (!params || !(name in params)) return match;
    const raw = params[name];
    // Counts are normally numbers; a preformatted value still renders, using "other".
    const value = typeof raw === "number" ? raw : Number(String(raw).replace(/[\s\u00a0\u202f]/g, "").replace(",", "."));
    const branches = new Map([...body.matchAll(BRANCH)].map(m => [m[1], m[2]]));
    const numeric = Number.isFinite(value);
    const category = numeric ? new Intl.PluralRules(LOCALES[lang]).select(value) : "other";
    const chosen = (numeric ? branches.get("=" + value) : undefined) ?? branches.get(category) ?? branches.get("other") ?? match;
    return chosen.replace(/#/g, typeof raw === "number" ? new Intl.NumberFormat(LOCALES[lang]).format(raw) : String(raw));
  });
}

function interpolate(template: string, params?: Params): string {
  if (!params) return template;

  return template.replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match
  );
}

// Falls back to English, then the raw key. English is always complete (checked at
// compile time via `satisfies Translations`), so the raw-key case should never
// actually surface to a user. `key` is typed as TranslationKey, so a typo'd key is
// a compile error rather than a silent runtime fallback.
export function translate(lang: Language, key: TranslationKey, params?: Params): string {
  const resource = RESOURCES[lang] ?? en;
  const own = lookup(resource, key);
  const template = own ?? lookup(en, key) ?? key;
  return interpolate(pluralize(template, own === undefined ? "en" : lang, params), params);
}

export function useTranslation() {
  const lang = useAppStore((state) => state.language);

  // Stable across renders as long as `lang` doesn't change — components
  // that (correctly or not) list `t` in a useEffect/useCallback dependency
  // array won't re-run on every render just because a new closure was
  // created. Without this, any effect that both reads `t` and sets state
  // unconditionally would loop forever (new render -> new `t` -> effect
  // re-fires -> setState -> new render -> ...).
  const t = useCallback(
    (key: TranslationKey, params?: Params) => translate(lang, key, params),
    [lang]
  );

  return { t, lang, locale: LOCALES[lang] };
}
