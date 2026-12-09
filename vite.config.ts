import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  publicDir: "library-public",
  server: { proxy: { "/api": "http://127.0.0.1:8091" } },
  build: { outDir: "dist-library", chunkSizeWarningLimit: 900 },
});
