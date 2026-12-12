import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// P0: pure-frontend local build. Output goes to miniapp/client so the
// Host Node entry can serve it later; `vite` dev serves root index.html.
export default defineConfig({
  plugins: [react()],
  root: ".",
  build: {
    outDir: "miniapp/client",
    emptyOutDir: false,
    assetsDir: "assets",
  },
  resolve: {
    alias: { "@core": fileURLToPath(new URL("./src/core", import.meta.url)) },
  },
});
