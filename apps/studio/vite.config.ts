import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  resolve: {
    alias: {
      "@aigm/engine": fileURLToPath(
        new URL("../../packages/engine/src/index.ts", import.meta.url),
      ),
      "@aigm/kit-rpg": fileURLToPath(
        new URL("../../packages/kit-rpg/src/index.ts", import.meta.url),
      ),
      "@aigm/kit-tcg": fileURLToPath(
        new URL("../../packages/kit-tcg/src/index.ts", import.meta.url),
      ),
      "@aigm/kit-trpg": fileURLToPath(
        new URL("../../packages/kit-trpg/src/index.ts", import.meta.url),
      ),
      "@aigm/kit-vn": fileURLToPath(
        new URL("../../packages/kit-vn/src/index.ts", import.meta.url),
      ),
      "@aigm/project": fileURLToPath(
        new URL("../../packages/project/src/index.ts", import.meta.url),
      ),
      "@aigm/runtime-web": fileURLToPath(
        new URL("../../packages/runtime-web/src/index.ts", import.meta.url),
      ),
      "@aigm/schema/migrations": fileURLToPath(
        new URL("../../packages/schema/src/migrations.ts", import.meta.url),
      ),
      "@aigm/schema": fileURLToPath(
        new URL("../../packages/schema/src/index.ts", import.meta.url),
      ),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
});
