import { prefix, keys } from "./storage";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { sessionGeneration } from "../auth/sessionLifecycle";
import { supabase } from "../lib/supabase";
import { notifySleepPresentationChanged } from "../services/sleepPresentationEvents";
import { transition, type Attempt, type Command, type Action } from "./attempt";
import { onAppActive } from "../lib/appLifecycle";
import { subscribeRows } from "../services/realtimeHub";

type State = { latest: Attempt | null; queue: Command[]; denied?: boolean; conflict?: Command[] };
const changed = "sleepy:settle";
const running = new Set<string>();

function read(key: string): State {
  const empty: State = { latest:null,queue:[] };
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return empty;
    const state: State = JSON.parse(raw);
    if (!Array.isArray(state.queue) || state.queue.length > 128 ||
        state.queue.some(c => key !== prefix+c.p_owner+":"+c.p_baby || !c.p_id || !c.p_revision) ||
        (state.latest && !Number.isFinite(Date.parse(state.latest.started_at)))) return empty;
    return state;
  } catch { return empty; }
}
function write(key: string, state: State) {
  localStorage.setItem(key, JSON.stringify(state));
  window.dispatchEvent(new CustomEvent(changed, { detail:key }));
}


async function drain(key: string) {
  if (running.has(key) || !navigator.onLine) return;
  running.add(key);
  const generation = sessionGeneration();
  try {
    while (generation === sessionGeneration()) {
      const command = read(key).queue[0];
      if (!command) return;
      const wake = command.p_action === "wake";
      const request = wake
        ? supabase.rpc("end_sleep", { p_sleep_id:command.p_id, p_ended_at:command.p_at })
        : supabase.rpc("settle", command);
      const { error } = await request.abortSignal(AbortSignal.timeout(12000));
      const state = read(key);
      if (generation !== sessionGeneration() || command.p_revision !== state.queue[0]?.p_revision) return;
      if (error) {
        if (error.code === "42501") {
          localStorage.removeItem(key);
          window.dispatchEvent(new CustomEvent("sleepy:settle-denied", { detail:key }));
        } else if (["P0001","23505","23514","23503","22023","PGRST202"].includes(error.code)) {
          write(key, { latest:null, queue:[], conflict:state.queue });
        }
        return;
      }
      state.queue.shift();
      write(key,state);
      if (command.p_action === "finish" || wake) {
        notifySleepPresentationChanged(wake ? { endedSleepId:command.p_id } : {});
        window.dispatchEvent(new CustomEvent("sleepy:settled",{detail:command}));
      }
    }
  } catch { /* Durable head remains unchanged on network or storage failure. */ }
  finally { running.delete(key); }
}

// Keep delivery alive when the parent moves from Home to Log or Settings.
export function useSettlingDelivery() {
  const owner = useAuth().user?.id;
  useEffect(() => {
    if (!owner) return;
    const generation = sessionGeneration();
    function deliver() {
      if (generation !== sessionGeneration() || document.hidden || !navigator.onLine) return;
      for (const key of keys()) {
        if (key.startsWith(prefix + owner + ":") && read(key).queue.length) void drain(key);
      }
    }
    deliver();
    // The interval only reads localStorage; requests happen only for queued commands.
    const timer = window.setInterval(deliver,30000);
    const offActive = onAppActive(deliver);
    return () => {
      window.clearInterval(timer);
      offActive();
    };
  },[owner]);
}

export function useSettling(baby: string | null) {
  const owner = useAuth().user?.id;
  const scope = prefix + owner + ":";
  const key = scope + baby;
  const [snapshot, setSnapshot] = useState(() => ({ key, state:read(key), available:true }));
  const state = snapshot.key === key ? snapshot.state : { latest:null, queue:[] };
  useEffect(() => {
    if (!owner || !baby) return;
    let disposed = false, sequence = 0;
    const generation = sessionGeneration();
    const current = () => !disposed && generation === sessionGeneration();
    function publish(available = true) {
      if (current()) setSnapshot({ key,state:read(key),available });
    }
    async function refresh() {
      const request = ++sequence;
      if (!current() || !navigator.onLine || read(key).queue.length) return;
      try {
        const {data,error} = await supabase.from("settling_attempts")
          .select("id,revision,status,started_at,ended_at,sleep_id,source_id")
          .eq("baby_id",baby).order("created_at",{ascending:false}).limit(1);
        if (!current() || request !== sequence || read(key).queue.length) return;
        if (error) {
          if (["42P01","PGRST205","42501"].includes(error.code)) {
            localStorage.removeItem(key);
            publish(false);
          }
          return;
        }
        const latest = data?.[0] ?? null;
        const raw = JSON.stringify({ ...read(key),latest });
        if (localStorage.getItem(key) !== raw) localStorage.setItem(key,raw);
        publish();
      } catch { /* Keep the last known state offline. */ }
    }
    function sync() {
      if (current() && !document.hidden) void refresh();
    }
    function denied(event: Event) {
      if ((event as CustomEvent).detail !== key || !current()) return;
      sequence++;
      setSnapshot({key,state:{latest:null,queue:[],denied:true},available:false});
    }
    function update(event: Event) {
      if ((event instanceof StorageEvent ? event.key : (event as CustomEvent).detail) !== key) return;
      sequence++;
      publish();
      if (!(event instanceof StorageEvent) && !read(key).queue.length) void refresh();
    }
    sync();
    // Shared channel; a re-subscription after a lost connection re-reads.
    const offChannel = subscribeRows("settling_attempts","baby_id",baby,{ change:() => void refresh(), resync:sync });
    // Realtime keeps the attempt current while visible; re-read after a reconnect
    // or a pause long enough for the socket to have dropped events.
    const offActive = onAppActive(({ hiddenMs, reconnected }) => { if (reconnected || hiddenMs >= 60000) sync(); });
    window.addEventListener("sleepy:settle-denied",denied);
    window.addEventListener(changed,update);
    window.addEventListener("storage",update);
    return () => {
      disposed = true;
      offChannel();
      offActive();
      window.removeEventListener("sleepy:settle-denied",denied);
      window.removeEventListener(changed,update);
      window.removeEventListener("storage",update);
    };
  },[key,baby,owner,scope]);

  function submit(action: Action, at: number) {
    if (!owner || !baby || !snapshot.available || snapshot.key !== key || state.conflict || state.queue.length >= 128) throw Error("Unavailable");
    const previous = read(key);
    if (previous.conflict || previous.queue.length >= 128 || previous.latest?.revision !== state.latest?.revision) throw Error("Changed");
    const revision = crypto.randomUUID();
    const command: Command = { p_baby:baby,p_owner:owner,p_action:action,p_at:new Date(at).toISOString(),
      p_revision:revision,p_expected:state.latest?.revision ?? null,p_id:action === "start" ? revision : state.latest!.id };
    const lastWake = previous.queue.findLast(c => c.p_action === "wake");
    if (lastWake && at < Date.parse(lastWake.p_at)) throw Error("Overlap");
    const latest = transition(previous.latest,command);
    write(key,{ latest,queue:[...previous.queue,command] });
    void drain(key);
  }
  return { ...state, available:snapshot.available && !!owner && !!baby, submit,
    dismiss:() => write(key,{ ...read(key),conflict:undefined }) };
}
