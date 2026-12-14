import React from "react";
import { createRoot } from "react-dom/client";
import App from "./ui/App.js";
import { restoreOrientation } from "./ui/shell/orientation.js";
// P3 水墨国风样式入口（负责人统一）：tokens→base→components→motion→壳层→移动→成员→经济→系统→战斗→引导→反馈。
// 游戏直接铺满整个宿主窗口：竖屏/横屏由窗口自身尺寸决定（见 ui/shell/orientation.ts），
// 不再有 iframe 手机机身与分辨率工具条，因此也没有 emulator.css 入口。
import "./ui/styles/tokens.css";
import "./ui/styles/base.css";
import "./ui/styles/components.css";
import "./ui/styles/motion.css";
import "./ui/styles/shell.css";
import "./ui/styles/responsive.css";
import "./ui/styles/member-cultivation.css";
import "./ui/styles/economy.css";
import "./ui/styles/systems.css";
import "./ui/styles/battle.css";
import "./ui/styles/guide.css";
import "./ui/styles/feedback.css";

// 上次选过的窗口方向在独立窗口里恢复一次；内嵌面板或旧宿主下自动跳过。
void restoreOrientation();

const el = document.getElementById("root");
if (!el) throw new Error("missing #root mount");
createRoot(el).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
