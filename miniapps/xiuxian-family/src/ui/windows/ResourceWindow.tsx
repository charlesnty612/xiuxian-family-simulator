import type { ReactElement } from "react";
import { RESOURCE_LABELS } from "../../core/resourceLabels.js";
import type { EconomyWindowCtx } from "./EstateWindow.js";

/**
 * 资源名一律取 core/resourceLabels.ts（原作 xxGoldStrgt 口径），不再写「灵石（金币）」
 * 这类双名——同一窗口里出现两个叫法正是要消除的问题。来源/用途说明仍是本窗自撰文案。
 */
const ROWS: Array<{ type: number; obtain: string; use: string }> = [
  { type: 1, obtain: "七产业月产（宗门月收入）与出售库房/宝物；日常事件奖励。", use: "成员月耗修炼费、扩建付费岗等；不足时停修不踢人。" },
  { type: 2, obtain: "评价升阶奖励等单机直发来源；本游戏不提供充值入口。", use: "产业扩建付费岗、地脉与功法等养成消耗。" },
  { type: 3, obtain: "图腾奇物祭供奉奇物产出；评价升阶奖励。", use: "气运推演等养成系统（P2 衔接）。" },
  { type: 4, obtain: "图腾牲祭（P2 猎兽上线后）与事件奖励等。", use: "丹师/炼器晋升等养成消耗（P2 衔接）。" },
  { type: 5, obtain: "祖地每日产出区间 [3n, 5n]。", use: "大阵四型升级（每级消耗递增）。" },
];

export function ResourceWindowView(props: { ctx: EconomyWindowCtx }): ReactElement {
  const { ctx } = props;
  const b = ctx.data.base;
  return (
    <section aria-label="资源说明">
      <h2>资源说明</h2>
      <p>当前：{RESOURCE_LABELS[1]} {b.gold} · {RESOURCE_LABELS[2]} {b.diamond} · {RESOURCE_LABELS[3]} {b.tuiyan} · {RESOURCE_LABELS[4]} {b.shenyuan} · {RESOURCE_LABELS[5]} {ctx.data.dazhenInfo.num ?? 0}</p>
      <table>
        <thead><tr><th>资源</th><th>来源</th><th>用途</th></tr></thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.type}><td>{RESOURCE_LABELS[r.type] ?? "资源" + r.type}</td><td>{r.obtain}</td><td>{r.use}</td></tr>
          ))}
        </tbody>
      </table>
      <p>单机版无充值入口：仙晶仅由系统内来源直发。</p>
      <p><button onClick={() => ctx.close()}>关闭</button></p>
    </section>
  );
}

export default ResourceWindowView;
