import { useHouseholdContext } from "../households/HouseholdContextProvider";
import { append, pending, type Change } from "./queue";
export function usePending() {
  const { userId, householdId, babyId, candidates, loading, unavailable } =
    useHouseholdContext();
  const scope =
    userId &&
    householdId &&
    babyId &&
    !loading &&
    !unavailable &&
    candidates.some((c) => c.id === householdId && c.role !== "viewer")
      ? { userId, babyId, householdId }
      : null;
  return {
    scope,
    async enqueue(id: string, change: Change) {
      if (!scope || id !== scope.babyId) throw Error("Scope");
      await pending(scope, (rows) => append(rows, change));
    },
  };
}
