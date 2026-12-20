import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useTranslation } from "../i18n";
import { useAppStore } from "../stores/appStore";
import { GuardianAuthority } from "./GuardianAuthority";
import { emptyGuardianStatement, guardianStatementComplete, type GuardianStatement } from "./guardianStatement";

const DISMISSED = "sleepy.guardianConsentLater.v1";

// One-time, non-blocking consent request for children added before explicit consent existed.
// It never changes the log or access; it hides on any error and can be postponed for the session.
export default function GuardianConsentPrompt({ userId }: { userId: string }) {
  const { t } = useTranslation();
  const babies = useAppStore(state => state.babies);
  const [pending, setPending] = useState<string[]>([]);
  const [statement, setStatement] = useState<GuardianStatement>(emptyGuardianStatement);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [later, setLater] = useState(() => {
    try { return sessionStorage.getItem(DISMISSED) === userId; } catch { return false; }
  });

  useEffect(() => {
    // Postponed for this session: nothing to show, so nothing to ask the server.
    if (later) return;
    let current = true;
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("children_needing_consent");
        if (current && !error && Array.isArray(data)) {
          setPending(data.filter((id): id is string => typeof id === "string"));
        }
      } catch { /* The prompt is optional; never interrupt the app. */ }
    })();
    return () => { current = false; };
  }, [userId, later]);

  const children = babies.filter(baby => pending.includes(baby.id));
  if (later || (children.length === 0 && state !== "saved")) return null;
  if (state === "saved") return <p className="muted" role="status">{t("privacyOperations.consentSaved")}</p>;

  async function give() {
    if (!guardianStatementComplete(statement)) return;
    setState("saving");
    try {
      for (const child of children) {
        const { error } = await supabase.rpc("give_guardian_consent", {
          p_baby_id: child.id, p_adult_confirmed: statement.adult, p_authority: statement.authority,
        });
        if (error) throw error;
      }
      setPending([]);
      setState("saved");
    } catch {
      setState("failed");
    }
  }

  function postpone() {
    try { sessionStorage.setItem(DISMISSED, userId); } catch { /* Session-only preference. */ }
    setLater(true);
  }

  return <section className="consent-prompt" aria-labelledby="guardian-consent-title">
    <h2 id="guardian-consent-title">{t("privacyOperations.consentPromptTitle")}</h2>
    <p>{t("privacyOperations.consentPromptBody")}</p>
    <p><strong>{children.map(child => child.name).join(", ")}</strong></p>
    <GuardianAuthority value={statement} onChange={setStatement} />
    {state === "failed" && <p role="alert">{t("privacyOperations.consentFailed")}</p>}
    <div className="settings-detail-actions">
      <button type="button" className="primary-button" disabled={state === "saving" || !guardianStatementComplete(statement)}
        onClick={() => void give()}>{t("privacyOperations.consentGive")}</button>
      <button type="button" className="secondary-button" disabled={state === "saving"}
        onClick={postpone}>{t("privacyOperations.consentLater")}</button>
    </div>
  </section>;
}
