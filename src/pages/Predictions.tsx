import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthProvider";
import "./Predictions.css";

type Report = {
  enrolled: number;
  count: number;
  paired: number;
  production: number;
  regression: number;
};
function summarize(data: { homes: unknown[]; rows: unknown[] }): Report | null {
  let paired = 0,
    production = 0,
    regression = 0;
  for (const row of data.rows) {
    if (!row || typeof row !== "object" || !("status" in row)) return null;
    if (row.status !== "resolved" || !("p" in row) || !("r" in row)) continue;
    if (
      typeof row.p === "number" &&
      typeof row.r === "number" &&
      Number.isFinite(row.p) &&
      Number.isFinite(row.r)
    ) {
      paired++;
      production += Math.abs(row.p);
      regression += Math.abs(row.r);
    }
  }
  return {
    enrolled: data.homes.length,
    count: data.rows.length,
    paired,
    production,
    regression,
  };
}
export default function Predictions() {
  const { user } = useAuth();
  return (
    <main className="prediction-report">
      <small>SLEEPY / PRIVATE</small>
      <h1>Prediction performance</h1>
      {user ? <ReportView key={user.id} /> : "Sign in to continue"}
    </main>
  );
}

function ReportView() {
  const [result, set] = useState<Report | string>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    let live = true;
    async function load() {
      try {
        const { data, error, status } = await supabase
          .rpc("prediction_report")
          .abortSignal(controller.signal);
        if (!live) return;
        if (status === 401) set("Your session expired. Sign in again.");
        else if (status === 403 || error?.code === "42501")
          set("Only prediction administrators can view this report.");
        else if (error?.code === "PGRST202" || status === 404)
          set("Report version unavailable. Check the deployed API and reload.");
        else if (error)
          set("Could not load the report. Check your connection and retry.");
        else if (!Array.isArray(data?.homes) || !Array.isArray(data?.rows))
          set("The server returned an invalid prediction report.");
        else
          set(
            summarize(data) ??
              "The server returned an invalid prediction report.",
          );
      } catch {
        if (live) set("Could not reach the report service.");
      } finally {
        window.clearTimeout(timer);
        if (live && controller.signal.aborted)
          set("The report request timed out.");
      }
    }
    void load();
    return () => {
      live = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [attempt]);
  if (!result) return <p role="status">Loading prediction statistics...</p>;
  if (typeof result === "string")
    return (
      <div role="alert">
        <p>{result}</p>
        <button
          onClick={() => {
            set(undefined);
            retry(attempt + 1);
          }}
        >
          Retry
        </button>
      </div>
    );
  if (!result.count)
    return (
      <section role="status">
        <h2>No prediction observations available</h2>
        {result.enrolled ? (
          <p>No observations are available for the enrolled households.</p>
        ) : (
          <p>
            No households are enrolled. Shadow Mode collection is off. Privacy
            safeguards block pilot writes. The original pilot observations were
            deleted on 19 December 2026 under the privacy decision. No
            performance comparison is available.
          </p>
        )}
      </section>
    );
  return (
    <section>
      <h2>Aggregate comparison</h2>
      <p>
        {result.count} observations · {result.paired} paired outcomes
      </p>
      {result.paired < 10 ? (
        <p>At least ten paired outcomes are needed for a comparison.</p>
      ) : (
        <p>
          Mean absolute error · Production{" "}
          {Math.round(result.production / result.paired)} min · Regression{" "}
          {Math.round(result.regression / result.paired)} min
        </p>
      )}
    </section>
  );
}
