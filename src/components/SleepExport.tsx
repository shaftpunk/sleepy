import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../stores/appStore";
import { getAllSleeps } from "../services/sleepService";
import { useTranslation } from "../i18n";
import { httpsDestination } from "../lib/httpsDestination";

const deletion = httpsDestination(import.meta.env.VITE_SLEEPY_DELETE_URL);
export default function SleepExport() {
  const baby = useAppStore((s) =>
    s.babies.find((b) => b.id === s.currentBabyId),
  );
  const { t } = useTranslation();
  return (
    <>
      {baby && <Download key={baby.id} id={baby.id} name={baby.name} />}
      {deletion && (
        <a
          className="secondary-button"
          href={deletion}
          rel="noopener noreferrer"
          target="_blank"
        >
          {t("sleepInsights.deleteRequest")}
        </a>
      )}
    </>
  );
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
