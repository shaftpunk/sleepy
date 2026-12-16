import "./SplashScreen.css";
import { useTranslation } from "../i18n";

export default function SplashScreen({ duration }: { duration: number }) {
  const { t } = useTranslation();

  return (
    <div className="splash-screen" role="status" aria-label={t("common.loading")}>
      <div className="splash-content" style={{ animationDuration: duration + "ms" }}>
        <svg aria-hidden="true" width="108" height="80" viewBox="0 0 108 80">
          <defs>
            <linearGradient id="sleepy-moon" x2="0.35" y2="1">
              <stop stopColor="#fff2be" />
              <stop offset="1" stopColor="#ffa795" />
            </linearGradient>
            <path id="sleepy-star" d="M0-10Q1-1 8 0Q1 1 0 10Q-1 1-8 0Q-1-1 0-10" />
          </defs>
          <path fill="url(#sleepy-moon)" d="M49 10C16 16 17 65 51 69C65 71 78 62 82 49Q83 45 79 47C54 57 34 33 51 14Q54 9 49 10Z" />
          <use href="#sleepy-star" x="68" y="23" fill="#ffe6b5" />
          <use href="#sleepy-star" transform="translate(88 34) scale(.52)" fill="#fbbadc" />
          <use href="#sleepy-star" transform="translate(15 49) scale(.6)" fill="#d8bdff" />
        </svg>
        <h1>Sleepy<span>..</span></h1>
      </div>
    </div>
  );
}
