import { usePending } from "../offline/usePending";
import { useId, useState } from "react";

import {
  createFeed,
  deleteFeed,
  updateFeed,
  type FeedRecord,
  type FeedSide,
  type FeedType,
} from "../services/feedService";

import { useAppStore } from "../stores/appStore";
import { feedTypeLabel, sideLabel } from "../lib/format";
import { useModalAccessibility } from "../hooks/useModalAccessibility";
import { useTranslation } from "../i18n";

type Props = {
  feed?: FeedRecord | null;
  nextSide?: FeedSide | null;
  allowDelete?: boolean;
  initialTime?: Date;
  onClose: () => void;
  onSaved: () => void;
};

function localDateTime(date?: string, initialTime?: Date) {
  const d = date ? new Date(date) : initialTime ?? new Date();
  const offset = d.getTimezoneOffset() * 60000;

  return new Date(d.getTime() - offset)
    .toISOString()
    .slice(0, 16);
}

export default function FeedModal({
  feed,
  nextSide,
  allowDelete,
  initialTime,
  onClose,
  onSaved,
}: Props) {
  const offline = usePending();
  const { t, lang } = useTranslation();
  const titleId = useId();
  const dialogRef = useModalAccessibility(onClose);

  const currentBabyId = useAppStore(
    (state) => state.currentBabyId,
  );

  const babies = useAppStore(
    (state) => state.babies,
  );

  const currentBaby = babies.find(
    (baby) => baby.id === currentBabyId,
  );

  const [feedType, setFeedType] =
    useState<FeedType>(
      feed?.feedtype ?? "bottle",
    );

  const [amount, setAmount] = useState(
    feed?.amountml?.toString() ?? "",
  );

  const [side, setSide] =
    useState<FeedSide>(
      feed?.side ?? null,
    );

  const [note, setNote] =
    useState(feed?.note ?? "");

  const [time, setTime] = useState(
    localDateTime(feed?.starttime, initialTime),
  );

  const [saving, setSaving] =
    useState(false);

  const [deleteFailed, setDeleteFailed] = useState(false);

  async function handleSave(removing = false) {
    if (saving) return;
    if (!currentBabyId) {
      console.error(
        "Cannot save feeding: no baby selected.",
      );
      return;
    }

    try {
      setSaving(true);

      setDeleteFailed(false);
      if (removing && feed) {
        await deleteFeed(feed.id);
        await onSaved();
        onClose();
        return;
      }

      const values = {
        baby_id: currentBabyId,

        feedtype: feedType,

        amountml:
          feedType === "bottle" && amount
            ? Number(amount)
            : null,

        side:
          feedType === "breast"
            ? side
            : null,

        note:
          note.trim() || null,

        starttime:
          new Date(time).toISOString(),
      };

      if (!navigator.onLine) {
        if (feed && (!feed.updated_at || feed.baby_id!==currentBabyId)) throw Error("Revision");
        await offline.enqueue(currentBabyId,{kind:"feed",values,edit:feed?{id:feed.id,updated:feed.updated_at!}:undefined});
        onClose();
        return;
      }
      if (feed) {
        await updateFeed(
          feed.id,
          values,
        );
      } else {
        await createFeed(values);
      }

      await onSaved();
      onClose();
    } catch {
      setDeleteFailed(true);
    } finally {
      setSaving(false);
    }
  }

  const feedTypeOptions: {
    value: FeedType;
    icon: string;
  }[] = [
    { value: "bottle", icon: "🍼" },
    { value: "breast", icon: "♡" },
    { value: "food", icon: "🥣" },
  ];

  const sideOptions: FeedSide[] = ["left", "right", "both"];

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
    >
      <div
        className="feed-modal"
        ref={dialogRef}
        role="dialog" aria-modal="true" aria-labelledby={titleId}
        onClick={(event) =>
          event.stopPropagation()
        }
      >
        <div className="modal-header">
          <div>
            <p className="eyebrow">
              {currentBaby?.name ??
                t("common.appName")}
            </p>

            <h2 id={titleId}>
              {feed
                ? t("feeding.editTitle")
                : t("feeding.registerTitle")}
            </h2>
          </div>

          <button
            className="modal-close"
            type="button" aria-label={t("common.close")}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="feed-type-grid">
          {feedTypeOptions.map(
            ({ value, icon }) => (
              <button
                key={value}
                aria-pressed={feedType === value}
                className={
                  feedType === value
                    ? "feed-type-button active"
                    : "feed-type-button"
                }
                onClick={() =>
                  setFeedType(value)
                }
              >
                {icon}
                <span>{feedTypeLabel(value, lang)}</span>
              </button>
            ),
          )}
        </div>

        <label className="form-field">
          <span>{t("feeding.dateAndTime")}</span>

          <input
            className="datetime-input"
            type="datetime-local"
            value={time}
            onChange={(event) =>
              setTime(
                event.target.value,
              )
            }
          />
        </label>

        {feedType === "bottle" && (
          <label className="form-field">
            <span>{t("feeding.amount")}</span>

            <div className="amount-input">
              <input
                type="number"
                min="0"
                inputMode="numeric"
                placeholder="120"
                value={amount}
                onChange={(event) =>
                  setAmount(
                    event.target.value,
                  )
                }
              />

              <span>ml</span>
            </div>
          </label>
        )}

        {feedType === "breast" && (
          <div className="form-field">
            <span>{t("feeding.side")}</span>
            {!feed && nextSide && <p className="muted">{t("home.nextFeedSide", { side: (sideLabel(nextSide, lang) ?? "").toLowerCase() })}</p>}

            <div className="side-buttons">
              {sideOptions.map(
                (value) => (
                  <button
                    key={value}
                    aria-pressed={side === value}
                    className={
                      side === value
                        ? "side-button active"
                        : "side-button"
                    }
                    onClick={() =>
                      setSide(value)
                    }
                  >
                    {sideLabel(value, lang)}
                  </button>
                ),
              )}
            </div>
          </div>
        )}

        <label className="form-field">
          <span>{t("feeding.note")}</span>

          <textarea
            placeholder={t("feeding.notePlaceholder")}
            value={note}
            onChange={(event) =>
              setNote(
                event.target.value,
              )
            }
          />
        </label>

        <button
          className="primary-button"
          onClick={() => void handleSave()}
          disabled={
            saving ||
            !time ||
            !currentBabyId
          }
        >
          {saving
            ? t("common.saving")
            : feed
              ? t("common.saveChanges")
              : t("feeding.saveButton")}
        </button>
        {allowDelete && feed && <button type="button" className="secondary-button" disabled={saving}
          onClick={() => { if (window.confirm(t("common.confirmDeleteFeed"))) void handleSave(true); }}>
          {t("common.deleteFeedingAria")}
        </button>}
        {deleteFailed && <p className="form-error" role="alert">{t("settling.conflict")}</p>}
      </div>
    </div>
  );
}
