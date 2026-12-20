import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "../auth/AuthProvider";
import { registerBeforeSignOut, sessionGeneration, isSessionGenerationCurrent } from "../auth/sessionLifecycle";
import { useAppStore } from "../stores/appStore";
import { getHouseholdCandidates, probeBabyAccess, subscribeHouseholdContext } from "../services/householdContextService";
import { reportBabyAccessSuspect } from "./accessRevocation";
import { chooseHouseholdId, readHouseholdChoice, saveHouseholdChoice, type HouseholdCandidate } from "./context";
import { onAppActive, visibleInterval } from "../lib/appLifecycle";

/** Membership is re-read at most this often on app activation (Realtime covers the rest). */
const ACTIVATION_REFRESH_MS = 5 * 60000;
/** Visible safety net for ordinary updates (names, roles) on a silently lost socket. */
const SAFETY_REFRESH_MS = 15 * 60000;
/** Security-sensitive: while visible, loss of access to the baby is checked this
    often with one request (the full 3-query refresh runs only when it changed). */
const ACCESS_PROBE_MS = 5 * 60000;
const sameCandidates = (a: HouseholdCandidate[], b: HouseholdCandidate[]) => a.length === b.length &&
  a.every((item, index) => item.id === b[index].id && item.name === b[index].name && item.role === b[index].role);

type Snapshot = { userId: string; babyId: string; generation: number; candidates: HouseholdCandidate[]; householdId: string | null; unavailable: boolean };
type Value = { userId: string | null; babyId: string | null; householdId: string | null; candidates: HouseholdCandidate[];
  loading: boolean; unavailable: boolean; choose: (id: string) => void; refresh: () => void };
const Context = createContext<Value | undefined>(undefined);
export function HouseholdContextProvider({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const babyId = useAppStore(state => state.currentBabyId);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => registerBeforeSignOut(async () => { setSnapshot(null); }), []);
  useEffect(() => {
    if (authLoading || !userId || !babyId) return;
    let current = true, request = 0, lastLoad = 0, lastAccessCheck = 0, known: HouseholdCandidate[] | null = null;
    async function load() {
      const version = ++request, generation = sessionGeneration();
      lastLoad = lastAccessCheck = Date.now();
      try {
        const candidates = await getHouseholdCandidates(userId!, babyId!);
        if (!current || request !== version || !isSessionGenerationCurrent(generation)) return;
        const selected = chooseHouseholdId(candidates, readHouseholdChoice(userId!, babyId!));
        saveHouseholdChoice(userId!, babyId!, selected);
        known = candidates;
        // No membership links this user to the baby any more (removed, unlinked,
        // transferred or deleted). RLS already hides new data; let the app
        // confirm and drop what the device still holds.
        if (candidates.length === 0) reportBabyAccessSuspect(babyId!);
        // Unchanged membership keeps the same snapshot, so dependants (entitlement
        // verification) do not re-run on every revalidation.
        setSnapshot(previous => previous && previous.userId === userId && previous.babyId === babyId &&
          previous.generation === generation && !previous.unavailable && previous.householdId === selected &&
          sameCandidates(previous.candidates, candidates)
          ? previous
          : { userId: userId!, babyId: babyId!, generation, candidates, householdId: selected, unavailable: false });
      } catch {
        if (current && request === version && isSessionGenerationCurrent(generation)) {
          setSnapshot({ userId: userId!, babyId: babyId!, generation, candidates: [], householdId: null, unavailable: true });
        }
      }
    }
    void load();
    const visible = () => { if (!document.hidden) void load(); };
    const unsubscribe = subscribeHouseholdContext(userId, babyId, visible);
    // Realtime publication is optional. Activation and a slow visible safety
    // check catch lost sockets; membership removals that RLS hides from
    // Realtime also surface immediately as a denied entitlement check, which
    // calls refresh() (EntitlementProvider).
    const offActive = onAppActive(({ reconnected }) => {
      if (reconnected || Date.now() - lastLoad >= ACTIVATION_REFRESH_MS) void load();
    });
    async function probe() {
      lastAccessCheck = Date.now();
      const generation = sessionGeneration();
      try {
        const linked = await probeBabyAccess(babyId!);
        if (!current || !isSessionGenerationCurrent(generation) || !known) return;
        const lost = known.some(candidate => !linked.has(candidate.id));
        const gained = known.length === 0 && linked.size > 0;
        if (lost || gained) void load();
      } catch { /* Offline: the reconnect activation re-reads the full context. */ }
    }
    const offSafety = visibleInterval(() => {
      const now = Date.now();
      if (now - lastLoad >= SAFETY_REFRESH_MS) void load();
      else if (now - lastAccessCheck >= ACCESS_PROBE_MS) void probe();
    }, 60000);
    return () => { current = false; unsubscribe(); offActive(); offSafety(); };
  }, [authLoading, userId, babyId, revision]);
  const scoped = !authLoading && userId && babyId && snapshot?.userId === userId && snapshot.babyId === babyId && isSessionGenerationCurrent(snapshot.generation) ? snapshot : null;
  const choose = (id: string) => {
    if (!scoped || !scoped.candidates.some(candidate => candidate.id === id)) return;
    saveHouseholdChoice(scoped.userId, scoped.babyId, id);
    setSnapshot({ ...scoped, householdId: id });
  };
  return <Context.Provider key={userId ?? "signed-out"} value={{ userId, babyId, householdId: scoped?.householdId ?? null,
    candidates: scoped?.candidates ?? [], loading: Boolean(authLoading || (userId && babyId && !scoped)),
    unavailable: scoped?.unavailable ?? false, choose, refresh }}>{children}</Context.Provider>;
}
// eslint-disable-next-line react-refresh/only-export-components
export function useHouseholdContext(): Value {
  const value = useContext(Context);
  if (!value) throw new Error("HouseholdContextProvider is required");
  return value;
}
