import { pendingCopy } from "../intelligence/pendingCopy";
import { useEffect, useState } from "react";
import { useTranslation, LOCALES } from "../i18n";
import { usePending } from "./usePending";
import { pending, changed, type Entry } from "./queue";
import { replay } from "./replay";
import type { HouseholdContext } from "../households/context";

export default function PendingPanel({
  refresh,
}: {
  refresh: (kind: Entry["change"]["kind"]) => Promise<unknown>;
}) {
  const { scope } = usePending();
  return (
    scope && (
      <Queue key={JSON.stringify(scope)} scope={scope} refresh={refresh} />
    )
  );
}
function Queue({
  scope,
  refresh,
}: {
  scope: HouseholdContext;
  refresh: (kind: Entry["change"]["kind"]) => Promise<unknown>;
}) {
  const { t, lang } = useTranslation();
  const [rows, set] = useState<Entry[]>([]);
  const [error, fail] = useState(false);
  const [busy, wait] = useState(false);
  const { babyId, householdId, userId } = scope;
  useEffect(() => {
    if (!navigator.locks || !window.indexedDB) return;
    let live = true;
    const load = () =>
      void pending({ babyId, householdId, userId }).then(
        (r) => {
          if (live) set(r);
        },
        () => fail(true),
      );
    load();
    window.addEventListener(changed, load);
    return () => {
      live = false;
      window.removeEventListener(changed, load);
    };
  }, [babyId, householdId, userId]);
  async function act(entry: Entry, action: "sync" | "stop" | "discard") {
    if (busy || (action === "discard" && !confirm(pendingCopy[lang].discard)))
      return;
    wait(true);
    fail(false);
    try {
      await pending(scope, async (list) => {
        const row = list.find((r) => r.key === entry.key);
        if (!row || JSON.stringify(row) !== JSON.stringify(entry))
          throw Error("Changed");
        if (action === "stop" && row.change.kind === "sleep") {
          if (Date.now() <= Date.parse(row.change.start)) throw Error("Time");
          row.change.end = new Date().toISOString();
          return list;
        }
        if (action === "sync") await replay(scope, row);
        return list.filter((r) => r !== row);
      });
      if (action === "sync") await refresh(entry.change.kind);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {error && <p role="alert">{t("settling.conflict")}</p>}
      {rows.length > 0 && (
        <section aria-live="polite">
          <strong>{t("settling.pending")}</strong>
          {rows.map((entry, i) => {
            const c = entry.change;
            const stamp = (date: string) =>
              new Date(date).toLocaleString(LOCALES[lang], {
                dateStyle: "short",
                timeStyle: "short",
              });
            return (
              <div key={entry.key}>
                <p>
                  {t(
                    c.kind === "feed"
                      ? "common.feeding"
                      : c.kind === "diaper"
                        ? "diaper.label"
                        : "common.sleep",
                  )}{" "}
                  ·{" "}
                  {stamp(
                    c.kind === "feed"
                      ? c.values.starttime!
                      : c.kind === "diaper"
                        ? c.at
                        : c.start,
                  )}
                  {"end" in c && c.end && " – " + stamp(c.end)}
                </p>
                {c.kind === "sleep" && !c.end && (
                  <button
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => act(entry, "stop")}
                  >
                    {t("settling.wake")}
                  </button>
                )}
                <button
                  className="secondary-button"
                  disabled={busy || i !== 0}
                  onClick={() => act(entry, "sync")}
                >
                  {pendingCopy[lang].sync}
                </button>
                <button
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => act(entry, "discard")}
                >
                  {t("common.cancel")}
                </button>
              </div>
            );
          })}
        </section>
      )}
    </>
  );
}
