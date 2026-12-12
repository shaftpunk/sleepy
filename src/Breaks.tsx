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
  const en = useTranslation().lang === "en";
  const m = Math.floor((Date.parse(q.onset) - Date.parse(q.wake)) / 60000);
  return (
    <CareSheet title={en ? "Back to sleep?" : "Sovnet igjen?"} onClose={close}>
      <p>
        {en
          ? name +
            " woke up " +
            m +
            (m === 1 ? " minute" : " minutes") +
            " ago."
          : "Det er bare " +
            m +
            (m === 1 ? " minutt" : " minutter") +
            " siden " +
            name +
            " våknet."}
      </p>
      {[true, false].map((a) => (
        <button
          key={String(a)}
          className={a ? "primary-button" : "secondary-button"}
          onClick={() => {
            close();
            save(q, a);
          }}
        >
          {a
            ? en
              ? "Continue previous sleep"
              : "Fortsett forrige lur"
            : en
              ? "Start new sleep"
              : "Start ny lur"}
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
  const { lang } = useTranslation(),
    en = lang === "en",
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
      {en ? "asleep" : "søvn"}
      <br />
      {n} {en ? (n === 1 ? "interruption" : "interruptions") : "avbrudd"} ·{" "}
      {formatDuration(Math.round(item.awake / 60000), lang)}{" "}
      {en ? "awake" : "våken"}
    </span>
  );
}
