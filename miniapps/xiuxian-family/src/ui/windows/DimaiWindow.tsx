/**
 * 地脉窗（facility.dimai）：当前 / 下一级 / 费用 / 加成差；付灵石升阶后立刻重算全族月修。
 *
 * P3-C 表现层：地脉图标取 lz_open 100007（SJHomeh.clickAllEvent 的地脉入口），费用与余额用
 * 对应资源图标，升级按钮统一 WxButton 并把不可升原因写进 disabledReason。
 * 业务仍只调 core/facility.ts。
 */
import type { ReactElement } from "react";
import { iconForOpen, iconForResource } from "../assets/index.js";
import { Icon, Tag, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import { dimaiView, formatNumber, upgradeDimai } from "../../core/facility.js";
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
    <section aria-label="地脉" className="wx-mem-facility" data-testid="dimai-window">
      <header className="wx-mem-head">
        <Icon art={iconForOpen(100007)} size={36} alt="地脉" />
        <div className="wx-mem-head-main">
          <h2>地脉</h2>
          <div className="wx-mem-tags">
            <Tag tone="jade">{v.label}</Tag>
            <Tag tone="gold">全族修炼加成 +{formatNumber(v.add)}%</Tag>
          </div>
        </div>
      </header>

      <p className="wx-mem-facility-line">
        <Icon art={iconForResource(1)} size={18} />
        当前：{v.label} · 全族修炼加成 +{formatNumber(v.add)}%
      </p>
      {v.next ? (
        <p className="wx-mem-facility-line">
          <Icon art={iconForResource(costType)} size={18} />
          下一级：{v.next.label} · 加成 +{formatNumber(v.next.add)}%（{v.next.gain >= 0 ? "+" : ""}
          {formatNumber(v.next.gain)}）· 费用 {v.next.costLabel}
        </p>
      ) : (
        <p>已升至最高阶（共 {v.id} 级）。</p>
      )}
      <p className="wx-mem-facility-line">
        <Icon art={iconForResource(1)} size={18} />
        现有灵石：{formatNumber(data.base.gold)}
      </p>
      <div className="wx-mem-actions">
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
        {v.blockReason ? <span className="wx-mem-warn">（{v.blockReason}）</span> : <span className="wx-mem-note">升级后立即重算全族月修。</span>}
        <WxButton onClick={() => { playSfx("cancel"); ctx.close(); }}>关闭</WxButton>
      </div>
    </section>
  );
}

export default DimaiWindow;
