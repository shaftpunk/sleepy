import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { consumeNativePushPath, subscribeNativePush } from "../services/nativePushService";
import { useAuth } from "../auth/AuthProvider";
import { useAppStore } from "../stores/appStore";
import { supabase } from "../lib/supabase";

// Serialize quick language changes so a slower earlier write cannot win.
let pending = Promise.resolve();

function useNotificationLanguage() {
  const { user } = useAuth();
  const id = user?.id;
  const language = useAppStore(state => state.language);
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    // Avoid replacing an explicit choice from another device on every cold start.
    const key = "sleepy.notification-language." + id;
    let synced = false;
    const sync = () => {
      pending = pending.then(async () => {
        if (cancelled || synced) return;
        if (localStorage.getItem(key) === language) {
          synced = true;
          return;
        }
        localStorage.removeItem(key);
        const { error } = await supabase.from("notification_languages")
          .upsert({ user_id: id, language }, { onConflict: "user_id" })
          .abortSignal(AbortSignal.timeout(10000));
        synced = !error;
        if (synced) localStorage.setItem(key, language);
      }).catch(() => { /* Retry only on reconnect or next foreground. */ });
    };
    const resume = () => { if (!document.hidden) sync(); };
    sync();
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", resume);
    return () => {
      cancelled = true;
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [id, language]);
}

export default function NativePushNavigation() {
  useNotificationLanguage();
  const navigate = useNavigate();
  useEffect(() => {
    const route = () => { const path = consumeNativePushPath(); if (path) navigate(path); };
    const unsubscribe = subscribeNativePush(route);
    route();
    return unsubscribe;
  }, [navigate]);
  return null;
}
