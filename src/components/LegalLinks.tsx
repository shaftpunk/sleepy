import { Capacitor } from "@capacitor/core";
import { useTranslation } from "../i18n";
import { guidePath } from "../lib/helpGuide";
import { httpsDestination } from "../lib/httpsDestination";

const SITE = "https://sleepy-vert-ten.vercel.app";

const destinations = [
  ["privacy", "settings.privacy", import.meta.env.VITE_SLEEPY_PRIVACY_URL],
  ["terms", "settings.terms", import.meta.env.VITE_SLEEPY_TERMS_URL],
  ["support", "settings.support", import.meta.env.VITE_SLEEPY_SUPPORT_URL],
] as const;

export function LegalLinks({ policyOnly = false, guide = false }: { policyOnly?: boolean; guide?: boolean }) {
  const { t, lang } = useTranslation();
  // The published legal pages are Norwegian and English only. Other languages link to
  // English until owner-approved translations are published.
  const anchor = lang === "no" ? "nb" : "en";
  const native = Capacitor.isNativePlatform();
  // Same external-document navigation as the legal pages: the system browser on iOS.
  const base = native ? SITE : "";
  const external = { target: native ? "_blank" : undefined, rel: native ? "noopener noreferrer" : undefined };
  return <nav className="settings-legal-links" aria-label={t("settings.aboutTitle")}>
    {guide && <a className="settings-index-row settings-guide-link" href={base + guidePath(anchor)} {...external}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6.5C10.5 5 8 4.5 4 4.5v13c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2v-13c-4 0-6.5.5-8 2Zm0 0v13" /></svg>
      <span>{t("settings.helpGuide")}</span><span aria-hidden="true">&rsaquo;</span>
    </a>}
    {destinations.filter(([path]) => !policyOnly || path !== "support").map(([path, label, override]) => {
      const href = httpsDestination(override) || `${base}/${path}#${anchor}`;
      return <a key={path} className="settings-index-row settings-inline-link" href={href} {...external}>
        <span>{t(label)}</span><span aria-hidden="true">&rsaquo;</span>
      </a>;
    })}
  </nav>;
}
