import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => ({
  build: {
    outDir: mode === "native" ? "dist-ios" : "dist",
    rollupOptions: mode === "native" ? undefined : {
      input: {
        app: fileURLToPath(new URL("./index.html", import.meta.url)),
        traffic: fileURLToPath(new URL("./admin-traffic.html", import.meta.url)),
      },
    },
  },
  plugins: [
    react(),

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
      },
    }),
  ],
}));
