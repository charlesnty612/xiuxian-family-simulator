import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// P0: pure-frontend local build. Output goes to miniapp/client so the
// Host Node entry can serve it later; `vite` dev serves root index.html.
//
// P2-C 分包（P2 接口与边界 §11 收口项 4）：主 chunk 曾达 2.68 MB，体积几乎全部来自
// src/data/generated/tables 的 81 张原表（3.6 MB JSON）。这里用 manualChunks 把
// 生成表按表名散列切成 6 个 chunk、react 单独一包，入口 chunk 只剩应用代码。
// 只改分发方式，不改任何运行时行为：每个 chunk 仍是由入口静态 import 的同一批表对象，
// 单测与长跑读到的表值不变（hasFullBaseline 校验的是生成索引里的 81 表 / 17693 行）。
function tableBucket(name: string): string {
  let h = 7;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 6;
  return "tables-" + h;
}

export default defineConfig({
  plugins: [react()],
  root: ".",
  build: {
    outDir: "miniapp/client",
    emptyOutDir: false,
    assetsDir: "assets",
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          const p = id.replace(/\\/g, "/");
          const table = p.match(/data\/generated\/tables\/([^/]+)\.json$/);
          if (table) return tableBucket(table[1]);
          if (p.includes("node_modules")) {
            if (p.includes("/react/") || p.includes("/react-dom/") || p.includes("/scheduler/")) return "vendor-react";
            return "vendor";
          }
          return undefined;
        },
      },
    },
  },
  resolve: {
    alias: { "@core": fileURLToPath(new URL("./src/core", import.meta.url)) },
  },
});
