import { cpSync, existsSync, readFileSync } from "node:fs";
import { defineConfig, loadEnv } from "vite";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

import { isolated, testBackend, testConfig, verifyNativeTarget } from "./scripts/test-backend.mts";

export default defineConfig(async ({ mode }) => {
  const test = isolated(mode, process.env)
  if (mode === "native") {
    verifyNativeTarget(test, JSON.parse(readFileSync("capacitor.config.json", "utf8")),
      test ? process.env : loadEnv(mode, process.cwd(), "VITE_"))
  }
  const backend = test ? await testBackend(process.env) : null;
  return {
    ...(backend ? testConfig(backend) : {}),
    define: { ...(backend ? testConfig(backend).define : {}), __SLEEPY_TEST_NATIVE__: mode === "native" && test },
    build: {
      outDir: mode === "native" ? (test ? "dist-ios-test" : "dist-ios") : "dist",
      rolldownOptions: {
        output: { minify: { compress: { dropConsole: true } } },
        input: mode === "native" ? undefined : {
          app: fileURLToPath(new URL("./index.html", import.meta.url)),
        },
      },
    },
    plugins: [
      react(),
      // The public help center is web-only: never bundled into the iOS app or precached.
      mode !== "native" && existsSync("site/guide/index.html") && {
        name: "sleepy-help-center",
        writeBundle(options: { dir?: string }) {
          cpSync("site/guide", (options.dir ?? "dist") + "/guide", { recursive: true });
        },
      },
      backend && mode === "native" && {
        name: "sleepy-test-host",
        generateBundle() {
          this.emitFile({ type: "asset", fileName: "test-host.txt", source: new URL(backend.url).hostname });
        },
      },

      mode !== "native" && VitePWA({
        strategies: "injectManifest",

        srcDir: "src",
        filename: "sw.ts",

        registerType: "autoUpdate",
        // The app registers the custom injectManifest worker itself so it can
        // force update checks with updateViaCache: "none" (see main.tsx).
        injectRegister: false,

        manifest: {
          name: "Sleepy",
          short_name: "Sleepy",

          description:
            "Sleep and feeding tracker for the little ones.",

          theme_color: "#17131f",
          background_color: "#17131f",

          display: "standalone",

          start_url: "/",
          id: "/",

          orientation: "portrait-primary",

          icons: [
            {
              src: "/icons/icon-192.png",
              sizes: "192x192",
              type: "image/png",
            },
            {
              src: "/icons/icon-512.png",
              sizes: "512x512",
              type: "image/png",
            },
            {
              src: "/icons/icon-512-maskable.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },

        injectManifest: {
          globPatterns: [
            "**/*.{js,css,html,ico,png,svg,webp}",
          ],
          globIgnores: ["guide/**"],
        },
      }),
    ],
  };
});
