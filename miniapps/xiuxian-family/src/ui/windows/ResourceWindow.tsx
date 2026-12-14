import type { ReactElement } from "react";
import { RESOURCE_LABELS } from "../../core/resourceLabels.js";
import type { EconomyWindowCtx } from "./EstateWindow.js";
import { iconForResource } from "../assets/index.js";
import { Card, DescList, EmptyState, Notice, StatGrid, formatNumber } from "../components/index.js";

/**
 * 资源名一律取 core/resourceLabels.ts（原作 xxGoldStrgt 口径），不再写「灵石（金币）」
 * 这类双名——同一窗口里出现两个叫法正是要消除的问题。来源/用途说明仍是本窗自撰文案。
 * 表现层（P3-D）：五资源图标 iconForResource(1..5)。
 */
const ROWS: Array<{ type: number; obtain: string; use: string }> = [
  { type: 1, obtain: "七产业月产（家族月收入）与出售库房/宝物；日常事件奖励。", use: "成员月耗修炼费、扩建付费岗等；不足时停修不踢人。" },
  { type: 2, obtain: "评价升阶奖励等直接发放来源；本游戏不提供充值入口。", use: "产业扩建付费岗、地脉与功法等养成消耗。" },
  { type: 3, obtain: "图腾奇物祭供奉奇物产出；评价升阶奖励。", use: "气运推演等养成系统。" },
  { type: 4, obtain: "图腾牲祭（猎兽开启后）与事件奖励等。", use: "丹师/炼器晋升等养成消耗。" },
  { type: 5, obtain: "祖地每日产出区间 [3n, 5n]。", use: "大阵四型升级（每级消耗递增）。" },
];

/** 五资源当前值（纯函数）：与顶部摘要同源，便于测试。 */
export function resourceAmounts(data: EconomyWindowCtx["data"]): Array<{ type: number; label: string; amount: number }> {
  const b = data.base;
  const values: Record<number, number> = {
    1: b.gold,
    2: b.diamond,
    3: b.tuiyan,
    4: b.shenyuan,
    5: data.dazhenInfo.num ?? 0,
  };
  return ROWS.map((r) => ({ type: r.type, label: RESOURCE_LABELS[r.type] ?? ("资源" + r.type), amount: values[r.type] ?? 0 }));
}

export function ResourceWindowView(props: { ctx: EconomyWindowCtx }): ReactElement {
  const { ctx } = props;
  const amounts = resourceAmounts(ctx.data);
  const allZero = amounts.every((a) => a.amount <= 0);
  return (
    <section aria-label="资源说明" data-testid="resource-window" className="wx-stack">
      <StatGrid
        columns={3}
        items={amounts.map((a) => ({
          label: a.label,
          value: formatNumber(a.amount),
          icon: iconForResource(a.type),
        }))}
      />

      {allZero ? <EmptyState title="五类资源当前均为 0" description="推进时间或完成事件后将有产出。" /> : null}

      {ROWS.map((r) => {
        const label = RESOURCE_LABELS[r.type] ?? ("资源" + r.type);
        const amount = amounts.find((a) => a.type === r.type)?.amount ?? 0;
        return (
          <Card key={r.type} title={label} icon={iconForResource(r.type)}>
            <DescList
              dense
              items={[
                { label: "来源", value: r.obtain },
                { label: "用途", value: r.use },
                { label: "当前持有", value: formatNumber(amount) },
              ]}
            />
          </Card>
        );
      })}

      <Notice tone="info">本游戏无充值入口：仙晶仅由系统内来源直发。</Notice>
    </section>
  );
}

export default ResourceWindowView;
