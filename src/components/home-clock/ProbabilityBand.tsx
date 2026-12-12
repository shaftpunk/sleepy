import { useState, useMemo, useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "../../i18n";
import { formatClock } from "../../lib/format";
import CareSheet from "../CareSheet";
import { point, type scale } from "./sleepClockModel";
import { baseline, interval, validBounds } from "./probability";
import { evidence } from "./evidence";
import type { SleepSession } from "../../analytics/types";
import type { Residual } from "../../shadow/model";
import "./ProbabilityBand.css";

type Props = {
  baby: string;
  wake: number;
  now: number;
  target: number;
  dial: ReturnType<typeof scale>;
  sessions: SleepSession[];
  birth: string;
  settling: boolean;
};
export default function ProbabilityBand({
  baby,
  wake,
  now,
  target,
  dial,
  sessions,
  birth,
  settling,
}: Props) {
  const { lang, t } = useTranslation(),
    en = lang === "en",
    id = useId();
  const [past, setPast] = useState<Residual[]>([]);
  const [host, open] = useState<Element | null>(null);
  const base = useMemo(() => {
    try {
      return baseline(sessions, birth, wake);
    } catch {
      return undefined;
    }
  }, [sessions, birth, wake]);
  const anchor = base?.anchor;
  useEffect(() => {
    if (!anchor) return;
    let current: AbortController | undefined;
    const refresh = () => {
      current?.abort();
      if (!navigator.onLine || document.hidden) {
        setPast([]);
        return;
      }
      const request = (current = new AbortController());
      void evidence(
        baby,
        wake,
        AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
        anchor,
      )
        .then((rows) => {
          if (!request.signal.aborted) setPast(rows);
        })
        .catch(() => {
          if (!request.signal.aborted) setPast([]);
        });
    };
    refresh();
    const timer = setInterval(refresh, 300000);
    window.addEventListener("offline", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      current?.abort();
      clearInterval(timer);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [baby, wake, anchor]);
  // Quantiles change only when an observed wake drops out of the risk set.
  const cutoff = past.reduce(
    (last, x) =>
      x.w * 60000 <= now - wake ? Math.max(last, Math.ceil(x.w * 60000)) : last,
    0,
  );
  const raw = useMemo(
    () => interval(past, base, wake, wake + cutoff, Infinity),
    [past, base, wake, cutoff],
  );
  const band =
    raw &&
    base &&
    base.anchor > now &&
    now - wake < 120 * 60000 &&
    validBounds(
      [Math.max(raw.lo, now), raw.hi, Math.max(raw.left, now), raw.right],
      now,
      dial.end,
    );
  if (!band || target <= now || target > dial.end) return null;
  const { lo, hi, left, right } = band;
  const clock = (n: number) => formatClock(n, lang);
  const range = (a: number, b: number) => clock(a) + "–" + clock(b);
  const lines = [
    [en ? "Expected sleep onset" : "Forventet innsovning", clock(target)],
    [en ? "Most likely" : "Mest sannsynlig", range(lo, hi)],
    [en ? "Wider sleep window" : "Mulig tidsrom", range(left, right)],
  ];
  const marker = point(
    dial.angle(target),
    target - now < 12 * 60000 ? 130 : 146,
  );
  const arc = (a: number, b: number, key: string) => {
    const start = point(dial.angle(a)),
      finish = point(dial.angle(b));
    return (
      <g className={"onset-" + key}>
        <linearGradient
          gradientUnits="userSpaceOnUse"
          id={id + key}
          x1={start.x}
          y1={start.y}
          x2={finish.x}
          y2={finish.y}
        >
          <stop
            stopColor="currentColor"
            stopOpacity={key === "outer" ? 0.32 : 0.68}
          />
          <stop offset=".48" stopColor="currentColor" />
          <stop
            offset="1"
            stopColor="currentColor"
            stopOpacity={key === "outer" ? 0.32 : 0.68}
          />
        </linearGradient>
        <path
          d={dial.arc(a, b)!}
          stroke={"url(#" + id + key + ")"}
          strokeLinecap="round"
        />
      </g>
    );
  };
  const show = (el: Element) => open(el.closest(".home-dial"));
  return (
    <g
      className="onset-band"
      data-near={lo - now <= 600000}
      data-settling={settling}
    >
      <g pointerEvents="none">
        {arc(left, right, "outer")}
        {arc(lo, hi, "core")}
        <g
          transform={"translate(" + marker.x + " " + marker.y + ")"}
          className="onset-point"
        >
          <circle r="10" fill="currentColor" opacity=".18" />
          <path
            d="M0 -7 L5.5 0 0 7 -5.5 0Z"
            fill="currentColor"
            stroke="var(--track)"
            strokeWidth="1.5"
          />
        </g>
      </g>
      <path
        className="dial-target"
        style={{ strokeLinecap: "round" }}
        role="button"
        tabIndex={0}
        aria-haspopup="dialog"
        aria-label={lines.map((x) => x.join(" ")).join(", ")}
        d={dial.arc(
          Math.max(now, Math.min(left, target - 12 * 60000)),
          Math.min(dial.end, Math.max(right, target + 12 * 60000)),
        )!}
        onClick={(e) => show(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            show(e.currentTarget);
          }
        }}
      />
      {host &&
        createPortal(
          <CareSheet title={t("home.nextNap")} onClose={() => open(null)}>
            <dl className="onset-details">
              {lines.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <p>
              {en
                ? "These estimates use your baby’s previous sleep patterns and can vary from day to day. The windows show when sleep may begin, not how long it will last."
                : "Anslagene bygger på barnets tidligere søvnmønster og kan variere fra dag til dag. Tidsrommene viser når barnet kan sovne, ikke hvor lenge det vil sove."}
            </p>
          </CareSheet>,
          host,
        )}
    </g>
  );
}
