import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useHouseholdContext } from "../households/HouseholdContextProvider";
import { registerBeforeSignOut, sessionGeneration, isSessionGenerationCurrent } from "../auth/sessionLifecycle";
import { resolveHouseholdEntitlements } from "../services/entitlementService";
import { accessDeadline, ENFORCED_FREE_MS, effectiveEnforcement, entitlementAccess, sameHouseholdContext, type EntitlementResolution } from "./model";
import { cachedEnforcement, cachedPlusUntil, forgetEntitlementCache, forgetPlus, rememberEnforcement, rememberPlus } from "./policyCache";
import type { HouseholdContext } from "../households/context";
import { usePurchaseEvidence } from "../purchases/PurchaseEvidenceContext";
import type { PurchaseEvidence } from "../purchases/revenueCatModel";
import {subscribeEntitlementReconciliation} from "../services/subscriptionReconciliationService";
import { onAppActive } from "../lib/appLifecycle";

/** Re-verify on app activation at most this often; purchases, restores and
    reconciliation events still force an immediate check. */
const ACTIVATION_RECHECK_MS = 30000;

// offlineUntil: end of previously verified Plus for local features (0 = none).
type Snapshot = { context: HouseholdContext; generation: number; deadline: number; resolution: EntitlementResolution | null; offlineUntil: number };
type Value = ReturnType<typeof entitlementAccess> & { householdId: string | null; loading: boolean;
  verificationState: "verified" | "unknown"; validUntil: string | null; enforcementEnabled: boolean; purchaseEvidence: PurchaseEvidence;
  sandboxTest: boolean };
const Context = createContext<Value | undefined>(undefined);
export function EntitlementProvider({ children }: { children: ReactNode }) {
  const purchaseEvidence = usePurchaseEvidence();
  const { userId, babyId, householdId, candidates, loading: contextLoading, refresh: refreshHousehold } = useHouseholdContext();
  // Re-verify when the membership list really changes (roles, households), not
  // when a revalidation returns an equal list.
  const candidatesKey = candidates.map(candidate => candidate.id + ":" + candidate.role).join("|");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  // Independent of refresh requests: a stalled network or changing candidate list
  // must never extend a previously verified grant.
  useEffect(() => {
    if (!snapshot?.resolution && !snapshot?.offlineUntil) return;
    const boundary = Math.min(snapshot.resolution ? snapshot.deadline : Infinity, snapshot.offlineUntil || Infinity);
    const timeout = window.setTimeout(() => {
      const now = Date.now();
      setSnapshot(current => current !== snapshot ? current : { ...current,
        resolution: current.deadline > now ? current.resolution : null, offlineUntil: current.offlineUntil > now ? current.offlineUntil : 0 });
    }, Math.max(0, boundary - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [snapshot]);
  const [revision,setRevision]=useState(0);
  useEffect(()=>subscribeEntitlementReconciliation(event=>{
    if(event.userId===userId && (event.householdId===null||event.householdId===householdId))setRevision(value=>value+1);
  }),[userId,householdId]);
  useEffect(() => registerBeforeSignOut(async () => { setSnapshot(null); forgetEntitlementCache(); }), []);
  useEffect(() => {
    if (!userId || !babyId || !householdId || contextLoading) return;
    const context = { userId, babyId, householdId };
    let current = true, request = 0, timer: number | undefined, lastLoad = 0;
    async function load() {
      const version = ++request, generation = sessionGeneration();
      lastLoad = Date.now();
      try {
        const resolution = await resolveHouseholdEntitlements(context.householdId);
        if (!current || version !== request || !isSessionGenerationCurrent(generation)) return;
        const deadline = accessDeadline(resolution, Date.now());
        rememberEnforcement(context.userId, context.householdId, resolution.enforced);
        // A confirmed Free result (downgrade, revocation, expiry) removes offline Plus at once.
        if (resolution.tier === "plus") rememberPlus(context.userId, context.householdId, resolution.validUntil);
        else forgetPlus(context.userId, context.householdId);
        const now = Date.now();
        setSnapshot({ context, generation, deadline, resolution: deadline > now ? resolution : null,
          offlineUntil: cachedPlusUntil(context.userId, context.householdId, now) ?? 0 });
        window.clearTimeout(timer);
        const delay = Math.min(ENFORCED_FREE_MS, Math.max(1000, deadline - Date.now() - 5000));
        timer = window.setTimeout(visible, delay);
      } catch (error) {
        if (!current || version !== request || !isSessionGenerationCurrent(generation)) return;
        // Offline and server errors are unknown, never a fabricated Plus grant: the last
        // verified policy applies, and only previously verified Plus within its bound.
        // An explicit access denial (no longer a member) is a confirmed revocation.
        if (deniedByServer(error)) forgetPlus(context.userId, context.householdId);
        // Membership may have been removed: revalidate the household context now
        // (replaces the household provider's former 60 s poll for this case).
        if (deniedByServer(error)) refreshHousehold();
        setSnapshot({ context, generation, deadline: 0, resolution: null,
          offlineUntil: cachedPlusUntil(context.userId, context.householdId) ?? 0 });
        window.clearTimeout(timer); timer = window.setTimeout(visible, 60000);
      }
    }
    function expire() {
      const now = Date.now();
      setSnapshot(old => !old ? old : (old.resolution && old.deadline <= now) || (old.offlineUntil && old.offlineUntil <= now)
        ? { ...old, resolution: old.deadline > now ? old.resolution : null, offlineUntil: old.offlineUntil > now ? old.offlineUntil : 0 } : old);
    }
    function visible() {
      expire();
      if (!document.hidden) void load();
    }
    void load();
    const offActive = onAppActive(({ hiddenMs, reconnected }) => {
      expire();
      // A real return from the background (a purchase may have happened on another
      // device or in the App Store) or a reconnect always re-verifies; repeated
      // focus/online events without a hide are throttled.
      if (hiddenMs > 0 || reconnected || Date.now() - lastLoad >= ACTIVATION_RECHECK_MS) void load();
    });
    return () => { current = false; window.clearTimeout(timer); offActive(); };
    // candidatesKey stands in for candidates: an equal list must not re-verify.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, babyId, householdId, candidatesKey, contextLoading, revision]);
  const context = userId && babyId && householdId ? { userId, babyId, householdId } : null;
  const scoped = !contextLoading && snapshot && isSessionGenerationCurrent(snapshot.generation) && sameHouseholdContext(context, snapshot.context) ? snapshot : null;
  const verified = scoped?.resolution ?? null;
  const enforced = effectiveEnforcement(verified, userId && householdId ? cachedEnforcement(userId, householdId) : null);
  const offlineUntil = !verified && scoped?.offlineUntil ? scoped.offlineUntil : 0;
  return <Context.Provider value={{ ...entitlementAccess(verified, enforced, offlineUntil > 0), householdId,
    loading: contextLoading || Boolean(context && !scoped), verificationState: verified ? "verified" : "unknown",
    validUntil: verified ? verified.validUntil : offlineUntil ? new Date(offlineUntil).toISOString() : null,
    enforcementEnabled: enforced, purchaseEvidence, sandboxTest: verified?.sandboxTest ?? false }}>{children}</Context.Provider>;
}
function deniedByServer(error: unknown) {
  const cause = error instanceof Error ? error.cause as { code?: unknown } | undefined : undefined;
  return cause?.code === "42501";
}
// eslint-disable-next-line react-refresh/only-export-components
export function useEntitlements(): Value {
  const value = useContext(Context);
  if (!value) throw new Error("EntitlementProvider is required");
  return value;
}
