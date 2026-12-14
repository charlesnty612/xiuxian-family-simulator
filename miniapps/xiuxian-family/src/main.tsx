import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./ui/App.js";
import { EmulatorShell, shouldUseEmulator } from "./ui/emulator/EmulatorShell.js";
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
import "./ui/styles/emulator.css";

/**
 * 入口分流（显示优化：可选分辨率）：
 * - 桌面宽屏且不在 iframe 内 → 渲染手机模拟器外壳，游戏在所选分辨率的 iframe 里跑；
 * - 真机 / 窄屏 / iframe 内（frame=1）→ 直接渲染游戏，保持原有全屏行为。
 * 视口变化时重判一次，窗口缩到 600px 以内就回到全屏游戏。
 */
function Root() {
  const [emulator, setEmulator] = useState(() => shouldUseEmulator());
  useEffect(() => {
    const onResize = (): void => setEmulator(shouldUseEmulator());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return emulator ? <EmulatorShell /> : <App />;
}

const el = document.getElementById("root");
if (!el) throw new Error("missing #root mount");
createRoot(el).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
