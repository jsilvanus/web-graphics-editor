import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@jsilvanus/graphics-editor": fileURLToPath(
        new URL("../../packages/graphics-editor/src/index.ts", import.meta.url),
      ),
    },
  },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:3101",
      "/auth": "http://127.0.0.1:3101",
    },
  },
});
