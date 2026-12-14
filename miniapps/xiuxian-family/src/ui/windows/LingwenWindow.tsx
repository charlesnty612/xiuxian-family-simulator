/**
 * 灵纹窗（facility.lingwen）：当前阶数 / 当前加成 / 三档概率与 +count / 下一行费用。
 * 升级扣下一行 need（逐行读表），按 lz_lingwensj 累减取档，成功后全族月修重算。
 *
 * P3-C 表现层：灵纹图标取 lz_open 100009，神源/费用用 res_4 与对应资源图标，
 * 不可升原因写进 disabledReason；取档概率行保持原来的单串格式（未被拆断）。
 * 业务仍只调 core/facility.ts。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { iconForOpen, iconForResource } from "../assets/index.js";
import { Icon, Tag, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import { formatNumber, lingwenView, upgradeLingwen } from "../../core/facility.js";
import type { FacilityDeps } from "../../core/facility.js";
import type { FacilityCtx } from "./DimaiWindow.js";

export function LingwenWindow({ ctx, deps }: { ctx: FacilityCtx; deps: FacilityDeps }): ReactElement {
  const data = ctx.data;
  const v = lingwenView(data, deps);
  const [last, setLast] = useState<{ roll: number; count: number } | null>(null);
  const costType = v.next?.cost ? v.next.cost[0] : 4;
  return (
    <section aria-label="灵纹" className="wx-mem-facility" data-testid="lingwen-window">
      <header className="wx-mem-head">
        <Icon art={iconForOpen(100009)} size={36} alt="灵纹" />
        <div className="wx-mem-head-main">
          <h2>灵纹</h2>
          <div className="wx-mem-tags">
            <Tag tone="jade">第 {v.lwid} 阶</Tag>
            <Tag tone="gold">全族修炼加成 +{formatNumber(v.add)}%</Tag>
          </div>
        </div>
      </header>

      <p className="wx-mem-facility-line">
        <Icon art={iconForResource(4)} size={18} />
        当前：第 {v.lwid} 阶 · 全族修炼加成 +{formatNumber(v.add)}%
      </p>
      <p className="wx-mem-facility-line">
        <Icon art={iconForResource(costType)} size={18} />
        取档概率：{v.tiers.map((t) => t.rate + "% → +" + t.count).join(" · ")}
      </p>
      {v.next ? (
        <p className="wx-mem-facility-line">
          <Icon art={iconForResource(costType)} size={18} />
          下一级：{v.next.label} · 加成 +{formatNumber(v.next.add)}%（{v.next.gain >= 0 ? "+" : ""}
          {formatNumber(v.next.gain)}）· 费用 {v.next.costLabel}
        </p>
      ) : (
        <p>已达最高阶（第 {v.lwid} 阶）。</p>
      )}
      <p className="wx-mem-facility-line">
        <Icon art={iconForResource(4)} size={18} />
        现有神源：{formatNumber(data.base.shenyuan)}
      </p>
      <div className="wx-mem-actions">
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
        {v.blockReason ? <span className="wx-mem-warn">（{v.blockReason}）</span> : <span className="wx-mem-note">升级后立即重算全族月修。</span>}
        {last ? <span className="wx-mem-note">最近一次：掷出 {last.roll} → 提升 {last.count} 阶</span> : null}
        <WxButton onClick={() => { playSfx("cancel"); ctx.close(); }}>关闭</WxButton>
      </div>
    </section>
  );
}

export default LingwenWindow;
