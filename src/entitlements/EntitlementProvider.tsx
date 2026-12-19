import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useHouseholdContext } from "../households/HouseholdContextProvider";
import { registerBeforeSignOut, sessionGeneration, isSessionGenerationCurrent } from "../auth/sessionLifecycle";
import { resolveHouseholdEntitlements } from "../services/entitlementService";
import { accessDeadline, effectiveEnforcement, entitlementAccess, sameHouseholdContext, type EntitlementResolution } from "./model";
import { cachedEnforcement, forgetEnforcement, rememberEnforcement } from "./policyCache";
import type { HouseholdContext } from "../households/context";
import { usePurchaseEvidence } from "../purchases/PurchaseEvidenceContext";
import type { PurchaseEvidence } from "../purchases/revenueCatModel";
import {subscribeEntitlementReconciliation} from "../services/subscriptionReconciliationService";

type Snapshot = { context: HouseholdContext; generation: number; deadline: number; resolution: EntitlementResolution | null };
type Value = ReturnType<typeof entitlementAccess> & { householdId: string | null; loading: boolean;
  verificationState: "verified" | "unknown"; validUntil: string | null; enforcementEnabled: boolean; purchaseEvidence: PurchaseEvidence };
const Context = createContext<Value | undefined>(undefined);
export function EntitlementProvider({ children }: { children: ReactNode }) {
  const purchaseEvidence = usePurchaseEvidence();
  const { userId, babyId, householdId, candidates, loading: contextLoading } = useHouseholdContext();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  // Independent of refresh requests: a stalled network or changing candidate list
  // must never extend a previously verified grant.
  useEffect(() => {
    if (!snapshot?.resolution) return;
    const timeout = window.setTimeout(() => {
      setSnapshot(current => current === snapshot ? { ...current, resolution: null } : current);
    }, Math.max(0, snapshot.deadline - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [snapshot]);
  const [revision,setRevision]=useState(0);
  useEffect(()=>subscribeEntitlementReconciliation(event=>{
    if(event.userId===userId && (event.householdId===null||event.householdId===householdId))setRevision(value=>value+1);
  }),[userId,householdId]);
  useEffect(() => registerBeforeSignOut(async () => { setSnapshot(null); forgetEnforcement(); }), []);
  useEffect(() => {
    if (!userId || !babyId || !householdId || contextLoading) return;
    const context = { userId, babyId, householdId };
    let current = true, request = 0, timer: number | undefined;
    async function load() {
      const version = ++request, generation = sessionGeneration();
      try {
        const resolution = await resolveHouseholdEntitlements(context.householdId);
        if (!current || version !== request || !isSessionGenerationCurrent(generation)) return;
        const deadline = accessDeadline(resolution, Date.now());
        rememberEnforcement(context.userId, context.householdId, resolution.enforced);
        setSnapshot({ context, generation, deadline, resolution: deadline > Date.now() ? resolution : null });
        window.clearTimeout(timer);
        const delay = Math.min(300000, Math.max(1000, deadline - Date.now() - 5000));
        timer = window.setTimeout(visible, delay);
      } catch {
        if (!current || version !== request || !isSessionGenerationCurrent(generation)) return;
        // Missing migration/RPC, authorization failure and offline are unknown,
        // never a fabricated Plus grant. The last verified policy, else enforcement, applies.
        setSnapshot({ context, generation, deadline: 0, resolution: null });
        window.clearTimeout(timer); timer = window.setTimeout(visible, 60000);
      }
    }
    function visible() {
      const now = Date.now();
      setSnapshot(old => old?.resolution && old.deadline <= now ? { ...old, resolution: null } : old);
      if (!document.hidden) void load();
    }
    void load(); document.addEventListener("visibilitychange", visible); document.addEventListener("resume", visible);
    return () => { current = false; window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible); document.removeEventListener("resume", visible); };
  }, [userId, babyId, householdId, candidates, contextLoading, revision]);
  const context = userId && babyId && householdId ? { userId, babyId, householdId } : null;
  const scoped = !contextLoading && snapshot && isSessionGenerationCurrent(snapshot.generation) && sameHouseholdContext(context, snapshot.context) ? snapshot : null;
  const verified = scoped?.resolution ?? null;
  const enforced = effectiveEnforcement(verified, userId && householdId ? cachedEnforcement(userId, householdId) : null);
  return <Context.Provider value={{ ...entitlementAccess(verified, enforced), householdId,
    loading: contextLoading || Boolean(context && !scoped), verificationState: verified ? "verified" : "unknown",
    validUntil: verified?.validUntil ?? null,
    enforcementEnabled: enforced, purchaseEvidence }}>{children}</Context.Provider>;
}
// eslint-disable-next-line react-refresh/only-export-components
export function useEntitlements(): Value {
  const value = useContext(Context);
  if (!value) throw new Error("EntitlementProvider is required");
  return value;
}
