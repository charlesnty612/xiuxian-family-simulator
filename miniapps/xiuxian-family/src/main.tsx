import React from "react";
import { createRoot } from "react-dom/client";
import App from "./ui/App.js";
import { restoreOrientation } from "./ui/shell/orientation.js";
// P3 水墨国风样式入口（负责人统一）：tokens→base→components→motion→壳层→移动→成员→经济→系统→战斗→
// 五个域专属样式（win-*）→引导→反馈。
// 五个 win-*.css 由基座预建、各域窗口线各写各的（.wx-mbr-* / .wx-cul-* / .wx-eco-* / .wx-btl-* / .wx-sys-*），
// 放在 components 之后、guide/feedback 之前：既能让域样式覆盖通用组件默认值，又不压过引导与反馈层。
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
import "./ui/styles/win-member.css";
import "./ui/styles/win-cultivation.css";
import "./ui/styles/win-economy.css";
import "./ui/styles/win-battle.css";
import "./ui/styles/win-system.css";
// V2 阶段二：高频窗口专属样式（宝物 / 产业 / 历练），放在 win-* 之后、引导与反馈之前。
import "./ui/styles/win-baowu.css";
import "./ui/styles/win-estate.css";
import "./ui/styles/win-lilian.css";
// V2 阶段三：标题条 `?` 帮助气泡（去说明书化），与窗口层同层加载。
import "./ui/styles/win-help.css";
// V2.1：待办汇总浮标 / 家族编年史 / 桌面快捷键说明 / 头像互动按钮。
import "./ui/styles/v21.css";
import "./ui/styles/guide.css";
import "./ui/styles/feedback.css";

import { configureBalance } from "./core/balance.js";

// 可玩性平衡层：启用按境界归一化的修为曲线（见 core/balance.ts 与进度存档 §12），
// 只影响运行时，不动生成数据基线；单测与取证默认不启用。
configureBalance({
  expCurve: true,
  expSpeed: 0.06,
  // 三段锚点：≤10 层慢热、11–30 层加速、31 层以上长尾（速度按探针标定，见进度存档 §12.3）
  expBands: [[1, 0.08], [11, 0.072], [31, 0.004]],
  familyCap: 39,
  useScale: 0.3,
  incomeScale: 0.7,
});

// 上次选过的窗口方向在独立窗口里恢复一次；内嵌面板或旧宿主下自动跳过。
void restoreOrientation();

const el = document.getElementById("root");
if (!el) throw new Error("missing #root mount");
createRoot(el).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
