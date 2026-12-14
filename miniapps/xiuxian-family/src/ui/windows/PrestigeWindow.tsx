import type { ReactElement } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import {
  canPromotePrestige, currentTitleRow, nextTitleRow, parseTitleAward, prestigeStars, promotePrestige,
} from "../../core/prestige.js";
import { RESOURCE_LABELS } from "../../core/resourceLabels.js";
import type { EconomyWindowCtx } from "./EstateWindow.js";
import { WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 资源显示名：全仓单点（core/resourceLabels.ts；原作 xxGoldStrgt 口径）。 */
const RES: Record<number, string> = RESOURCE_LABELS;

/** 升阶按钮禁用原因（纯函数）：已顶阶 → 已是最高阶；未达门槛 → 还差多少声势。导出供测试。 */
export function prestigePromoteReason(data: EconomyWindowCtx["data"], can: boolean, nextImpetus: number | null): string | undefined {
  if (can) return undefined;
  if (nextImpetus === null) return "家族评价已至最高阶";
  const lack = Math.max(0, nextImpetus - numOf(data.shijiaInfo.impetus));
  return "声势未达下一阶门槛（还差 " + lack + " 点声势）";
}

export function PrestigeWindowView(props: { ctx: EconomyWindowCtx; deps: { config: GameConfig; rng: unknown } }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const st = deps as never;
  const cur = currentTitleRow(data, st) as unknown as { title?: string; star?: number; grade?: number; lv?: number } | undefined;
  const next = nextTitleRow(data, st) as unknown as { title?: string; star?: number; impetus?: number; award?: unknown } | undefined;
  const stars = prestigeStars(data, st);
  const can = canPromotePrestige(data, st);
  const awardParts = next ? parseTitleAward(next.award) : [];
  const reason = prestigePromoteReason(data, can, next ? numOf(next.impetus) : null);

  const doPromote = () => {
    let feedback = "";
    let ok = false;
    ctx.mutate(() => {
      const res = promotePrestige(data, st);
      ok = res.upped;
      // 奖励文案取实际到账（gained）而不是 core 的原始 award 串（"2|50|3|50"）：
      // 接口返回的 awardText 是表内「类型|数量」分隔串，直接进 toast 会露出内部字段。
      const gainedText = (res.gained ?? [])
        .filter(([, n]) => n !== 0)
        .map(([type, n]) => (RES[type] ?? ("资源" + type)) + "×" + n)
        .join("、");
      feedback = res.upped
        ? "评价已提升" + (gainedText ? "：" + gainedText : "，奖励已发放。")
        : (res.reason ?? "升阶失败。");
      // 组6 第2步是动作步：确实升阶（upped）才通知宿主推进；未达门槛/已顶阶不动引导。
      if (ok) ctx.guideAction?.({ windowId: "economy.prestige", anchors: ["prestige-promote"] });
      ctx.refresh();
    });
    toast(feedback, ok ? "success" : "error");
    playSfx(ok ? "award" : "error");
  };

  return (
    <section aria-label="家族评价" data-testid="prestige-window">
      <h2>家族评价</h2>
      <p>当前：{cur?.title ?? "未定级"}（阶 {numOf(cur?.lv)} · 星 {stars} · 品阶 {numOf(cur?.grade)}）</p>
      <p>声势：{data.shijiaInfo.impetus}{next ? "；下一阶需 " + numOf(next.impetus) : "；已至最高阶"}</p>
      {next ? (
        <p>下一阶：{next.title ?? ""}（星 {numOf(next.star)}） · 升阶奖励 {awardParts.map(([t, c]) => (RES[t] ?? ("资源" + t)) + "×" + c).join("、") || "无"}</p>
      ) : null}
      <div className="wx-eco-toolbar">
        <WxButton variant="primary" disabled={!can} disabledReason={reason} guideId="prestige-promote" onClick={doPromote}>升阶领奖</WxButton>{" "}
        <WxButton onClick={() => ctx.close()} guideId="prestige-close">关闭</WxButton>
      </div>
      {reason ? <p style={{ color: "var(--wx-cinnabar)" }}>{reason}。</p> : null}
      <p>声势随婚礼、事件与对外胜负增减，达标即可升阶（不扣声势）；升阶奖励直接发放，无需观看广告，按三倍等价发放。</p>
    </section>
  );
}

export default PrestigeWindowView;
