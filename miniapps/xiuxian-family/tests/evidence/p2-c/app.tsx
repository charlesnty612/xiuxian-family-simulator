/**
 * P2-C 取证页：把确定性存档写进 localStorage，再启动**真实 App 壳**（同一份 src/ui/App）。
 * 窗口从底部功能栏点开，是壳里的真窗口，不是单独渲染的组件。
 * URL 参数：?case=<场景名>（场景只影响存档内容，不影响壳）。
 */
import React from "react";
import { createRoot } from "react-dom/client";
import App from "../../../src/ui/App.js";
import { SAVE_KEYS, saveStorageKey } from "../../../src/core/saveKeys.js";
import { defaultGameConfig } from "../../../src/core/configRuntime.js";
import { createSeededRandom } from "../../../src/core/random.js";
import { checkWubiInfoAdd } from "../../../src/core/wubi.js";
import { applyRolePage } from "../../../src/core/settlement.js";
import { dispatchLilian, ensureLilianState, lilianList } from "../../../src/core/lilian.js";
import { findFamilyNoBaby } from "../../../src/core/settlement.js";
import { seedSave } from "./seed.js";
import { registerAllDomainEvents } from "../../../src/core/events/domain/index.js";
import { applyEventOption, runDailyEventChain } from "../../../src/core/events/index.js";
import type { EventPacket } from "../../../src/core/events/types.js";
import { emitEvent } from "../../../src/ui/shell/eventBus.js";

const caseName = new URLSearchParams(location.search).get("case") ?? "";
const data = seedSave(caseName);
// 每次打开取证页重播种：刷新 outTime 防止离线弹窗插进来遮住被测窗口。
data.config.outTime = Date.now();
if (caseName === "duishou") data.base.duisNum = 3;
// 收服成功取证（?case=duishou-win）：只把我方四维拉高，使「收服狼谷郑家」这场 6 人战必胜，
// 用于验证「胜利 → state=1 / duisNum+1 / 占其峰」这条成功支路（默认档四维 1000 打不赢）。
if (caseName === "duishou-win") {
  data.base.duisNum = 3;
  for (const m of Object.values(data.roleInfo1.objs)) {
    applyRolePage(data, { att: 400000, hp: 400000, def: 400000, speed: 400000 }, m.id);
  }
}
// 武比配对取证：本机时间控件没有「逐日推进」，这里直接调用与 dayRefresh 同一个真实函数
// checkWubiInfoAdd（6/1、12/1 的接线另有 timeSettlement 集成与长跑覆盖）。
if (caseName === "wubi") {
  data.base.openIcon.includes(100015) || data.base.openIcon.push(100015);
  checkWubiInfoAdd(data, { config: defaultGameConfig, rng: createSeededRandom(20260601) });
}
// 历练「已归来待结算」取证：用真实的 dispatchLilian 派出一队，再把 days 归零
// （等价于 dayRefresh 递减到 0；本机时间控件没有逐日推进，用同一条数据面构造）。
if (caseName === "lilian-out") {
  const first = lilianList(defaultGameConfig)[0];
  const ids = findFamilyNoBaby(data)
    .filter((r) => Number(r.jinjie) >= Number((first as { realm_id?: number }).realm_id ?? 0))
    .slice(0, 2)
    .map((r) => r.id);
  dispatchLilian(data, defaultGameConfig, Number((first as { id: number }).id), ids);
  ensureLilianState(data).objs[String(Number((first as { id: number }).id))].days = 0;
}
/**
 * 天降神物取证（?case=shenwu）：它没有功能栏入口（原文 lz_open 100012 是 type=0），真实入口是
 * 「1 月 1 日事件链产出 33 号包 → 壳层按 payload.openWindow 直开窗」。
 * 本机时间控件停不到 1/1 等链触发，这里在**写快照之前**调用同一个真实链函数 runDailyEventChain
 * （1/1、已解锁 100012）：链在处理器里完成年度清聚合与显物，结果随快照落进 localStorage。
 * 挂载后再经**真实事件总线**把带 openWindow 的包投给壳，由壳按生产路径直开窗。
 * 关键顺序：先跑链 → 再序列化 → 再挂载，否则壳读到的是没显物的旧快照（曾因此显示 0 件）。
 */
let shenwuPacket: { type: number; payload?: Record<string, unknown> } | null = null;
if (caseName === "shenwu") {
  registerAllDomainEvents();
  const date = { year: data.base.year, month: 1, day: 1 };
  const packets = runDailyEventChain({
    data, date, deps: { config: defaultGameConfig, rng: createSeededRandom(20261213) },
  });
  const packet = packets.find((p) => p.type === 33);
  if (packet) shenwuPacket = packet as unknown as { type: number; payload?: Record<string, unknown> };
}

for (const key of SAVE_KEYS) {
  window.localStorage.setItem(saveStorageKey(key), JSON.stringify(data[key]));
}
(window as unknown as { __p2cSave: unknown }).__p2cSave = data;
const boot = document.getElementById("boot");
if (boot) boot.remove();
createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// App 的订阅在挂载后的 useEffect 里才建立，模块顶层立即投包会丢；延后一点再投。
if (shenwuPacket) {
  const pkt = shenwuPacket as unknown as EventPacket;
  const date = { year: data.base.year, month: 1, day: 1 };
  window.setTimeout(() => {
    emitEvent({
      ...pkt,
      payload: pkt.payload
        ? {
            ...pkt.payload,
            onApply: (current: EventPacket, optionId: string) =>
              applyEventOption({ data, deps: { config: defaultGameConfig, rng: createSeededRandom(4242) }, date }, current, optionId),
          }
        : pkt.payload,
    });
  }, 800);
}
