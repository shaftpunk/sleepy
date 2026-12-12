import { useEffect, useState } from "react";
import { supabase } from "./lib/supabase";
import { useAuth } from "./auth/AuthProvider";
import { useTranslation } from "./i18n";
import { type Gap, type Question, shortGap } from "./episodes";
import { QuestionSheet } from "./Breaks";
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
      const { data, error } = await supabase
        .from("short_wakes")
        .select("*")
        .eq("baby_id", baby);
      if (live && request === seq && (!error || error.code === "42501"))
        set(data ?? []);
    }
    async function sync() {
      if (busy || !navigator.onLine) return;
      busy = true;
      try {
        for (const key of Object.keys(localStorage).filter((k) =>
          k.startsWith(prefix),
        )) {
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
        await refresh();
      } catch {
        /* Retry after reconnect. */
      } finally {
        busy = false;
      }
    }
    const run = () => void sync();
    run();
    const timer = setInterval(run, 60000);
    for (const e of [changed, "online", "focus", "sleepy:settled"])
      window.addEventListener(e, run);
    const channel = supabase.channel("breaks:" + crypto.randomUUID());
    for (const table of ["sleep", "sleep_breaks"])
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: "baby_id=eq." + baby },
        () => void refresh(),
      );
    channel.subscribe();
    return () => {
      live = false;
      clearInterval(timer);
      void supabase.removeChannel(channel);
      for (const e of [changed, "online", "focus", "sleepy:settled"])
        window.removeEventListener(e, run);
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
  const en = useTranslation().lang === "en";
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
            {en
              ? "Couldn’t save this choice. Check History."
              : "Kunne ikke lagre valget. Sjekk historikken."}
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
