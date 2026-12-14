/**
 * 大阵窗（facility.dazhen）：四型（玄天/…）各自的当前等级 / 下一级 / 加成差 / 黑曜宝玉费用。
 * 黑曜宝玉由「对外 · 祖地」每日探索产出（P2-B 已接入）：宝玉不足时按钮明确禁用并给出原因，不隐藏按钮。
 *
 * P3-C 表现层：大阵图标取 lz_open 100013、费用用 res_5；四个按钮保持「升级{名称}」原文案
 * （既有测试按「升级」出现次数断言 4 次，不得新增同词）。
 */
import type { ReactElement } from "react";
import { iconForOpen, iconForResource } from "../assets/index.js";
import { Icon, Tag, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import { dazhenView, formatNumber, upgradeDazhen } from "../../core/facility.js";
import type { FacilityDeps } from "../../core/facility.js";
import type { FacilityCtx } from "./DimaiWindow.js";

export function DazhenWindow({ ctx, deps }: { ctx: FacilityCtx; deps: FacilityDeps }): ReactElement {
  const data = ctx.data;
  const v = dazhenView(data, deps);
  return (
    <section aria-label="大阵" className="wx-mem-facility" data-testid="dazhen-window">
      <header className="wx-mem-head">
        <Icon art={iconForOpen(100013)} size={36} alt="大阵" />
        <div className="wx-mem-head-main">
          <h2>大阵</h2>
          <div className="wx-mem-tags">
            <Tag tone="jade">四象阵位</Tag>
            <Tag tone="gold">黑曜宝玉 {formatNumber(v.num)}</Tag>
          </div>
        </div>
      </header>

      <p className="wx-mem-facility-line">
        <Icon art={iconForResource(5)} size={18} />
        现有黑曜宝玉：{formatNumber(v.num)}（由「对外 · 祖地」每日探索产出）
      </p>
      {v.types.map((t) => (
        <div key={t.type} className="wx-mem-facility-row">
          <p className="wx-mem-facility-line">
            <Icon art={iconForResource(5)} size={18} />
            {t.name}（{t.attrLabel}） · 等级 {t.lv} · 加成 +{formatNumber(t.add)}%
          </p>
          {t.next ? (
            <p className="wx-mem-facility-line">
              <Icon art={iconForResource(5)} size={18} />
              下一级 {t.next.lv} 级 · 加成 +{formatNumber(t.next.add)}%（{t.next.gain >= 0 ? "+" : ""}
              {formatNumber(t.next.gain)}）· 费用 {t.next.costLabel}
            </p>
          ) : (
            <p>已达最高等级（{t.lv} 级）。</p>
          )}
          <div className="wx-mem-actions">
            <WxButton
              variant="primary"
              disabled={!t.canUpgrade}
              disabledReason={t.blockReason || undefined}
              onClick={() => {
                let res: ReturnType<typeof upgradeDazhen> = { ok: true, lv: 0, add: 0 };
                ctx.mutate(() => { res = upgradeDazhen(data, deps, t.type); });
                toast(res.ok ? t.name + "已进阶。" : "进阶未生效（" + (res.reason === "cannot-afford" ? "黑曜宝玉不足" : "已达最高等级") + "）。", res.ok ? "success" : "error");
                playSfx(res.ok ? "levelup" : "error");
                ctx.refresh();
              }}
            >
              升级{t.name}
            </WxButton>
            {t.blockReason ? <span className="wx-mem-warn">（{t.blockReason}）</span> : null}
          </div>
        </div>
      ))}
      <div className="wx-mem-actions">
        <WxButton onClick={() => { playSfx("cancel"); ctx.close(); }}>关闭</WxButton>
      </div>
    </section>
  );
}

export default DazhenWindow;
