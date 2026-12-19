import { useEffect, useState, type ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import { useAuth } from "../auth/AuthProvider";
import { useTranslation } from "../i18n";
import { supabase } from "../lib/supabase";
import { liveActivityBridge } from "../services/liveActivityService";
import { WEB_COMPATIBILITY, readPolicy, requiresUpdate, setClient, type Policy } from "../lib/clientCompatibility";
import { AccountSection } from "../pages/Settings";
import "./CompatibilityGate.css";
import Auth from "../pages/Auth";
import BabyLoader from "./BabyLoader";
import { LegalLinks } from "./LegalLinks";
import { useAppStore } from "../stores/appStore";

const cacheKey = "sleepy.compatibility.v1";
const ios = Capacitor.getPlatform() === "ios";

async function identify() {
  if (!ios) return setClient("web", String(WEB_COMPATIBILITY));
  try {
    const info = await Promise.race([liveActivityBridge.getAppInfo(),
      new Promise<null>(resolve => window.setTimeout(() => resolve(null), 2000))]);
    return setClient("ios", info?.build ?? "");
  } catch { return setClient("ios", ""); }
}

export default function CompatibilityGate({ children }: { children: ReactNode }) {
  const [blocked, setBlocked] = useState<Policy | null | undefined>(undefined);
  const { t } = useTranslation();
  useEffect(() => {
    let disposed = false, pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      const client = await identify();
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 4000);
      let policy: Policy | null = null;
      try {
        const { data, error } = await supabase.rpc("sleepy_compatibility").abortSignal(controller.signal);
        if (!error) policy = readPolicy(data);
        if (policy && !disposed) localStorage.setItem(cacheKey, JSON.stringify(policy));
      } catch { /* Offline or storage unavailable. */ }
      finally { window.clearTimeout(timeout); pending = false; }
      if (disposed) return;
      if (!policy) {
        try { policy = readPolicy(JSON.parse(localStorage.getItem(cacheKey) ?? "null")); } catch { /* no cached policy */ }
      }
      if (policy) setBlocked(requiresUpdate(policy, client) ? policy : null);
      else setBlocked(last => last ?? null);
    }
    void refresh();
    const timer = window.setInterval(refresh, 300000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    document.addEventListener("resume", refresh);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
      document.removeEventListener("resume", refresh);
    };
  }, []);
  if (blocked === undefined) return <main className="auth-page">{t("common.loading")}</main>;
  return blocked ? <UpdateRequired policy={blocked} /> : children;
}

export function UpdateRequired({ policy }: { policy: Policy }) {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const [login, setLogin] = useState(false);
  const { babies, currentBabyId, setCurrentBabyId } = useAppStore();
  if (login && !loading && !user) return <Auth />;
  return <main className="auth-page compatibility-page">
    <section className="auth-card">
      <h1>{t("compatibility.title")}</h1>
      <p>{t("compatibility.message")}</p>
      {ios && policy.app_id && <a className="primary-button" href={"https://apps.apple.com/app/id" + policy.app_id}
        target="_blank" rel="noopener noreferrer">{t("compatibility.store")}</a>}
      <button type="button" className="secondary-button" onClick={async () => {
        try { if (!ios) await (await navigator.serviceWorker?.getRegistration())?.update(); }
        catch { /* A reload can still recover an already installed update. */ }
        window.location.reload();
      }}>{t(ios ? "common.retry" : "compatibility.reload")}</button>
      <h2>{t("settings.accountTitle")}</h2>
      {!loading && (user ? <BabyLoader key={user.id}>
        {babies.length > 1 && <select className="settings-select" aria-label={t("settings.accountTitle")}
          value={currentBabyId ?? ""} onChange={e => setCurrentBabyId(e.target.value)}>
          {babies.map(baby => <option key={baby.id} value={baby.id}>{baby.name}</option>)}
        </select>}
        <AccountSection />
      </BabyLoader> : <button type="button" className="secondary-button"
        onClick={() => setLogin(true)}>{t("compatibility.signIn")}</button>)}
      <LegalLinks />
    </section>
  </main>;
}
