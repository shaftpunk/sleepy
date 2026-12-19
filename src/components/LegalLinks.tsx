import { Capacitor } from "@capacitor/core";
import { useTranslation } from "../i18n";
import { httpsDestination } from "../lib/httpsDestination";

const destinations = [
  ["privacy", "settings.privacy", import.meta.env.VITE_SLEEPY_PRIVACY_URL],
  ["terms", "settings.terms", import.meta.env.VITE_SLEEPY_TERMS_URL],
  ["support", "settings.support", import.meta.env.VITE_SLEEPY_SUPPORT_URL],
] as const;

export function LegalLinks({ policyOnly = false }: { policyOnly?: boolean }) {
  const { t, lang } = useTranslation();
  // The published legal pages are Norwegian and English only. Other languages link to
  // English until owner-approved translations are published.
  const anchor = lang === "no" ? "nb" : "en";
  const native = Capacitor.isNativePlatform();
  return <nav className="settings-legal-links" aria-label={t("settings.aboutTitle")}>
    {destinations.filter(([path]) => !policyOnly || path !== "support").map(([path, label, override]) => {
      const base = native ? "https://sleepy-vert-ten.vercel.app" : "";
      const href = httpsDestination(override) || `${base}/${path}#${anchor}`;
      return <a key={path} className="settings-index-row settings-inline-link"
        href={href} target={native ? "_blank" : undefined} rel={native ? "noopener noreferrer" : undefined}>
        <span>{t(label)}</span><span aria-hidden="true">&rsaquo;</span>
      </a>;
    })}
  </nav>;
}
