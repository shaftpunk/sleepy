import { useTranslation } from "./i18n";
import type { Question, episode } from "./episodes";
import CareSheet from "./components/CareSheet";
import { formatClock, formatDuration } from "./lib/format";

export function QuestionSheet({
  q,
  name,
  save,
  close,
}: {
  q: Question;
  name: string;
  save: (q: Question, a: boolean) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const m = Math.floor((Date.parse(q.onset) - Date.parse(q.wake)) / 60000);
  return (
    <CareSheet title={t("breaks.title")} onClose={close}>
      <p>{t("breaks.wokeAgo", { name, count: m })}</p>
      {[true, false].map((a) => (
        <button
          key={String(a)}
          className={a ? "primary-button" : "secondary-button"}
          onClick={() => {
            close();
            save(q, a);
          }}
        >
          {a ? t("breaks.continuePrevious") : t("breaks.startNew")}
        </button>
      ))}
    </CareSheet>
  );
}
export function Summary({
  item,
}: {
  item: NonNullable<ReturnType<typeof episode>>;
}) {
  const { lang, t } = useTranslation(),
    n = item.chain.length;
  return (
    <span
      style={{
        display: "block",
        lineHeight: 1.65,
        fontVariantNumeric: "tabular-nums",
      }}
    >
      {formatClock(item.start, lang)}–{formatClock(item.end, lang)} ·{" "}
      {formatDuration(Math.round(item.sleep / 60000), lang)}{" "}
      {t("breaks.asleep")}
      <br />
      {t("breaks.interruptions", { count: n })} ·{" "}
      {formatDuration(Math.round(item.awake / 60000), lang)}{" "}
      {t("breaks.awake")}
    </span>
  );
}
