import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthProvider";
import "./Predictions.css";

type Row = {
  h: string;
  b: string;
  event: string;
  day: string;
  today: string;
  cp: number;
  duration: number;
  nap: number | null;
  status: string;
  reason: string;
  prod: string;
  model: string;
  capture: string;
  synced: string;
  delay: number;
  hasp: boolean;
  hasr: boolean;
  p: number | null;
  r: number | null;
  hit50: boolean | null;
  hit80: boolean | null;
  width50: number | null;
  width80: number | null;
  stops: number;
  active: number | null;
  success: number | null;
  hour: number | null;
  lead: number | null;
  span: number | null;
  continued: boolean | null;
  first_break: boolean;
  distinct_error: N;
  gap: number | null;
};
type Report = { homes: string[]; rows: Row[] };
type N = number | null;
const nums = (a: N[]) =>
  a.filter((v): v is number => v != null && Number.isFinite(v));
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const mean = (a: number[]) => (a.length ? sum(a) / a.length : null);
const qt = (a: number[], q = 0.5) => {
  if (!a.length) return null;
  const v = [...a].sort((x, y) => x - y),
    i = q * (v.length - 1);
  return v[Math.floor(i)] + (v[Math.ceil(i)] - v[Math.floor(i)]) * (i % 1);
};
const fmt = (n: N) => (n == null ? "—" : String(Math.round(n * 10) / 10));
const rate = (a: boolean[]) =>
  a.length
    ? Math.round((100 * a.filter(Boolean).length) / a.length) + "%"
    : "—";
