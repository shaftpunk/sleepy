// Help center languages published under /guide/<code>/ (HTML language codes, e.g. "nb").
// English lives at /guide/ and is the fallback for every other language until its
// reviewed translation is published. The hosted guide is the single source of truth.
export const PUBLISHED_GUIDE_LANGUAGES: readonly string[] = [];

export function guidePath(htmlLang: string, published: readonly string[] = PUBLISHED_GUIDE_LANGUAGES): string {
  return htmlLang !== "en" && published.includes(htmlLang) ? `/guide/${htmlLang}/` : "/guide/";
}
