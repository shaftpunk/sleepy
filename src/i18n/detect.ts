import { LANGUAGES, type Language } from "./types";

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

/** First supported language from the device's preferred languages, else English. */
export function detectLanguage(preferred: readonly string[] | undefined): Language {
  for (const tag of preferred ?? []) {
    const base = tag.toLowerCase().split(/[-_]/)[0];
    if (base === "nb" || base === "nn" || base === "no") return "no";
    if (isLanguage(base)) return base;
  }
  return "en";
}

/**
 * The language to start with. A saved choice always wins. Installations that
 * were already in use before language detection existed keep English (their
 * previous default) so nobody's app changes language on update; only fresh
 * installations follow the device language.
 */
export function initialLanguage(storage: Pick<Storage, "getItem" | "setItem" | "length" | "key">,
  preferred: readonly string[] | undefined): Language {
  const saved = storage.getItem("sleepy_language");
  if (isLanguage(saved)) return saved;
  let existing = false;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i) ?? "";
    if (key === "sleepy_current_baby_id" || /^sb-.*-auth-token$/.test(key)) existing = true;
  }
  if (existing) {
    try { storage.setItem("sleepy_language", "en"); } catch { /* Keep the in-memory default. */ }
    return "en";
  }
  return detectLanguage(preferred);
}
