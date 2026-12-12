import { defineConfig } from "vite";

export default defineConfig({
  server: {
    port: 5175,
    strictPort: true,
  },
  build: {
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: "sahaj-widget",
    },
    target: "es2020",
  },
});
