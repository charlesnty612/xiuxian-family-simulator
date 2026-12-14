import React from "react";
import { createRoot } from "react-dom/client";
import App from "./ui/App.js";
// P3 水墨国风样式入口（负责人统一）：tokens→base→components→motion→壳层→移动→成员→经济→系统→战斗→引导→反馈。
// 其中 shell/responsive/member-cultivation/economy/systems/battle 由第二波各线交付，缺文件时本批收口一并补进。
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

const el = document.getElementById("root");
if (!el) throw new Error("missing #root mount");
createRoot(el).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
