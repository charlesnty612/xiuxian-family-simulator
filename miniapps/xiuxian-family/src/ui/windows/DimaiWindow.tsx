/** 地脉窗（facility.dimai）：当前 / 下一级 / 费用 / 加成差；付灵石升阶后立刻重算全族月修。 */
import type { CSSProperties, ReactElement } from "react";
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

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 640 };
const warn: CSSProperties = { color: "#a33" };

export function DimaiWindow({ ctx, deps }: { ctx: FacilityCtx; deps: FacilityDeps }): ReactElement {
  const data = ctx.data;
  const v = dimaiView(data, deps);
  return (
    <section aria-label="地脉" style={box}>
      <h2>地脉</h2>
      <p>当前：{v.label} · 全族修炼加成 +{formatNumber(v.add)}%</p>
      {v.next ? (
        <p>
          下一级：{v.next.label} · 加成 +{formatNumber(v.next.add)}%（{v.next.gain >= 0 ? "+" : ""}
          {formatNumber(v.next.gain)}）· 费用 {v.next.costLabel}
        </p>
      ) : (
        <p>已升至最高阶（共 {v.id} 级）。</p>
      )}
      <p>现有灵石：{formatNumber(data.base.gold)}</p>
      <p>
        <button disabled={!v.canUpgrade} onClick={() => ctx.mutate(() => { upgradeDimai(data, deps); })}>
          升级地脉
        </button>{" "}
        {v.blockReason ? <span style={warn}>（{v.blockReason}）</span> : <span>升级后立即重算全族月修。</span>}{" "}
        <button onClick={() => ctx.close()}>关闭</button>
      </p>
    </section>
  );
}

export default DimaiWindow;
