import { useMemo, useState } from "react";
import type { ReactElement } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import {
  autoSelectQiwu, listQiwuProps, settleQiwuSacrifice, totemCooldownLeft, totemLevelRow, totemName, totemSelectLimit,
} from "../../core/totem.js";
import type { EconomyWindowCtx } from "./EstateWindow.js";

/**
 * 图腾奇物祭窗：打开时按 autoSelectQiwu 口径预勾（冷却中或非首次打开不预勾），
 * 玩家可改勾选（手动上限 titId+3），「结算供奉」把选中多件一次传入 settleQiwuSacrifice。
 * 冷却中禁用勾选与结算。本窗只有奇物祭，无牲祭入口。
 */
export function TotemWindowView(props: { ctx: EconomyWindowCtx; deps: { config: GameConfig; rng: unknown } }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const st = deps as never;
  const cooldown = totemCooldownLeft(data);
  const limit = totemSelectLimit(data);
  const items = listQiwuProps(data, st);
  const cur = totemLevelRow(data, st) as unknown as { guard_exp?: number } | undefined;
  const tname = totemName(st, data.jzttInfo.id) || (data.jzttInfo.id ? "图腾#" + data.jzttInfo.id : "未选定");

  // 首次打开预勾（本窗挂载即首次；冷却中 autoSelectQiwu 返回空）。state 仅存选中 propId 列表（展开计数）。
  const [firstOpen] = useState(true);
  const initialSel = useMemo(() => autoSelectQiwu(data, st, firstOpen), [data, st, firstOpen]);
  const [sel, setSel] = useState<number[]>(initialSel);
  const selCount = sel.length;
  const canSettle = cooldown <= 0 && selCount > 0 && selCount <= limit;

  const toggle = (propId: number, checked: boolean) => {
    if (cooldown > 0) return;
    setSel((prev) => {
      if (checked) {
        if (prev.length >= limit) return prev;
        return [...prev, propId];
      }
      const ix = prev.lastIndexOf(propId);
      if (ix < 0) return prev;
      const next = [...prev];
      next.splice(ix, 1);
      return next;
    });
  };

  return (
    <section aria-label="图腾奇物祭">
      <h2>家族图腾 · 奇物祭</h2>
      <p>{tname} · 等级 {data.jzttInfo.lv} · 当前经验 {data.jzttInfo.exp}{cur ? " / 下一档 " + (cur.guard_exp ?? 0) : "（已满级）"}</p>
      <p>{cooldown > 0 ? "奇物祭冷却中，还剩 " + cooldown + " 天（每月月刷新清零）。" : "奇物祭就绪：打开时已按规则预勾（库存较多的高阶奇物优先），可改勾选，本月仅一次。"}</p>
      <p>本次最多供奉 {limit} 件（评价阶 titId+3）；已勾选 {selCount} 件。</p>
      {items.length === 0 ? <p>库房暂无奇物可供奉（奇物来自事件与获得途径）。</p> : null}
      {items.map((it) => {
        const picked = sel.filter((id) => id === it.propId).length;
        return (
          <div key={it.propId} style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label>
              <input
                type="checkbox"
                checked={picked > 0}
                disabled={cooldown > 0}
                onChange={(e) => toggle(it.propId, e.target.checked)}
              />{" "}
              {it.name}（品阶 {it.grade} · 库存 {it.num}）
            </label>
            <span>祭产 {it.useAward ? it.useAward[1] : 0} 推演点/件 · 图腾经验 +{it.guardExp}/件</span>
            <span>已勾 {picked} 件</span>
            <button disabled={cooldown > 0 || picked >= it.num || selCount >= limit} onClick={() => toggle(it.propId, true)}>
              加勾 1 件
            </button>
            <button disabled={cooldown > 0 || picked <= 0} onClick={() => toggle(it.propId, false)}>
              减勾 1 件
            </button>
          </div>
        );
      })}
      <p>
        <button
          disabled={!canSettle}
          onClick={() => ctx.mutate(() => { settleQiwuSacrifice(data, st, sel); setSel([]); ctx.refresh(); })}
        >
          结算供奉（{selCount} 件）
        </button>{" "}
        <button onClick={() => ctx.close()}>关闭</button>
      </p>
      <p>注：牲祭待猎兽系统上线后开放，本窗不提供牲祭入口。</p>
    </section>
  );
}

export default TotemWindowView;
