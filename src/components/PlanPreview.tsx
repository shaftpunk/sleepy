import { Link } from "react-router-dom";
import { useTranslation } from "../i18n";
import { ageInDays } from "../analytics/localDate";
import { getGuidelineForAgeDays } from "../analytics/sleepGuidelines";
import { formatDuration } from "../lib/format";
import { useFeatureLocked } from "../entitlements/preview";

export default function PlanPreview({
  birth,
  now,
  upgrade = true,
}: {
  birth?: string | null;
  now: number;
  upgrade?: boolean;
}) {
  const { t, lang } = useTranslation();
  const locked = useFeatureLocked();
  const result = getGuidelineForAgeDays(ageInDays(birth, now));
  const age = result.status === "found" ? result.guideline : null;
  return (
    <section className="plan-guide">
      {age?.wakeWindowMin != null && age.wakeWindowMax != null && (
        <p>
          {t("sleepInsights.ageRange", {
            min: formatDuration(age.wakeWindowMin, lang),
            max: formatDuration(age.wakeWindowMax, lang),
          })}
        </p>
      )}
      {upgrade && locked("advanced_analysis") && (
        <>
          <p>{t("sleepInsights.plusGuide")}</p>
          <Link className="secondary-button" to="/settings/plus">
            Sleepy Plus
          </Link>
        </>
      )}
    </section>
  );
}
