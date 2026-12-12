export type Attempt = {
  id: string; revision: string; started_at: string; ended_at: string | null;
  status: "active" | "success" | "interrupted" | "invalid";
  sleep_id: string | null; source_id: string | null;
};
export type Action = "start" | "edit" | "cancel" | "finish" | "wake";
export type Command = {
  p_id: string; p_revision: string; p_expected: string | null;
  p_action: Action; p_at: string; p_owner: string; p_baby: string;
};

export function transition(previous: Attempt | null, c: Command): Attempt {
  const { p_at: at, p_id: id, p_revision: revision } = c;
  if (!Number.isFinite(Date.parse(at))) throw Error("Invalid timestamp");
  if (c.p_action === "start") {
    if (previous?.status === "active" || (previous?.ended_at && Date.parse(previous.ended_at) > Date.parse(at))) throw Error("Overlap");
    return { id, revision, started_at: at, ended_at: null, sleep_id: null, source_id: null, status: "active" };
  }
  if (c.p_action === "wake") {
    if (previous?.sleep_id !== id || !previous.ended_at || Date.parse(at) <= Date.parse(previous.ended_at)) throw Error("Invalid wake");
    return previous;
  }
  if (previous?.status !== "active" || previous.id !== id || previous.revision !== c.p_expected) throw Error("Stale attempt");
  if (c.p_action === "edit") return { ...previous, started_at: at, revision };
  if (Date.parse(previous.started_at) > Date.parse(at)) throw Error("Negative duration");
  const success = c.p_action === "finish";
  return { ...previous, revision, ended_at: at, sleep_id: success ? id : null, status: success ? "success" : "interrupted" };
}

export function minutes(a: Attempt) {
  return a.ended_at ? (Date.parse(a.ended_at) - Date.parse(a.started_at)) / 60000 : null;
}

// Caller supplies one wake period, including interruptions before the confirmed onset.
export function summarize(attempts: Attempt[]) {
  const rows = attempts.filter(a => a.status !== "invalid").sort((a,b) => Date.parse(a.started_at)-Date.parse(b.started_at));
  const last = rows.at(-1);
  const first = rows[0]?.started_at;
  return {
    first, onset: last?.status === "success" ? last.ended_at : null,
    final: last?.status === "success" ? minutes(last) : null,
    active: rows.reduce((n,a) => n + (minutes(a) ?? 0), 0),
    elapsed: last?.ended_at ? (Date.parse(last.ended_at)-Date.parse(first))/60000 : null,
    interrupted: rows.filter(a => a.status === "interrupted").length,
  };
}
