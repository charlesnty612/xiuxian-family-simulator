/**
 * 地脉窗（facility.dimai）：当前 / 下一级 / 费用 / 加成差；付灵石升阶后立刻重算全族月修。
 *
 * 改造口径（UI-UX 改造规范 §1）：当前阶与全族加成前置到 StatGrid；当前/下一级/余额分组进 Card；
 * 不可升原因写进按钮 disabledReason；主操作「升级地脉」唯一；标题与关闭钮由外壳承载。
 * 业务仍只调 core/facility.ts。
 */
import type { ReactElement } from "react";
import { iconForOpen, iconForResource } from "../assets/index.js";
import {
  Card, Icon, Notice, StatGrid, StickyFooter, Tag, WxButton, formatNumber,
} from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import { dimaiView, upgradeDimai } from "../../core/facility.js";
import type { FacilityDeps } from "../../core/facility.js";
import type { SaveData } from "../../core/types.js";

// 窗口上下文：契约 §3 形状照抄（各线不从 shell 导入类型）。
export interface FacilityCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

export function DimaiWindow({ ctx, deps }: { ctx: FacilityCtx; deps: FacilityDeps }): ReactElement {
  const data = ctx.data;
  const v = dimaiView(data, deps);
  const costType = v.next?.cost ? v.next.cost[0] : 1;

  return (
    <section aria-label="地脉" className="wx-stack" data-testid="dimai-window">
      <StatGrid
        columns={2}
        items={[
          { label: "当前地脉", value: v.label, icon: iconForOpen(100007), tone: "gold" },
          { label: "全族修炼加成", value: "+" + formatNumber(v.add) + "%" },
        ]}
      />

      <Card>
        <div className="wx-cul-card-rows">
          <div className="wx-cul-line">
            <Icon art={iconForResource(1)} size={18} />
            <span>当前：{v.label} · 全族修炼加成 +{formatNumber(v.add)}%</span>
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
            <Notice tone="success">已升至最高阶（共 {v.id} 级）。</Notice>
          )}
          <div className="wx-cul-line">
            <Icon art={iconForResource(1)} size={18} />
            <span>现有灵石：{formatNumber(data.base.gold)}</span>
          </div>
        </div>
      </Card>

      {v.next ? (
        <StickyFooter hint={<Tag tone="muted">升级后立即重算全族月修</Tag>}>
          <WxButton
            variant="primary"
            disabled={!v.canUpgrade}
            disabledReason={v.blockReason || undefined}
            onClick={() => {
              let res: ReturnType<typeof upgradeDimai> = { ok: true, id: 0, refreshed: 0 };
              ctx.mutate(() => { res = upgradeDimai(data, deps); });
              toast(res.ok ? "地脉已升阶，全族月修已重算。" : "升阶未生效（" + (res.reason === "cannot-afford" ? "资源不足" : "已达最高阶") + "）。", res.ok ? "success" : "error");
              playSfx(res.ok ? "levelup" : "error");
              ctx.refresh();
            }}
          >
            升级地脉
          </WxButton>
        </StickyFooter>
      ) : null}
    </section>
  );
}

export default DimaiWindow;
