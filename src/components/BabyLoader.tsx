import {
  useEffect,
  type ReactNode,
} from "react";

import { getMyBabies } from "../services/householdService";
import { useAppStore } from "../stores/appStore";
import { confirmBabyAccessRevoked, onBabyAccessSuspect } from "../households/accessRevocation";

export default function BabyLoader({
  children,
}: {
  children: ReactNode;
}) {
  const setBabies =
    useAppStore((state) => state.setBabies);

  const currentBabyId =
    useAppStore((state) => state.currentBabyId);

  const setCurrentBabyId =
    useAppStore(
      (state) => state.setCurrentBabyId,
    );

  useEffect(() => {
    let cancelled = false;
    async function loadBabies() {
      try {
        const babies =
          await getMyBabies();

        if (cancelled) return;

        setBabies(babies);

        if (
          babies.length > 0 &&
          !babies.some(
            (baby) =>
              baby.id === currentBabyId,
          )
        ) {
          setCurrentBabyId(
            babies[0].id,
          );
        }
      } catch (error) {
        console.error(
          "Could not load babies:",
          error,
        );
      }
    }

    void loadBabies();
    // Suspected loss of access: confirm against the RLS-filtered baby list,
    // then drop what the device holds for that baby and select another one.
    const offSuspect = onBabyAccessSuspect((babyId) => {
      if (cancelled) return;
      void confirmBabyAccessRevoked(babyId, {
        getBabies: getMyBabies,
        currentBabyId: () => useAppStore.getState().currentBabyId,
        setBabies,
        select: (next) => {
          if (next) { setCurrentBabyId(next); return; }
          localStorage.removeItem("sleepy_current_baby_id");
          useAppStore.setState({ currentBabyId: null });
        },
      });
    });
    return () => { cancelled = true; offSuspect(); };
  }, [
    currentBabyId,
    setBabies,
    setCurrentBabyId,
  ]);

  return <>{children}</>;
}
