import AppVersion from "../components/AppVersion";
import { useTranslation } from "../i18n";
import { SettingsScreen } from "./Settings";
import { LegalLinks } from "../components/LegalLinks";

export default function About() {
  const { t } = useTranslation();
  return <SettingsScreen title={t("settings.aboutTitle")}>
    <div className="about-page settings-about-content">
      <AppVersion />
      <LegalLinks />
    </div>
  </SettingsScreen>;
}
