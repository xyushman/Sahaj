import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiBase = process.env.VITE_API_BASE ?? "http://localhost:8080";

export default defineConfig(({ command, isPreview }) => ({
  plugins: [react()],
  // The console ships under /console/ so one origin can serve the product, the
  // console and the API. Dev keeps / so the QA harness and deep links work;
  // preview must use the built base or its assets 404.
  base: command === "build" || isPreview ? (process.env.ADMIN_BASE ?? "/console/") : "/",
  server: {
    port: 5174,
    proxy: {
      "/v1": {
        target: apiBase,
        changeOrigin: true,
        ws: false,
      },
    },
  },
  preview: {
    proxy: {
      "/v1": {
        target: apiBase,
        changeOrigin: true,
        ws: false,
      },
    },
  },
}));
