/**
 * 灵纹窗（facility.lingwen）：当前阶数 / 当前加成 / 三档概率与 +count / 下一行费用。
 * 升级扣下一行 need（逐行读表），按 lz_lingwensj 累减取档，成功后全族月修重算。
 *
 * 改造口径（UI-UX 改造规范 §1）：当前阶与加成前置到 StatGrid；概率/下一级/余额分组进 Card；
 * 不可升原因写进 disabledReason；主操作「升级灵纹」唯一；标题与关闭钮由外壳承载。
 * 业务仍只调 core/facility.ts。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { iconForOpen, iconForResource } from "../assets/index.js";
import {
  Card, Icon, Notice, StatGrid, StickyFooter, Tag, WxButton, formatNumber,
} from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import { lingwenView, upgradeLingwen } from "../../core/facility.js";
import type { FacilityDeps } from "../../core/facility.js";
import type { FacilityCtx } from "./DimaiWindow.js";

export function LingwenWindow({ ctx, deps }: { ctx: FacilityCtx; deps: FacilityDeps }): ReactElement {
  const data = ctx.data;
  const v = lingwenView(data, deps);
  const [last, setLast] = useState<{ roll: number; count: number } | null>(null);
  const costType = v.next?.cost ? v.next.cost[0] : 4;

  return (
    <section aria-label="灵纹" className="wx-stack" data-testid="lingwen-window">
      <StatGrid
        columns={2}
        items={[
          { label: "灵纹阶数", value: "第 " + v.lwid + " 阶", icon: iconForOpen(100009), tone: "gold" },
          { label: "全族修炼加成", value: "+" + formatNumber(v.add) + "%" },
        ]}
      />

      <Card>
        <div className="wx-cul-card-rows">
          <div className="wx-cul-line">
            <Icon art={iconForResource(4)} size={18} />
            <span>当前：第 {v.lwid} 阶 · 全族修炼加成 +{formatNumber(v.add)}%</span>
          </div>
          <div className="wx-cul-line">
            <Icon art={iconForResource(costType)} size={18} />
            <span>取档概率：{v.tiers.map((t) => t.rate + "% → +" + t.count).join(" · ")}</span>
          </div>
          {v.next ? (
            <div className="wx-cul-line">
              <Icon art={iconForResource(costType)} size={18} />
              <span>
                下一级：{v.next.label} · 加成 +{formatNumber(v.next.add)}%（{v.next.gain >= 0 ? "+" : ""}
                {formatNumber(v.next.gain)}）· 费用 {v.next.costLabel}
              </span>
            </div>
          ) : (
            <Notice tone="success">已达最高阶（第 {v.lwid} 阶）。</Notice>
          )}
          <div className="wx-cul-line">
            <Icon art={iconForResource(4)} size={18} />
            <span>现有神源：{formatNumber(data.base.shenyuan)}</span>
          </div>
          {last ? (
            <Notice tone="info">最近一次：掷出 {last.roll} → 提升 {last.count} 阶。</Notice>
          ) : null}
        </div>
      </Card>

      {v.next ? (
        <StickyFooter hint={<Tag tone="muted">升级后立即重算全族月修</Tag>}>
          <WxButton
            variant="primary"
            disabled={!v.canUpgrade}
            disabledReason={v.blockReason || undefined}
            onClick={() => {
              let out: ReturnType<typeof upgradeLingwen> | null = null;
              ctx.mutate(() => {
                out = upgradeLingwen(data, deps);
              });
              const res = out as ReturnType<typeof upgradeLingwen> | null;
              if (res && res.ok) {
                setLast({ roll: res.roll, count: res.count });
                toast("灵纹提升 " + res.count + " 阶。", "success");
                playSfx("levelup");
              } else {
                toast("升阶未生效（" + (res?.reason === "cannot-afford" ? "神源不足" : "已达最高阶") + "）。", "error");
                playSfx("error");
              }
              ctx.refresh();
            }}
          >
            升级灵纹
          </WxButton>
        </StickyFooter>
      ) : null}
    </section>
  );
}

export default LingwenWindow;
