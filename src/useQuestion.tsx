import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";
import { useAuth } from "./auth/AuthProvider";
import { useTranslation } from "./i18n";
import { type Gap, type Question, shortGap } from "./episodes";
import { QuestionSheet } from "./Breaks";
import { onAppActive, visibleInterval } from "./lib/appLifecycle";
import { subscribeToSleepChanges } from "./services/sleepRealtime";
import { subscribeRows } from "./services/realtimeHub";
import { fetchShortWakes } from "./services/shortWakesService";

/** Gap consumers (clock summaries, today's planner) only use recent gaps. */
const GAP_WINDOW_MS = 3 * 86400000;
const changed = "sleepy:break";
function useBreaks(baby?: string | null) {
  const { user } = useAuth(),
    owner = user?.id;
  const [rows, set] = useState<Gap[]>([]);
  const [conflict, warn] = useState(false);
  useEffect(() => {
    if (!baby || !owner) return;
    let live = true,
      seq = 0,
      busy = false;
    const prefix = "break:" + owner + ":" + baby + ":";
    async function refresh() {
      const request = ++seq;
      const { data, error } = await fetchShortWakes(baby!, new Date(Date.now() - GAP_WINDOW_MS).toISOString());
      if (live && request === seq && (!error || error.code === "42501"))
        set(data ?? []);
    }
    const outboxKeys = () => Object.keys(localStorage).filter(k => k.startsWith(prefix));
    // force: re-read the gap list even with an empty outbox (mount, changes).
    let force = true;
    async function sync() {
      if (busy || !navigator.onLine) return;
      busy = true;
      try {
        const pending = outboxKeys();
        if (!pending.length && !force) return;
        for (const key of pending) {
          if (!live) return;
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          const { args, until } = JSON.parse(raw);
          if (Date.now() > until) {
            localStorage.removeItem(key);
            warn(true);
            continue;
          }
          const { data, error } = await supabase.rpc("confirm_break", args);
          if (localStorage.getItem(key) !== raw) continue;
          if (
            data ||
            ["42501", "P0001", "PGRST202"].includes(error?.code ?? "")
          ) {
            localStorage.removeItem(key);
            if (!data && live) warn(true);
          }
        }
        force = false;
        await refresh();
      } catch {
        /* Retry after reconnect. */
      } finally {
        busy = false;
      }
    }
    const run = () => void sync();
    // Saving an answer, a settled sleep and a reconnect deliver the outbox and re-read.
    const forced = () => { force = true; run(); };
    run();
    // Retry undelivered answers only while some are queued (was a 60 s poll of
    // the full-history gap view, also while hidden).
    const offRetry = visibleInterval(() => { if (outboxKeys().length) run(); }, 60000);
    const offActive = onAppActive(({ reconnected }) => { if (reconnected) forced(); else if (outboxKeys().length) run(); });
    for (const e of [changed, "sleepy:settled"]) window.addEventListener(e, forced);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const changedRows = () => { clearTimeout(timer); timer = setTimeout(() => void refresh(), 250); };
    // Shared channels: the sleep channel is the same one Home and analytics use.
    const offSleep = subscribeToSleepChanges(baby, changedRows, changedRows);
    const offBreaks = subscribeRows("sleep_breaks", "baby_id", baby, { change: changedRows, resync: changedRows });
    return () => {
      live = false;
      clearTimeout(timer);
      offRetry(); offActive(); offSleep(); offBreaks();
      for (const e of [changed, "sleepy:settled"]) window.removeEventListener(e, forced);
    };
  }, [baby, owner]);
  function save(q: Question, answer: boolean) {
    if (!owner || q.baby_id !== baby) return;
    const args = {
      actor: owner,
      child: baby,
      current_id: q.sleep_id,
      prior_id: q.previous_id,
      answer,
      expected: q.revision,
      token: crypto.randomUUID(),
    };
    try {
      localStorage.setItem(
        "break:" + owner + ":" + baby + ":" + q.sleep_id,
        JSON.stringify({ args, until: Date.now() + 604800000 }),
      );
      warn(false);
      window.dispatchEvent(new Event(changed));
    } catch {
      warn(true);
    }
  }
  return { rows: rows.filter((x) => x.baby_id === baby), save, conflict };
}
export function useQuestion(baby: string | null, name: string) {
  const [q, ask] = useState<Question>();
  const { save, rows, conflict } = useBreaks(baby);
  const { t } = useTranslation();
  function offer(
    previous: { id: string; endtime: string | null; baby_id: string } | null,
    id: string,
    onset: string,
  ) {
    if (
      baby &&
      previous?.baby_id === baby &&
      previous.endtime &&
      shortGap(previous.endtime, onset)
    )
      ask({
        baby_id: baby,
        previous_id: previous.id,
        sleep_id: id,
        onset,
        wake: previous.endtime,
        revision: null,
      });
  }
  return {
    offer,
    ask,
    rows,
    sheet: (
      <>
        {conflict && (
          <p role="status">
            {t("breaks.saveFailed")}
          </p>
        )}
        {q && q.baby_id === baby && (
          <QuestionSheet
            q={q}
            name={name}
            save={save}
            close={() => ask(undefined)}
          />
        )}
      </>
    ),
  };
}
