import WhatIf from "../../intelligence/WhatIf";
import PlanDetails from "../../intelligence/PlanDetails";
import { useFeatureAccess } from "../../entitlements/preview";
﻿import PlanPreview from "../PlanPreview";
import { useMemo } from "react";
import type { ClockInput } from "./sleepClockModel";
import type { SleepSession } from "../../analytics/types";
import { ageInDays } from "../../analytics/localDate";
import { calculateUpcomingDayForecast } from "../../analytics/dailySleepForecast";
import DailySleepPlanner from "../history/DailySleepPlanner";
import { useTranslation } from "../../i18n";

type Props = ClockInput & {
  gaps?: import("../../episodes").Gap[];
  sessions: SleepSession[];
  birth: string;
};

export default function ClockPlan({
  now,
  sleeping,
  sessions,
  next,
  current,
  daily,
  babyId,
  birth,
  gaps,
}: Props) {
  const { t } = useTranslation();
  const canUse = useFeatureAccess();
  const minute = Math.ceil(now / 60000) * 60000;
  const active = useMemo(
    () =>
      sleeping
        ? { id: sleeping.id, startMs: Date.parse(sleeping.starttime) }
        : null,
    [sleeping],
  );
  const upcoming = useMemo(
    () =>
      current || active
        ? calculateUpcomingDayForecast({
            sessions,
            active,
            now: minute,
            ageDays: ageInDays(birth, minute),
          })
        : null,
    [sessions, active, minute, birth, current],
  );
  if (!current && !active) return <p>{t("sleepInsights.unavailable")}</p>;
  // The older planner expects a future start. Only clip the elapsed part
  // of the clock window for display, leaving the production object intact.
  const start = next.wakeWindow?.opensAt ?? next.earliestStart;
  const end = next.wakeWindow?.expiresAt ?? next.latestStart;
  const prediction =
    start != null && end != null && end > now
      ? {
          ...next,
          peak: undefined,
          earliestStart: Math.max(start, now),
          latestStart: end,
        }
      : next;
  return (
    <>
      {!active && next.status !== "ready" && (
        <PlanPreview birth={birth} now={now} upgrade={false} />
      )}
      {canUse("advanced_analysis") && <PlanDetails key={babyId} sessions={sessions} active={active} now={minute} birth={birth} next={next} daily={daily}/>}
      {canUse("advanced_analysis") && <WhatIf key={String(babyId)+active?.id} sessions={sessions} active={active} now={minute} birth={birth} next={next} daily={daily}/>}
      <DailySleepPlanner
        sessions={sessions}
        active={active}
        prediction={prediction}
        forecast={daily}
        upcoming={upcoming}
        now={now}
        resetKey={babyId}
        gaps={gaps}
      />
    </>
  );
}
