import { useRef, useState } from "react";

import { useTranslation } from "../i18n";
import SleepyIcon from "./SleepyIcon";
import { sendFamilyMessage } from "../services/familyMessageService";
import { useModalAccessibility } from "../hooks/useModalAccessibility";

type Props = {
  babyId: string;
  babyName: string;
  onClose: () => void;
};

export default function FamilyMessageModal({
  babyId,
  babyName,
  onClose,
}: Props) {
  const { t } = useTranslation();
  const [sending, setSending] = useState(false);
  const dialogRef = useModalAccessibility<HTMLElement>(onClose, !sending);
  const sendingRef = useRef(false);
  const [result, setResult] = useState<
    "sent" | "noRecipients" | "error" | null
  >(null);

  async function send() {
    if (sendingRef.current) return;

    try {
      sendingRef.current = true;
      setSending(true);
      setResult(null);

      const delivery = await sendFamilyMessage(babyId);
      setResult(delivery.sent > 0 ? "sent" : "noRecipients");
    } catch {
      setResult("error");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={sending ? undefined : onClose}>
      <section
        className="feed-modal family-message-modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="family-message-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <p className="eyebrow">{babyName}</p>
            <h2 id="family-message-title">{t("familyMessage.title")}</h2>
          </div>

          <button
            type="button"
            className="modal-close"
            disabled={sending}
            aria-label={t("familyMessage.close")}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <p>{t("familyMessage.genericNotice")}</p>
        <button type="button" className="primary-button" disabled={sending} onClick={() => void send()}>
          {sending ? t("familyMessage.sending") : t("familyMessage.sendAlert")}
        </button>

        {result === "sent" && (
          <p className="settings-success" role="status">
            <SleepyIcon name="family" className="notification-feature-icon" />
            {t("familyMessage.sent")}
          </p>
        )}

        {result === "noRecipients" && (
          <p className="muted" role="status">
            <SleepyIcon name="family" className="notification-feature-icon" />
            {t("familyMessage.noRecipients")}
          </p>
        )}

        {result === "error" && (
          <p className="settings-error" role="alert">
            <SleepyIcon name="warning" className="notification-feature-icon" />
            {t("familyMessage.error")}
          </p>
        )}
      </section>
    </div>
  );
}
