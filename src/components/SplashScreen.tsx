import "./SplashScreen.css";
import { useTranslation } from "../i18n";

export default function SplashScreen({ duration }: { duration: number }) {
  const { t } = useTranslation();

  return (
    <div className="splash-screen" role="status" aria-label={t("common.loading")}>
      <div className="splash-content" style={{ animationDuration: duration + "ms" }}>
        <img className="splash-app-icon" src="/icons/icon-192.png" width="80" height="80" alt="" aria-hidden="true" />
        <h1>Sleepy<span>..</span></h1>
      </div>
    </div>
  );
}
