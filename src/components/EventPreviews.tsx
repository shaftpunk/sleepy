import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { useTranslation } from "../i18n";

import { previewLabels } from "../i18n/previewLabels";

export default function EventPreviews({ userId }: { userId: string }) {
  const { lang } = useTranslation();
  const [enabled, setEnabled] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = previewLabels[lang as keyof typeof previewLabels];
  useEffect(() => {
    let current = true;
    void supabase.from("notification_languages").select("event_previews")
      .eq("user_id", userId).maybeSingle().then(({ data, error }) => {
        if (!current) return;
        if (error) setFailed(true);
        else setEnabled(data?.event_previews === true);
      });
    return () => { current = false; };
  }, [userId]);

  async function save(next: boolean) {
    setBusy(true);
    const { error } = await supabase.from("notification_languages")
      .upsert({ user_id: userId, language: lang, event_previews: next })
      .select("event_previews").single();
    if (!error) setEnabled(next);
    setFailed(!!error);
    setBusy(false);
  }

  return <div className="notification-settings__card">
    <label className="notification-setting-row">
      <span><strong>{copy.title}</strong><br />
        {copy.description}</span>
      <input type="checkbox" disabled={busy || enabled === undefined} checked={enabled ?? false}
        onChange={e => void save(e.target.checked)} />
    </label>
    {failed && <p role="alert">{copy.error}</p>}
  </div>;
}
