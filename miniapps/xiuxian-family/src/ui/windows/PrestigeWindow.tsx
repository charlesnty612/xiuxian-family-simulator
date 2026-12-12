import type { ReactElement } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import {
  canPromotePrestige, currentTitleRow, nextTitleRow, parseTitleAward, prestigeStars, promotePrestige,
} from "../../core/prestige.js";
import { RESOURCE_LABELS } from "../../core/resourceLabels.js";
import type { EconomyWindowCtx } from "./EstateWindow.js";

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 资源显示名：全仓单点（core/resourceLabels.ts；原作 xxGoldStrgt 口径）。 */
const RES: Record<number, string> = RESOURCE_LABELS;

export function PrestigeWindowView(props: { ctx: EconomyWindowCtx; deps: { config: GameConfig; rng: unknown } }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const st = deps as never;
  const cur = currentTitleRow(data, st) as unknown as { title?: string; star?: number; grade?: number; lv?: number } | undefined;
  const next = nextTitleRow(data, st) as unknown as { title?: string; star?: number; impetus?: number; award?: unknown } | undefined;
  const stars = prestigeStars(data, st);
  const can = canPromotePrestige(data, st);
  const awardParts = next ? parseTitleAward(next.award) : [];
  return (
    <section aria-label="家族评价">
      <h2>家族评价</h2>
      <p>当前：{cur?.title ?? "未定级"}（阶 {numOf(cur?.lv)} · 星 {stars} · 品阶 {numOf(cur?.grade)}）</p>
      <p>声势：{data.shijiaInfo.impetus}{next ? "；下一阶需 " + numOf(next.impetus) : "；已至最高阶"}</p>
      {next ? (
        <p>下一阶：{next.title ?? ""}（星 {numOf(next.star)}） · 升阶奖励 {awardParts.map(([t, c]) => (RES[t] ?? ("资源" + t)) + "×" + c).join("、") || "无"}</p>
      ) : null}
      <button disabled={!can} onClick={() => ctx.mutate(() => { promotePrestige(data, st); ctx.refresh(); })}>升阶领奖</button>{" "}
      <button onClick={() => ctx.close()}>关闭</button>
      <p>声势随婚礼、事件与对外胜负增减，达标即可升阶（不扣声势）；奖励在单机版直接发放，不含广告三倍。</p>
    </section>
  );
}

export default PrestigeWindowView;
