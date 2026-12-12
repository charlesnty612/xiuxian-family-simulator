/**
 * P2-A 取证页：把确定性存档写进 localStorage，再启动**真实 App 壳**（同一份 src/ui/App）。
 * 窗口从底部功能栏点开，是壳里的真窗口，不是单独渲染的组件。
 * URL 参数：?case=<场景名>（场景只影响存档内容，不影响壳）。
 */
import React from "react";
import { createRoot } from "react-dom/client";
import App from "../../../src/ui/App.js";
import { SAVE_KEYS, saveStorageKey } from "../../../src/core/saveKeys.js";
import { seedSave } from "./seed.js";

// 每次打开取证页重播种：刷新 outTime 防止离线弹窗插进来遮住被测窗口。
const data = seedSave();
data.config.outTime = Date.now();
// 场景分支：?case=dazhen0 专拍「宝玉为 0 时大阵升级禁用」（其余场景共用同一播种存档）。
const caseName = new URLSearchParams(location.search).get("case") ?? "";
if (caseName === "dazhen0") data.dazhenInfo.num = 0;
for (const key of SAVE_KEYS) {
  window.localStorage.setItem(saveStorageKey(key), JSON.stringify(data[key]));
}
(window as unknown as { __p2aSave: unknown }).__p2aSave = data;
const boot = document.getElementById("boot");
if (boot) boot.remove();
createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
