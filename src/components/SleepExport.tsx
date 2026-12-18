import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../stores/appStore";
import { getAllSleeps } from "../services/sleepService";
import { useTranslation } from "../i18n";
import { supabase } from "../lib/supabase";
import { appleSignInSupported, requestAppleAccountErasure } from "../services/appleAuthService";

export default function SleepExport({ userId, appleLinked }: { userId: string; appleLinked?: boolean }) {
  const baby = useAppStore((s) =>
    s.babies.find((b) => b.id === s.currentBabyId),
  );
  return (
    <>
      {baby && <Download key={baby.id} id={baby.id} name={baby.name} />}
      <AccountErasure userId={userId} appleLinked={appleLinked} />
    </>
  );
}
export function AccountErasure({ userId, appleLinked }: { userId: string; appleLinked?: boolean }) {
  const { t } = useTranslation();
  const [state, setState] = useState<"idle" | "confirm" | "busy" | "error" | "sent">("idle");
  async function request() {
    setState("busy");
    try {
      if (appleLinked) {
        setState(await requestAppleAccountErasure(userId) ? "sent" : "confirm");
        return;
      }
      const { data, error } = await supabase.rpc("request_account_erasure", { p_expected_user: userId });
      setState(!error && typeof data === "string" && data.length > 0 ? "sent" : "error");
    } catch {
      setState("error");
    }
  }
  if (appleLinked && !appleSignInSupported()) return <p>{t("sleepInsights.erasureAppleDevice")}</p>;
  if (state === "sent") return <p role="status">{t("sleepInsights.erasureSent")}</p>;
  if (state === "idle") return <button type="button" className="secondary-button"
    onClick={() => setState("confirm")}>{t("sleepInsights.deleteRequest")}</button>;
  return <div>
    <p>{t("sleepInsights.erasureWarning")}</p>
    {state === "error" && <p role="alert">{t("sleepInsights.erasureFailed")}</p>}
    <button type="button" className="secondary-button" disabled={state === "busy"}
      onClick={() => setState("idle")}>{t("sleepInsights.erasureCancel")}</button>
    <button type="button" className="secondary-button" disabled={state === "busy"}
      onClick={() => void request()}>{t("sleepInsights.erasureConfirm")}</button>
  </div>;
}

function Download({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [status, setStatus] = useState("idle");
  async function download() {
    setStatus("busy");
    try {
      const rows = await getAllSleeps(id);
      if (!mounted.current || useAppStore.getState().currentBabyId !== id)
        return;
      if (
        rows.some((r) => r.baby_id !== id || r.deleted_at) ||
        new Set(rows.map((r) => r.id)).size !== rows.length
      )
        throw Error();
      const data = rows.map(
        ({ starttime, endtime, sleep_type, rate, note, durationminutes }) => ({
          starttime,
          endtime,
          sleep_type,
          rate,
          note,
          durationminutes,
        }),
      );
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download =
        "sleepy-" + new Date().toISOString().slice(0, 10) + ".json";
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      link.click();
      setStatus("idle");
    } catch {
      if (mounted.current) setStatus("error");
    }
  }
  return (
    <div className="settings-account">
      <button
        className="secondary-button"
        type="button"
        disabled={status === "busy"}
        onClick={download}
      >
        {status === "busy"
          ? t("common.loading")
          : t("sleepInsights.exportSleep", { name })}
      </button>
      <p className="muted">{t("sleepInsights.exportNote")}</p>
      {status === "error" && (
        <p role="alert">{t("sleepInsights.exportError")}</p>
      )}
    </div>
  );
}
