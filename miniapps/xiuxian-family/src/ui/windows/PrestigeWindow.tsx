import type { ReactElement } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import {
  canPromotePrestige, currentTitleRow, nextTitleRow, parseTitleAward, prestigeStars, promotePrestige,
} from "../../core/prestige.js";
import { autoPrestigeEnabled } from "../../core/balance.js";
import { RESOURCE_LABELS } from "../../core/resourceLabels.js";
import type { EconomyWindowCtx } from "./EstateWindow.js";
import { Card, DescList, Progress, StatGrid, StickyFooter, WxButton, formatNumber } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast, celebrate } from "../feedback/index.js";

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
  const curImp = numOf(data.shijiaInfo.impetus);
  const need = next ? numOf(next.impetus) : 0;
  const shown = Math.max(0, Math.min(curImp, need));
  const nextTitle = typeof next?.title === "string" ? next.title.trim() : "";
  const curTitle = typeof cur?.title === "string" ? cur.title.trim() : "";

  const doPromote = () => {
    let feedback = "";
    let ok = false;
    let promotedTitle = "";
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
      if (res.upped) {
        // 升阶后重新读一次当前称号，供高光播报用（只读，不改存档）。
        const after = currentTitleRow(data, st) as unknown as { title?: string } | undefined;
        promotedTitle = typeof after?.title === "string" ? after.title : "";
      }
      // 组6 第2步是动作步：确实升阶（upped）才通知宿主推进；未达门槛/已顶阶不动引导。
      if (ok) ctx.guideAction?.({ windowId: "economy.prestige", anchors: ["prestige-promote"] });
      ctx.refresh();
    });
    toast(feedback, ok ? "success" : "error");
    playSfx(ok ? "award" : "error");
    // V2 §3.4：家族升阶/升星是全族高光，走金光印章播报（1.2 秒，不阻塞点击）。
    if (ok) celebrate(promotedTitle ? "家族升阶 · " + promotedTitle : "家族升阶", "声势煊赫，奖励已发放");
  };

  const awardText = awardParts.map(([t, c]) => (RES[t] ?? ("资源" + t)) + "×" + c).join("、") || "无";

  return (
    <section aria-label="家族评价" data-testid="prestige-window" className="wx-stack">
      <StatGrid
        columns={3}
        items={[
          { label: "当前评价", value: <span className="wx-prestige-title">{cur?.title ?? "未定级"}</span>, hint: "阶" + numOf(cur?.lv) + " · 星" + stars + " · 品阶" + numOf(cur?.grade) },
          { label: "声势", value: formatNumber(data.shijiaInfo.impetus) },
          { label: "下一阶门槛", value: next ? formatNumber(numOf(next.impetus)) + " 声势" : "已至最高阶" },
        ]}
      />

      {next && need > 0 ? (
        <Progress
          testId="prestige-progress"
          value={curImp}
          max={need}
          label="声势进度"
          valueText={formatNumber(shown) + " / " + formatNumber(need)}
          tone="gold"
          showPercent={false}
        />
      ) : null}

      {next ? (
        <Card title="下一阶" tone="sunken">
          <DescList
            items={[
              {
                label: "称号",
                value:
                  (nextTitle ? nextTitle + " · " : "") + "星 " + numOf(next.star)
                  + (nextTitle && nextTitle === curTitle ? "（同称号升星）" : ""),
              },
              { label: "升阶奖励", value: awardText },
            ]}
          />
        </Card>
      ) : null}

      {autoPrestigeEnabled() ? (
        <p className="wx-muted" data-testid="prestige-auto-hint">声势达标后会在次日自动升阶并发放奖励，主屏动态会给出提示；也可现在点「升阶领奖」立即升阶。</p>
      ) : null}

      <StickyFooter>
        <WxButton variant="primary" disabled={!can} disabledReason={reason} guideId="prestige-promote" onClick={doPromote}>升阶领奖</WxButton>
      </StickyFooter>
    </section>
  );
}

export default PrestigeWindowView;
