/**
 * 大阵窗（facility.dazhen）：四型（玄天/…）各自的当前等级 / 下一级 / 加成差 / 黑曜宝玉费用。
 * 黑曜宝玉由「对外 · 祖地」每日探索产出（P2-B 已接入）：宝玉不足时按钮明确禁用并给出原因，不隐藏按钮。
 *
 * 改造口径（UI-UX 改造规范 §1）：宝玉存量前置到 StatGrid；四型各占一张 Card 分组；
 * 禁用原因写进 disabledReason；标题与关闭钮由外壳承载。
 * 四个「升级{名称}」按钮保持原文案（既有测试按「升级」出现次数断言 4 次，不得新增同词）。
 */
import type { ReactElement } from "react";
import { iconForOpen, iconForResource } from "../assets/index.js";
import {
  Card, Icon, Notice, StatGrid, Tag, WxButton, formatNumber,
} from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import { dazhenView, upgradeDazhen } from "../../core/facility.js";
import type { FacilityDeps } from "../../core/facility.js";
import type { FacilityCtx } from "./DimaiWindow.js";

export function DazhenWindow({ ctx, deps }: { ctx: FacilityCtx; deps: FacilityDeps }): ReactElement {
  const data = ctx.data;
  const v = dazhenView(data, deps);

  return (
    <section aria-label="大阵" className="wx-stack" data-testid="dazhen-window">
      <StatGrid
        columns={2}
        items={[
          { label: "黑曜宝玉", value: formatNumber(v.num), icon: iconForOpen(100013), tone: "gold" },
          { label: "阵位", value: "四象", tone: "default" },
        ]}
      />

      <Notice tone="info">黑曜宝玉由「对外 · 祖地」每日探索产出。</Notice>

      <div className="wx-cul-facility-list">
        {v.types.map((t) => (
          <Card
            key={t.type}
            title={t.name}
            extra={<Tag tone="jade">{t.attrLabel}</Tag>}
          >
            <div className="wx-cul-card-rows">
              <div className="wx-cul-line">
                <Icon art={iconForResource(5)} size={18} />
                <span>等级 {t.lv} · 加成 +{formatNumber(t.add)}%</span>
              </div>
              {t.next ? (
                <div className="wx-cul-line">
                  <Icon art={iconForResource(5)} size={18} />
                  <span>
                    下一级 {t.next.lv} 级 · 加成 +{formatNumber(t.next.add)}%（{t.next.gain >= 0 ? "+" : ""}
                    {formatNumber(t.next.gain)}）· 费用 {t.next.costLabel}
                  </span>
                </div>
              ) : (
                <Notice tone="success">已达最高等级（{t.lv} 级）。</Notice>
              )}
              <div className="wx-cul-card-actions">
                <WxButton
                  variant="secondary"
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
              </div>
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}

export default DazhenWindow;
