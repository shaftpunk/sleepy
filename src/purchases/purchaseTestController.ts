import { FINAL_RECONCILIATION_ISSUES, PurchaseFailure, type PurchaseContext, type PurchaseResult, type RevenueCatDiagnostics,
  type ServerReconciliation } from "./revenueCatModel";
import { purchaseDiagnostic, type PurchaseDiagnostic } from "./revenueCatDiagnostics";

type Action = "monthly" | "annual" | "restore" | "refresh";
type Services = {
  diagnostics?: (userId: string) => Promise<RevenueCatDiagnostics>;
  refresh: () => Promise<unknown>;
  reconcile: () => Promise<ServerReconciliation>;
  purchase: (plan: "monthly" | "annual", context: PurchaseContext) => Promise<PurchaseResult>;
  restore: () => Promise<PurchaseResult>;
  // Enables bounded background activation retries after a received purchase.
  wait?: (ms: number) => Promise<void>;
};
// idle: nothing outstanding. retrying: background checks running. timedOut: retries
// exhausted; the purchase may be complete, so Refresh and Restore are offered.
export type ActivationState = "idle" | "retrying" | "timedOut";
export type PurchaseTestState = {
  busy: boolean; diagnostics: RevenueCatDiagnostics | null; diagnosticError: boolean; result: PurchaseResult | null;
  reconciliation: ServerReconciliation | null; serverError: boolean;
  issue: PurchaseFailure["issue"] | null; paymentPending: boolean;
  operationErrors?: PurchaseDiagnostic[];
  activation?: ActivationState;
};
// About two minutes in total. Each check reuses the same private purchase proof.
export const ACTIVATION_RETRY_DELAYS_MS: readonly number[] = [2000, 5000, 15000, 30000, 60000];
const VERIFIED = ["verified", "sandboxVerified"];
// Answers that need the user (choose a household) end automatic checks without clearing pending.
const NEEDS_USER = ["assignmentRequired", "verifiedMultiple"];
const finalIssue = (error: unknown) => error instanceof PurchaseFailure && FINAL_RECONCILIATION_ISSUES.includes(error.issue) ? error.issue : null;

// UI orchestration only. The existing purchase service owns prepare -> Apple -> reconcile.
export function createPurchaseTestController(userId: string, context: PurchaseContext | null,
  current: () => boolean, services: Services) {
  let alive = true;
  let retryRun = 0;
  let state: PurchaseTestState = { busy: false, diagnostics: null, diagnosticError: false, result: null, reconciliation: null,
    serverError: false, issue: null, paymentPending: false, activation: "idle" };
  const listeners = new Set<() => void>();
  const valid = () => alive && current();
  function publish(next: Partial<PurchaseTestState>) {
    if (!valid()) return;
    state = { ...state, ...next }; listeners.forEach(fn => fn());
  }
  async function inspect() {
    if (!services.diagnostics) return;
    try { const diagnostics = await services.diagnostics(userId); publish({ diagnostics, diagnosticError: false }); }
    catch { publish({ diagnostics: null, diagnosticError: true }); }
  }
  // Applies one server answer. Returns true when no further automatic check is useful.
  function settle(reconciliation: ServerReconciliation): boolean {
    const done = VERIFIED.includes(reconciliation.state);
    // The latest server answer replaces the purchase-time one, so the message follows it.
    publish({ reconciliation, result: state.result ? { ...state.result, reconciliation } : null,
      serverError: false, issue: null, paymentPending: state.paymentPending && !done,
      activation: done || NEEDS_USER.includes(reconciliation.state) ? "idle" : state.activation });
    return done || NEEDS_USER.includes(reconciliation.state);
  }
  async function retryActivation() {
    const wait = services.wait;
    if (!wait || !state.paymentPending) return;
    const run = ++retryRun;
    publish({ activation: "retrying" });
    for (const delay of ACTIVATION_RETRY_DELAYS_MS) {
      await wait(delay);
      if (!valid() || run !== retryRun || !state.paymentPending) return;
      try {
        if (settle(await services.reconcile())) return;
      } catch (error) {
        const issue = finalIssue(error);
        if (!valid() || run !== retryRun) return;
        if (issue) { publish({ issue, paymentPending: false, activation: "idle", serverError: false }); return; }
        publish({ serverError: true, operationErrors: [...(state.operationErrors ?? []).slice(-3), purchaseDiagnostic("reconciliation", error)] });
      }
    }
    if (valid() && run === retryRun && state.paymentPending) publish({ activation: "timedOut" });
  }
  async function run(action: Action) {
    // Synchronous guard: two taps in one render cannot queue two Apple sheets.
    if (!valid() || state.busy || (state.paymentPending && (action === "monthly" || action === "annual"))) return;
    publish({ busy: true, issue: null });
    let retry = false;
    try {
      if (action === "refresh") {
        await services.refresh();
        if (!valid()) return;
        try {
          if (!settle(await services.reconcile()) && state.paymentPending) publish({ activation: "timedOut" });
        } catch (error) {
          const issue = finalIssue(error);
          if (issue) publish({ issue, paymentPending: false, activation: "idle", serverError: false });
          else publish({ serverError: true, issue: "network",
            operationErrors: [...(state.operationErrors ?? []).slice(-3), purchaseDiagnostic("reconciliation", error)] });
        }
      } else {
        if (action !== "restore" && (!context || context.userId !== userId)) throw new PurchaseFailure("context");
        const result = action === "restore" ? await services.restore() : await services.purchase(action, context!);
        const received = ["purchased", "completedUnknown", "pending"].includes(result.status);
        const final = VERIFIED.includes(result.reconciliation?.state ?? "") || (result.issue !== null && FINAL_RECONCILIATION_ISSUES.includes(result.issue));
        const paymentPending = (state.paymentPending || received) && !final;
        publish({ result, reconciliation: result.reconciliation ?? null, serverError: false, issue: result.issue, paymentPending,
          activation: paymentPending ? state.activation : "idle" });
        // Apple approval ("pending") is not checked here: it completes later via webhook/restore.
        retry = paymentPending && result.status !== "pending" && !NEEDS_USER.includes(result.reconciliation?.state ?? "");
      }
    } catch (error) {
      publish({ issue: error instanceof PurchaseFailure ? error.issue : "unknown" });
    } finally {
      if (valid()) await inspect();
      publish({ busy: false });
    }
    if (retry) void retryActivation();
  }
  return { snapshot: () => state, inspect, run, activate: () => { alive = true; },
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    dispose: () => { alive = false; retryRun++; listeners.clear(); } };
}
