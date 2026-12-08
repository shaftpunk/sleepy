import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "../i18n";
import { clusterTimelineTargets, HOUR_MS, TIMELINE_GUTTER } from "../lib/homeDayTimeline";
import { formatClock } from "../lib/format";
import CareSheet from "./CareSheet";
import "./HomeDayTimeline.css";

export type HomeTimelineEvent = {
  id: string;
  kind: "sleep" | "feed" | "diaper" | "forecast";
  start: number;
  end: number;
  label: string;
  openWindow?: boolean;
  onOpen: () => void;
};

export default function HomeDayTimeline({ start, end, now, visible, events, yesterday, onDayChange }: {
  yesterday: boolean; onDayChange: (yesterday: boolean) => void;
  start: number; end: number; now: number; visible: boolean; events: HomeTimelineEvent[];
}) {
  const { t, locale, lang } = useTranslation();
  const titleId = useId();
  const instructionsId = useId();
  const nowId = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const positionedDay = useRef<number | null>(null);
  const [width, setWidth] = useState(0);
  const [left, setLeft] = useState(0);
  const [selection, setSelection] = useState<string[]>([]);
  const selected = selection.flatMap(id => events.find(event => event.id === id) ?? []);
  const pixelsPerHour = width / 5;
  const position = (time: number) => TIMELINE_GUTTER + (time - start) / HOUR_MS * pixelsPerHour;
  const trackEnd = position(end);
  const clusters = clusterTimelineTargets(events, position);
  const ticks = useMemo(() => {
    const hours = [];
    const zoned = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset" });
    for (let time = start; time < end; time += HOUR_MS) {
      hours.push({ time, label: formatClock(time, lang) });
    }
    const counts = new Map<string, number>();
    for (const hour of hours) counts.set(hour.label, (counts.get(hour.label) ?? 0) + 1);
    return hours.map(hour => ({
      ...hour,
      offset: counts.get(hour.label) === 1 ? undefined :
        zoned.formatToParts(hour.time).find(part => part.type === "timeZoneName")?.value,
    }));
  }, [start, end, locale, lang]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => {
      if (element.clientWidth) setWidth(element.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!visible || !element || !width || positionedDay.current === start) return;
    element.scrollLeft = TIMELINE_GUTTER + (now - start) / HOUR_MS * pixelsPerHour - width * .52;
    setLeft(element.scrollLeft);
    positionedDay.current = start;
  }, [now, pixelsPerHour, start, visible, width]);

  useEffect(() => {
    if (!visible) return;
    const element = scroller.current;
    if (!element) return;
    const scrollWithKeys = (event: KeyboardEvent) => {
      if (event.target !== element || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      event.preventDefault();
      element.scrollLeft += (event.key === "ArrowLeft" ? -1 : 1) * pixelsPerHour;
    };
    element.addEventListener("keydown", scrollWithKeys);
    return () => element.removeEventListener("keydown", scrollWithKeys);
  }, [pixelsPerHour, visible]);

  return <section className="home-day-timeline" aria-labelledby={titleId}>
    <h2 id={titleId}>{t("home.timelineTitle")}</h2>
    <div className="home-timeline-navigation">
      <button type="button" disabled={yesterday} aria-label={t("home.timelineYesterday")} onClick={() => onDayChange(true)}>‹</button>
      <strong aria-live="polite">{t(yesterday ? "home.timelineYesterday" : "home.timelineToday")}</strong>
      <button type="button" disabled={!yesterday} aria-label={t("home.timelineToday")} onClick={() => onDayChange(false)}>›</button>
      {width > 0 && (yesterday || position(now) < left || position(now) >= left + width) &&
        <button type="button" onClick={() => {
          if (yesterday) onDayChange(false);
          else if (scroller.current) scroller.current.scrollLeft = position(now) - width * .52;
          scroller.current?.focus({ preventScroll: true });
        }}>{t("home.timelineBack")}</button>}
    </div>
    <p id={instructionsId} className="sr-only">{t("home.timelineInstructions")}</p>
    {!yesterday && <span id={nowId} className="sr-only">{t("home.timelineNow")} {formatClock(now, lang)}</span>}
    <div onScroll={event => setLeft(event.currentTarget.scrollLeft)} ref={scroller} className="home-timeline-scroll" tabIndex={0} role="region"
      aria-labelledby={titleId} aria-describedby={yesterday ? instructionsId : `${instructionsId} ${nowId}`}>
      {width > 0 && <div className="home-timeline-track" style={{ width: trackEnd + TIMELINE_GUTTER }}>
        <div className="home-timeline-axis" aria-hidden="true" />
        {ticks.map(({ time, label, offset }) => <span className="home-timeline-tick" key={time} aria-hidden="true"
          style={{ left: position(time) }}><span>{label}{offset && <small>{offset}</small>}</span></span>)}
        {events.map(event => <span key={event.id} aria-hidden="true"
          className={`home-timeline-mark home-timeline-${event.kind}`} data-open={event.openWindow || undefined}
          style={{ left: position(event.start), width: position(event.end) - position(event.start) || undefined }} />)}
        {!yesterday && <span className="home-timeline-now" style={{ left: position(now) }} aria-hidden="true">
          <span>{t("home.timelineNow")}</span>
        </span>}
        {clusters.map(cluster => {
          const first = cluster.events[0];
          return <button type="button" key={cluster.events.map(event => event.id).join("|")}
            className="home-timeline-target" aria-haspopup="dialog"
            aria-label={cluster.events.length === 1 ? first.label :
              t("home.timelineGroup", { count: cluster.events.length, time: formatClock(first.start, lang) })}
            style={{ left: cluster.start, width: cluster.end - cluster.start }}
            onClick={() => {
              if (cluster.events.length === 1) first.onOpen();
              else setSelection(cluster.events.map(event => event.id));
            }} />;
        })}
      </div>}
    </div>
    {visible && selected.length > 0 && <CareSheet title={t("home.timelineEvents")} onClose={() => setSelection([])}>
      <div className="home-timeline-choices">
        {selected.map(event => <button key={event.id} className="secondary-button" type="button"
          onClick={() => { setSelection([]); event.onOpen(); }}>{event.label}</button>)}
      </div>
    </CareSheet>}
  </section>;
}