const mae = (a: number[]) => mean(a.map(Math.abs));
const unique = (a: string[]) => [...new Set(a)].sort();
const shift = (d: string, n: number) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
const checkpoints = [0, 30, 60, 90, 120];
const err = (a: Row[], k: "p" | "r") => nums(a.map((x) => x[k]));
const paired = (a: Row[]) => a.filter((x) => x.p != null && x.r != null);
const date = (s: string) => (s ? new Date(s).toLocaleString() : "—");
function Table({
  labels,
  rows,
}: {
  labels: string[];
  rows: (string | number)[][];
}) {
  return (
    <div className="report-scroll">
      <table>
        <thead>
          <tr>
            {labels.map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Trend({ rows }: { rows: Row[] }) {
  const [hint, show] = useState("");
  const [metric, set] = useState("Daily MAE"),
    [models, toggle] = useState(["p", "r"]);
  const days = unique(rows.map((x) => x.day));
  const series = (["p", "r"] as const)
    .filter((k) => models.includes(k))
    .map((k) => ({
      k,
      points: days.map((day) => {
        const sample = rows.filter((x) =>
          metric === "7-day MAE"
            ? x.day <= day && x.day >= shift(day, -6)
            : x.day === day,
        );
        const a = err(paired(sample), k);
        const value =
          metric === "Availability"
            ? mean(sample.map((x) => Number(k === "p" ? x.hasp : x.hasr) * 100))
            : metric === "Within 15 min"
              ? mean(a.map((x) => Number(Math.abs(x) <= 15) * 100))
              : metric === "Bias"
                ? mean(a)
                : mae(a);
        return {
          day,
          value,
          n: metric === "Availability" ? sample.length : a.length,
        };
      }),
    }));
  const values = nums(series.flatMap((s) => s.points.map((x) => x.value))),
    lo = Math.min(0, ...values),
    hi = Math.max(1, ...values);
  const y = (n: number) => 152 - (140 * (n - lo)) / (hi - lo);
  return (
    <>
      <div className="filters">
        <select
          aria-label="Trend"
          value={metric}
          onChange={(e) => {
            show("");
            set(e.target.value);
          }}
        >
          {[
            "Daily MAE",
            "7-day MAE",
            "Bias",
            "Within 15 min",
            "Availability",
          ].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {["Production", "Regression"].map((m, i) => {
          const k = i ? "r" : "p";
          return (
            <label key={m} className={"series-" + k}>
              <input
                type="checkbox"
                checked={models.includes(k)}
                onChange={() =>
                  toggle(
                    models.includes(k)
                      ? models.filter((x) => x !== k)
                      : [...models, k],
                  )
                }
              />
              {m}
            </label>
          );
        })}
      </div>
      {!values.length ? (
        <p>No comparable values for this selection.</p>
      ) : (
        <>
          <small>
            {fmt(lo)} to {fmt(hi)}{" "}
            {["Availability", "Within 15 min"].includes(metric) ? "%" : "min"} ·{" "}
            {days[0]} – {days.at(-1)}
          </small>
          <svg viewBox="0 0 620 165" role="img" aria-label={metric}>
            <path
              d={"M10 " + y(0) + "H610"}
              stroke="currentColor"
              opacity=".35"
            />
            {series.map((s) => (
              <g key={s.k} className={"series-" + s.k}>
                {s.points.map(({ day, value, n }, i) => {
                  const step = 600 / Math.max(1, days.length - 1),
                    x = 10 + i * step,
                    prev = s.points[i - 1];
                  return value == null ? null : (
                    <g key={day}>
                      {prev?.value != null && shift(day, -1) === prev.day && (
                        <line
                          x1={x - step}
                          y1={y(prev.value)}
                          x2={x}
                          y2={y(value)}
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                      )}
                      <circle
                        onClick={() =>
                          show(
                            day +
                              " / " +
                              s.k.toUpperCase() +
                              " / " +
                              fmt(value) +
                              " (n=" +
                              n +
                              ")",
                          )
                        }
                        cx={x}
                        cy={y(value)}
                        r="4"
                        fill="currentColor"
                      >
                        <title>
                          {day} · {s.k === "p" ? "Production" : "Regression"}{" "}
                          {fmt(value)} · n={n}
                        </title>
                      </circle>
                    </g>
                  );
                })}
              </g>
            ))}
          </svg>
          <output>{hint}</output>
        </>
      )}
    </>
  );
}
export default function Predictions() {
  const { user } = useAuth();
  const [result, set] = useState<{ owner: string; data: Report | null }>();
  useEffect(() => {
    let live = true;
    if (user)
      void supabase.rpc("prediction_report").then(({ data, error }) => {
        if (live) set({ owner: user.id, data: error ? null : data });
      });
    return () => {
      live = false;
    };
  }, [user]);
  return (
    <main className="prediction-report">
      <small>SLEEPY / PRIVATE</small>
      <h1>Prediction performance</h1>
      {!user ? (
        "Sign in to continue"
      ) : result?.owner !== user.id ? (
        "Loading…"
      ) : !result.data ? (
        "Access denied or report unavailable."
      ) : (
        <Dashboard {...result.data} />
      )}
    </main>
  );
}
function Dashboard({ rows, homes }: Report) {
  const [f, update] = useState<Record<string, string>>({
    period: "30",
    checkpoint: "0",
  });
  const field = (key: string, label: string, items: string[]) => (
    <label>
      {label}
      <select
        value={f[key] ?? ""}
        onChange={(e) => update({ ...f, [key]: e.target.value })}
      >
        {items.map((v) => (
          <option key={v} value={v}>
            {v || "All"}
          </option>
        ))}
      </select>
    </label>
  );
  const scope = rows.filter(
    (x) =>
      (!f.home || x.h === f.home) &&
      (!f.baby || x.b === f.baby) &&
      (!f.nap || String(x.nap) === f.nap) &&
      (!f.duration ||
        (f.duration === "Under 30"
          ? x.duration < 30
          : f.duration === "30–59"
            ? x.duration >= 30 && x.duration < 60
            : x.duration >= 60)),
  );
  const range = (x: Row, prior = false) => {
    if (!f.period) return !prior;
    const end = f.period === "Custom" ? f.end : x.today,
      start =
        f.period === "Custom" ? f.start : shift(end, 1 - Number(f.period));
    if (!start || !end || start > end) return false;
    const d = prior
      ? shift(x.day, 1 + (Date.parse(end) - Date.parse(start)) / 86400000)
      : x.day;
    return d >= start && d <= end;
  };
  const all = scope.filter((x) => range(x)),
    selected = (x: Row) => x.cp === Number(f.checkpoint);
  const a = all.filter(selected),
    before = scope.filter((x) => range(x, true) && selected(x));
  const done = a.filter((x) => x.status === "resolved"),
    both = paired(a),
    p = err(both, "p"),
    r = err(both, "r");
  const delta = p.map((v, i) => Math.abs(r[i]) - Math.abs(v));
  const se =
    delta.length >= 30
      ? 1.96 *
        Math.sqrt(
          sum(delta.map((v) => (v - mean(delta)!) ** 2)) /
            (delta.length * (delta.length - 1)),
        )
      : null;
  const stats = (a: Row[]) => {
    const m = paired(a),
      v = err(m, "p");
    return [
      unique(a.map((x) => x.b)).length,
      a.length,
      unique(a.map((x) => x.event)).length,
      a.filter((x) => x.status === "resolved").length,
      a.filter((x) => x.status === "pending").length,
      a.filter((x) => !["pending", "resolved"].includes(x.status)).length,
      fmt(mae(v)),
      fmt(mae(err(m, "r"))),
      rate(v.map((x) => Math.abs(x) <= 15)),
      rate(a.map((x) => x.hasp)),
    ];
  };
  const previous = stats(before),
    current = stats(a);
  const gaps = done.filter((x) => x.gap! < 20),
    joined = gaps.filter((x) => x.continued);
  const success = done.filter((x) => x.success != null),
    active = nums(done.map((x) => x.active));
  const groups = (labels: string[], key: (x: Row) => string) =>
    labels.map((label) => {
      const v = nums(
        success.filter((x) => key(x) === label).map((x) => x.success),
      );
      return [label, v.length, fmt(qt(v))];
    });
  const latest = (k: "capture" | "synced") =>
    date(
      a
        .map((x) => x[k])
        .sort()
        .at(-1) ?? "",
    );
  const homesRows = unique(a.map((x) => x.h));
  return (
    <>
      <div className="filters">
        {field("period", "Days", ["7", "14", "30", "60", "", "Custom"])}
        {f.period === "Custom" &&
          ["start", "end"].map((k) => (
            <label key={k}>
              {k}
              <input
                type="date"
                onChange={(e) => update({ ...f, [k]: e.target.value })}
              />
            </label>
          ))}
        {field("home", "Household", ["", ...homes])}
        {field("baby", "Baby", ["", ...unique(rows.map((x) => x.b))])}
        {field("nap", "Nap", ["", "1", "2", "3", "4"])}
        {field("checkpoint", "Checkpoint · min", checkpoints.map(String))}
        {field("duration", "Previous · min", ["", "Under 30", "30–59", "60+"])}
      </div>
      <p>
        {homes.length} enrolled household{homes.length === 1 ? "" : "s"} ·
        Latest capture {latest("capture")}
      </p>
      <p>
        Wake dates use each capture’s local zone. Coverage counts captured
        events only. Checkpoint 0 includes delayed first captures.
      </p>
      {!a.length && <h2>No observations in this selection</h2>}
      <div className="report-grid">
        {[
          "Babies",
          "Observations",
          "Wake events",
          "Resolved",
          "Pending",
          "Invalidated",
          "Production MAE · min",
          "Regression MAE · min",
          "Production ±15",
          "Production coverage",
        ].map((label, i) => (
          <div key={label}>
            {label}
            <strong>{current[i]}</strong>
            <small>
              {before.length ? "Previous " + previous[i] : "No prior sample"}
            </small>
          </div>
        ))}
      </div>
      <h2>Model comparison</h2>
      <p>
        {both.length} paired outcomes{" "}
        {both.length < 30 ? "· Limited evidence" : ""} ·{" "}
        {done.filter((x) => x.p != null && x.r == null).length} production only
        · {done.filter((x) => x.r != null && x.p == null).length} regression
        only. Positive bias means late.
      </p>
      <Table
        labels={[
          "Model",
          "MAE",
          "Median |error|",
          "P90",
          "Bias",
          ...[5, 10, 15, 20, 30].map((n) => "±" + n),
          "Available",
          "Within 15 / resolved",
        ]}
        rows={[p, r].map((v, i) => [
          i ? "Regression" : "Production",
          fmt(mae(v)),
          fmt(qt(v.map(Math.abs))),
          fmt(qt(v.map(Math.abs), 0.9)),
          fmt(mean(v)),
          ...[5, 10, 15, 20, 30].map((n) =>
            rate(v.map((x) => Math.abs(x) <= n)),
          ),
          rate(a.map((x) => (i ? x.hasr : x.hasp))),
          rate(
            done.map((x) => {
              const z = i ? x.r : x.p;
              return z != null && Math.abs(z) <= 15;
            }),
          ),
        ])}
      />
      <p>
        Regression improved {rate(delta.map((x) => x < 0))} · worsened{" "}
        {rate(delta.map((x) => x > 0))} · Mean paired change {fmt(mean(delta))}{" "}
        min{" "}
        {se != null
          ? "± " + fmt(se) + " (approx. 95%, assumes independent events)"
          : "· Too few pairs for uncertainty"}
      </p>
      <Trend rows={a} />
      <h2>Interval calibration</h2>
      <p>
        All checkpoints · At least 25 surviving historical residuals are needed.
        Missing bands are excluded from observed coverage.
      </p>
      <Table
        labels={[
          "Minute",
          "Target",
          "Observed",
          "Width · min",
          "n",
          "Missing",
          "After <30 min",
          "Awake ≥120 min",
        ]}
        rows={checkpoints.flatMap((cp) =>
          ([50, 80] as const).map((t) => {
            const sample = all.filter(
                (x) => x.cp === cp && x.status === "resolved",
              ),
              key = t === 50 ? "hit50" : "hit80",
              v = sample.filter((x) => x[key] != null);
            return [
              cp,
              t + "%",
              rate(v.map((x) => !!x[key])),
              fmt(mean(nums(v.map((x) => (t === 50 ? x.width50 : x.width80))))),
              v.length,
              sample.length - v.length,
              rate(v.filter((x) => x.duration < 30).map((x) => !!x[key])),
              rate(v.filter((x) => x.gap! >= 120).map((x) => !!x[key])),
            ];
          }),
        )}
      />
      <h2>Settling</h2>
      <p>
        Resolved wakes · {success.length} successes · Median{" "}
        {fmt(qt(nums(success.map((x) => x.success))))} min ·{" "}
        {sum(done.map((x) => x.stops))} interrupted attempts ·{" "}
        {rate(success.map((x) => x.stops > 0))} with retries
      </p>
      <p>
        Active {active.length ? fmt(sum(active)) : "—"} min · Median first
        attempt to sleep {fmt(qt(nums(success.map((x) => x.span))))} min · Start
        / onset relative to production{" "}
        {fmt(qt(nums(success.map((x) => x.lead))))} /{" "}
        {fmt(qt(err(success, "p").map((x) => -x)))} min
      </p>
      <Table
        labels={["Group", "n", "Median min"]}
        rows={[
          ...groups(["1", "2", "3", "4"], (x) => String(x.nap)),
          ...groups(
            ["00–06", "06–12", "12–18", "18–24"],
            (x) =>
              ["00–06", "06–12", "12–18", "18–24"][Math.floor(x.hour! / 6)],
          ),
          ...groups(unique(success.map((x) => x.day)), (x) => x.day),
        ]}
      />
      <h3>Settling start vs duration</h3>
      <p>
        Minutes relative to prediction, earlier to later. Exploratory
        association only.
      </p>
      {success.some((x) => x.lead != null) ? (
        <svg viewBox="0 0 600 140">
          {success
            .filter((x) => x.lead != null)
            .map((x) => (
              <circle
                key={x.event}
                fill="currentColor"
                opacity=".65"
                cx={
                  300 +
                  (285 * x.lead!) /
                    Math.max(
                      1,
                      ...nums(success.map((y) => y.lead)).map(Math.abs),
                    )
                }
                cy={
                  130 -
                  (120 * x.success!) /
                    Math.max(1, ...nums(success.map((y) => y.success)))
                }
                r="4"
              >
                <title>
                  {fmt(x.lead)} min → {fmt(x.success)} min settling
                </title>
              </circle>
            ))}
        </svg>
      ) : (
        "No matched settling starts"
      )}
      <h2>Interrupted sleep</h2>
      <p>
        {joined.filter((x) => x.first_break).length} confirmed episode starts ·{" "}
        {gaps.filter((x) => x.continued === false).length} separate ·{" "}
        {gaps.filter((x) => x.continued == null).length} unclassified ·{" "}
        {rate(gaps.map((x) => !!x.continued))} confirmed continuations · Median
        gap {fmt(qt(nums(joined.map((x) => x.gap))))} min
      </p>
      <Table
        labels={["Wake group", "Production n", "MAE", "Within 15", "Continued"]}
        rows={[
          "All events",
          "Distinct starts",
          ...["0–5", "5–10", "10–15", "15–20"],
        ].map((label, i) => {
          const sample =
              i === 0
                ? done
                : i === 1
                  ? done
                  : gaps.filter((x) => Math.floor(x.gap! / 5) === i - 2),
            v =
              i === 1
                ? nums(sample.map((x) => x.distinct_error))
                : err(sample, "p");
          return [
            label,
            v.length,
            fmt(mae(v)),
            rate(v.map((x) => Math.abs(x) <= 15)),
            sample.filter((x) => x.continued).length,
          ];
        })}
      />
      <p>
        Distinct starts compare the original forecast with the first sleep after
        any confirmed continuation chain. Unanswered gaps count as separate.
      </p>
      <h2>Data quality</h2>
      <p>
        Last server receipt {latest("synced")} · Duplicate attempts and device
        sync status unavailable.
      </p>
      <p>
        First captures delayed ≥1 min{" "}
        {all.filter((x) => !x.cp && x.delay >= 1).length} · Missing scheduled
        checkpoints among resolved wakes reaching each minute{" "}
        {checkpoints
          .slice(1)
          .map(
            (n) =>
              n +
              "m " +
              all.filter(
                (x) =>
                  !x.cp &&
                  x.gap != null &&
                  x.gap >= n &&
                  !all.some((y) => y.event === x.event && y.cp === n),
              ).length,
          )
          .join(" · ")}
      </p>
      <Table
        labels={["Status, availability or versions", "Count"]}
        rows={[
          (x: Row) => x.status,
          (x: Row) => x.reason,
          (x: Row) => x.prod + " / " + x.model,
        ].flatMap((fn) =>
          unique(a.map(fn)).map((v) => [
            v,
            a.filter((x) => fn(x) === v).length,
          ]),
        )}
      />
      <h2>Households</h2>
      <Table
        labels={[
          "Group",
          "Pairs",
          "Babies",
          "Production MAE",
          "Regression MAE",
          "Equal baby · P",
          "Equal baby · R",
        ]}
        rows={["Overall", ...homesRows].map((h) => {
          const sample = both.filter((x) => h === "Overall" || x.h === h),
            babies = unique(sample.map((x) => x.b));
          return [
            h + (sample.length < 30 ? " · Limited" : ""),
            sample.length,
            babies.length,
            ...(["p", "r"] as const).map((k) => fmt(mae(err(sample, k)))),
            ...(["p", "r"] as const).map((k) =>
              fmt(
                mean(
                  nums(
                    babies.map((b) =>
                      mae(
                        err(
                          sample.filter((x) => x.b === b),
                          k,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ];
        })}
      />
    </>
  );
}
