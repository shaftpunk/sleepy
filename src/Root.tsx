import { useEffect, useState } from "react";

import CompatibilityGate from "./components/CompatibilityGate";
import App from "./App";
import { AuthProvider } from "./auth/AuthProvider";
import AuthGate from "./components/AuthGate";
import BabyLoader from "./components/BabyLoader";
import SplashScreen from "./components/SplashScreen";
import { useAppStore } from "./stores/appStore";
import { useLoadAliveStyles } from "./themes/alive/useLoadAliveStyles";
import { useLoadOutrunStyles } from "./themes/outrun/useLoadOutrunStyles";
import { HouseholdContextProvider } from "./households/HouseholdContextProvider";
import { EntitlementProvider } from "./entitlements/EntitlementProvider";
import { RevenueCatSession, RevenueCatHouseholdContext } from "./purchases/RevenueCatSession";
import { htmlLang } from "./i18n";

// Load auth and data underneath the brief startup overlay.
const SPLASH_DURATION_MS = 1200;


export default function Root() {
  const [showSplash, setShowSplash] = useState(true);
  const visualTheme = useAppStore((state) => state.visualTheme);
  const theme = useAppStore((state) => state.theme);
  const language = useAppStore((state) => state.language);

  useEffect(() => {
    const timer = window.setTimeout(() => setShowSplash(false), SPLASH_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, []);

  // Applied to <html> (not a wrapping div) so every element - including
  // <body> itself, useful for covering mobile overscroll/bounce - is a
  // valid CSS descendant of `[data-visual-theme="outrun"]` in outrun.css.
  useEffect(() => {
    document.documentElement.dataset.visualTheme = visualTheme;
  }, [visualTheme]);

  // Colour scheme on <html> (a separate attribute, so existing [data-theme]
  // rules don't start matching <html>) lets the Default canvas cover iOS
  // overscroll. Default also tints the browser/status chrome; Alive and Outrun
  // keep their previous behaviour (no theme-color).
  useEffect(() => {
    document.documentElement.dataset.appearance = theme;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"][data-sleepy]');
    if (visualTheme !== "default") { meta?.remove(); return; }
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      meta.dataset.sleepy = "";
      document.head.appendChild(meta);
    }
    meta.content = getComputedStyle(document.documentElement).getPropertyValue(
      theme === "light" ? "--default-light" : "--default-dark",
    ).trim();
  }, [theme, visualTheme]);

  // Optional theme styles and assets are loaded only when selected, keeping
  // the original theme's initial bundle lean.
  useLoadOutrunStyles(visualTheme === "outrun");
  useLoadAliveStyles(visualTheme === "alive");

  return (
    <div data-theme={theme} lang={htmlLang(language)}>
      <AuthProvider>
        <CompatibilityGate>
        <RevenueCatSession>
        <AuthGate>
          <BabyLoader>
            <HouseholdContextProvider>
              <RevenueCatHouseholdContext />
              <EntitlementProvider><App /></EntitlementProvider>
            </HouseholdContextProvider>
          </BabyLoader>
        </AuthGate>
        </RevenueCatSession>
        </CompatibilityGate>
      </AuthProvider>

      {showSplash && <SplashScreen duration={SPLASH_DURATION_MS} />}
    </div>
  );
}
