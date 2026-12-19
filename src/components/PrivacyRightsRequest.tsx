import { useState, type FormEvent } from "react";
import { useTranslation } from "../i18n";
import { supabase } from "../lib/supabase";

const kinds = ["access", "correction", "portability", "restriction", "objection", "child_erasure"] as const;
type Kind = typeof kinds[number];

export default function PrivacyRightsRequest({ userId }: { userId: string }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<Kind>("access");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (state === "sending") return;
    setState("sending");
    try {
      const { data, error } = await supabase.rpc("submit_privacy_request", {
        p_expected_user: userId, p_kind: kind,
      });
      setState(!error && typeof data === "string" && data ? "sent" : "error");
    } catch {
      setState("error");
    }
  }

  return <details className="settings-card settings-card--stack privacy-request">
    <summary>{t("privacyOperations.requests")}</summary>
    <p>{t("privacyOperations.requestHelp")}</p>
    <form className="privacy-request-form" onSubmit={submit}>
      <label className="settings-field">
        <span>{t("privacyOperations.requestType")}</span>
        <select value={kind} disabled={state === "sending"} onChange={event => {
          const next = kinds.find(value => value === event.target.value);
          if (next) { setKind(next); setState("idle"); }
        }}>
          {kinds.map(value => <option key={value} value={value}>{t(`privacyOperations.${value}`)}</option>)}
        </select>
      </label>
      <button type="submit" className="secondary-button" disabled={state === "sending" || state === "sent"}>
        {t("privacyOperations.submit")}
      </button>
      {state === "sent" && <p role="status">{t("privacyOperations.received")}</p>}
      {state === "error" && <p role="alert">{t("sleepInsights.erasureFailed")}</p>}
    </form>
  </details>;
}
