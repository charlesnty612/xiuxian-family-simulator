import type { ReactElement } from "react";
import type { EconomyWindowCtx } from "./EstateWindow.js";

const ROWS: Array<{ name: string; obtain: string; use: string }> = [
  { name: "灵石（金币）", obtain: "七产业月产（宗门月收入）与出售库房/宝物；日常事件奖励。", use: "成员月耗修炼费、扩建付费岗等；不足时停修不踢人。" },
  { name: "仙晶（钻石）", obtain: "评价升阶奖励等单机直发来源；本游戏不提供充值入口。", use: "产业扩建付费岗、地脉与功法等养成消耗。" },
  { name: "推演点", obtain: "图腾奇物祭供奉奇物产出；评价升阶奖励。", use: "气运推演等养成系统（P2 衔接）。" },
  { name: "神源", obtain: "图腾牲祭（P2 猎兽上线后）与事件奖励等。", use: "丹师/炼器晋升等养成消耗（P2 衔接）。" },
  { name: "大阵宝玉（黑曜宝玉）", obtain: "祖地每日产出区间 [3n, 5n]。", use: "大阵四型升级（每级消耗递增）。" },
];

export function ResourceWindowView(props: { ctx: EconomyWindowCtx }): ReactElement {
  const { ctx } = props;
  const b = ctx.data.base;
  return (
    <section aria-label="资源说明">
      <h2>资源说明</h2>
      <p>当前：灵石 {b.gold} · 仙晶 {b.diamond} · 推演点 {b.tuiyan} · 神源 {b.shenyuan} · 大阵宝玉 {ctx.data.dazhenInfo.num ?? 0}</p>
      <table>
        <thead><tr><th>资源</th><th>来源</th><th>用途</th></tr></thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.name}><td>{r.name}</td><td>{r.obtain}</td><td>{r.use}</td></tr>
          ))}
        </tbody>
      </table>
      <p>单机版无充值入口：仙晶仅由系统内来源直发。</p>
      <p><button onClick={() => ctx.close()}>关闭</button></p>
    </section>
  );
}

export default ResourceWindowView;
