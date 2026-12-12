/**
 * 大阵窗（facility.dazhen）：四型（玄天/…）各自的当前等级 / 下一级 / 加成差 / 黑曜宝玉费用。
 * 黑曜宝玉由「对外 · 祖地」每日探索产出（P2-B 已接入）：宝玉不足时按钮明确禁用并给出原因，不隐藏按钮。
 */
import type { CSSProperties, ReactElement } from "react";
import { dazhenView, formatNumber, upgradeDazhen } from "../../core/facility.js";
import type { FacilityDeps } from "../../core/facility.js";
import type { FacilityCtx } from "./DimaiWindow.js";

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 640 };
const warn: CSSProperties = { color: "#a33" };
const rowBox: CSSProperties = { borderTop: "1px solid #ddd", marginTop: 8, paddingTop: 8 };

export function DazhenWindow({ ctx, deps }: { ctx: FacilityCtx; deps: FacilityDeps }): ReactElement {
  const data = ctx.data;
  const v = dazhenView(data, deps);
  return (
    <section aria-label="大阵" style={box}>
      <h2>大阵</h2>
      <p>现有黑曜宝玉：{formatNumber(v.num)}（由「对外 · 祖地」每日探索产出）</p>
      {v.types.map((t) => (
        <div key={t.type} style={rowBox}>
          <p>
            {t.name}（{t.attrLabel}） · 等级 {t.lv} · 加成 +{formatNumber(t.add)}%
          </p>
          {t.next ? (
            <p>
              下一级 {t.next.lv} 级 · 加成 +{formatNumber(t.next.add)}%（{t.next.gain >= 0 ? "+" : ""}
              {formatNumber(t.next.gain)}）· 费用 {t.next.costLabel}
            </p>
          ) : (
            <p>已达最高等级（{t.lv} 级）。</p>
          )}
          <p>
            <button disabled={!t.canUpgrade} onClick={() => ctx.mutate(() => { upgradeDazhen(data, deps, t.type); })}>
              升级{t.name}
            </button>{" "}
            {t.blockReason ? <span style={warn}>（{t.blockReason}）</span> : null}
          </p>
        </div>
      ))}
      <p style={{ marginTop: 12 }}>
        <button onClick={() => ctx.close()}>关闭</button>
      </p>
    </section>
  );
}

export default DazhenWindow;
