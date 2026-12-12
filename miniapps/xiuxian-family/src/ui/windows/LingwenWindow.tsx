/**
 * 灵纹窗（facility.lingwen）：当前阶数 / 当前加成 / 三档概率与 +count / 下一行费用。
 * 升级扣下一行 need（逐行读表），按 lz_lingwensj 累减取档，成功后全族月修重算。
 */
import { useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { formatNumber, lingwenView, upgradeLingwen } from "../../core/facility.js";
import type { FacilityDeps } from "../../core/facility.js";
import type { FacilityCtx } from "./DimaiWindow.js";

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 640 };
const warn: CSSProperties = { color: "#a33" };

export function LingwenWindow({ ctx, deps }: { ctx: FacilityCtx; deps: FacilityDeps }): ReactElement {
  const data = ctx.data;
  const v = lingwenView(data, deps);
  const [last, setLast] = useState<{ roll: number; count: number } | null>(null);
  return (
    <section aria-label="灵纹" style={box}>
      <h2>灵纹</h2>
      <p>当前：第 {v.lwid} 阶 · 全族修炼加成 +{formatNumber(v.add)}%</p>
      <p>
        取档概率：{v.tiers.map((t) => t.rate + "% → +" + t.count).join(" · ")}
      </p>
      {v.next ? (
        <p>
          下一级：{v.next.label} · 加成 +{formatNumber(v.next.add)}%（{v.next.gain >= 0 ? "+" : ""}
          {formatNumber(v.next.gain)}）· 费用 {v.next.costLabel}
        </p>
      ) : (
        <p>已达最高阶（表内 {v.lwid} 阶）。</p>
      )}
      <p>现有神源：{formatNumber(data.base.shenyuan)}</p>
      <p>
        <button
          disabled={!v.canUpgrade}
          onClick={() =>
            ctx.mutate(() => {
              const out = upgradeLingwen(data, deps);
              setLast(out.ok ? { roll: out.roll, count: out.count } : null);
            })
          }
        >
          升级灵纹
        </button>{" "}
        {v.blockReason ? <span style={warn}>（{v.blockReason}）</span> : <span>升级后立即重算全族月修。</span>}{" "}
        {last ? <span>最近一次：掷出 {last.roll} → 提升 {last.count} 阶</span> : null}{" "}
        <button onClick={() => ctx.close()}>关闭</button>
      </p>
    </section>
  );
}

export default LingwenWindow;
