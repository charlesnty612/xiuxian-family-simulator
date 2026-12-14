import { useMemo, useState } from "react";
import type { ReactElement } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import {
  autoSelectQiwu, listQiwuProps, settleQiwuSacrifice, totemCooldownLeft, totemLevelRow, totemName, totemSelectLimit,
} from "../../core/totem.js";
import type { EconomyWindowCtx } from "./EstateWindow.js";
import { totemArt } from "../assets/index.js";
import { ArtImg, EmptyState, ScrollRegion, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";

/**
 * 图腾奇物祭窗：打开时按 autoSelectQiwu 口径预勾（冷却中或非首次打开不预勾），
 * 玩家可改勾选（手动上限 titId+3），「结算供奉」把选中多件一次传入 settleQiwuSacrifice。
 * 冷却中禁用勾选与结算。本窗只有奇物祭，无牲祭入口。
 * 表现层（P3-D）：守护图走 lz_guard.img → totemArt，等级/经验条，禁用原因，
 * guide 锚点 totem-qiwu-sacrifice / totem-close（GUIDE_TARGETS）。
 */

/** 经验条进度（0..1）；已满级或无下一档返回 1，纯函数供测试。 */
export function totemExpRatio(exp: number, nextNeed: number | null): number {
  if (nextNeed === null || !(nextNeed > 0)) return 1;
  const r = exp / nextNeed;
  if (!Number.isFinite(r)) return 0;
  return Math.min(1, Math.max(0, r));
}

export function TotemWindowView(props: { ctx: EconomyWindowCtx; deps: { config: GameConfig; rng: unknown } }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const st = deps as never;
  const cooldown = totemCooldownLeft(data);
  const limit = totemSelectLimit(data);
  const items = listQiwuProps(data, st);
  const cur = totemLevelRow(data, st) as unknown as { guard_exp?: number } | undefined;
  const tname = totemName(st, data.jzttInfo.id) || (data.jzttInfo.id ? "图腾#" + data.jzttInfo.id : "未选定");
  const guardRow = deps.config.row("lz_guard", data.jzttInfo.id) as unknown as { img?: unknown } | undefined;
  const guardImg = typeof guardRow?.img === "string" && guardRow.img !== "" ? guardRow.img : (data.jzttInfo.id > 0 ? String(data.jzttInfo.id) + "aa" : "");
  const nextNeed = cur ? (typeof cur.guard_exp === "number" && Number.isFinite(cur.guard_exp) ? cur.guard_exp : null) : null;
  const ratio = totemExpRatio(data.jzttInfo.exp, nextNeed);

  // 首次打开预勾（本窗挂载即首次；冷却中 autoSelectQiwu 返回空）。state 仅存选中 propId 列表（展开计数）。
  const [firstOpen] = useState(true);
  const initialSel = useMemo(() => autoSelectQiwu(data, st, firstOpen), [data, st, firstOpen]);
  const [sel, setSel] = useState<number[]>(initialSel);
  const selCount = sel.length;
  const canSettle = cooldown <= 0 && selCount > 0 && selCount <= limit;
  const settleReason = cooldown > 0
    ? "奇物祭冷却中，还剩 " + cooldown + " 天"
    : selCount === 0
      ? "请先勾选要供奉的奇物"
      : selCount > limit
        ? "供奉件数超过当前可选上限 " + limit + " 件"
        : undefined;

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

  const doSettle = () => {
    let feedback = "";
    let ok = false;
    ctx.mutate(() => {
      const res = settleQiwuSacrifice(data, st, sel);
      ok = res.ok;
      feedback = res.ok
        ? "奇物祭完成：获得推演点" + (res.gained ? "×" + res.gained[1] : "") + "、图腾经验 +" + (res.expGain ?? 0) + (res.levelUps ? "（图腾升 " + res.levelUps + " 级）" : "")
        : (res.reason ?? "供奉失败。");
      if (ok) setSel([]);
      // 组5 第2/3步是动作步：奇物祭确实结算（ok）才通知宿主推进（同锚点会连推到第4步 totem-close）。
      if (ok) ctx.guideAction?.({ windowId: "economy.totem", anchors: ["totem-qiwu-sacrifice"] });
      ctx.refresh();
    });
    toast(feedback, ok ? "success" : "error");
    playSfx(ok ? "build" : "error");
  };

  return (
    <section aria-label="图腾奇物祭" data-testid="totem-window">
      <h2>家族图腾 · 奇物祭</h2>
      <div className="wx-eco-totem-head">
        {guardImg ? <ArtImg art={totemArt(guardImg)} alt={tname} className="wx-eco-totem-art" /> : null}
        <div className="wx-eco-exp">
          <p style={{ marginTop: 0 }}>{tname} · 等级 {data.jzttInfo.lv}</p>
          <div className="wx-eco-exp-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)} aria-label="图腾经验">
            <div className="wx-eco-exp-fill" style={{ width: Math.round(ratio * 100) + "%" }} />
          </div>
          <p style={{ marginBottom: 0 }}>当前经验 {data.jzttInfo.exp}{cur ? " / 下一档 " + (cur.guard_exp ?? 0) : "（已满级）"}</p>
        </div>
      </div>
      <p>{cooldown > 0 ? "奇物祭冷却中，还剩 " + cooldown + " 天（每月刷新清零）。" : "奇物祭就绪：打开时已按规则预勾（库存较多的高阶奇物优先），可改勾选，本月仅一次。"}</p>
      <p>本次最多供奉 {limit} 件（家族评价越高，可供奉越多）；已勾选 {selCount} 件。</p>
      {items.length === 0 ? (
        <EmptyState text="库房暂无奇物可供奉（奇物来自事件与获得途径）。" />
      ) : (
        <ScrollRegion className="wx-eco-scroll" testId="totem-scroll">
          <div className="wx-eco-rows">
            {items.map((it) => {
              const picked = sel.filter((id) => id === it.propId).length;
              return (
                <div key={it.propId} className="wx-eco-row" data-testid={"totem-item-" + it.propId}>
                  <label className="wx-eco-row-main">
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
                  <span className="wx-eco-row-actions">
                    <WxButton
                      disabled={cooldown > 0 || picked >= it.num || selCount >= limit}
                      disabledReason={cooldown > 0 ? "奇物祭冷却中" : picked >= it.num ? "库存已全部勾选" : "已达供奉上限 " + limit + " 件"}
                      onClick={() => toggle(it.propId, true)}
                    >
                      加勾 1 件
                    </WxButton>
                    <WxButton
                      disabled={cooldown > 0 || picked <= 0}
                      disabledReason={cooldown > 0 ? "奇物祭冷却中" : "尚未勾选该奇物"}
                      onClick={() => toggle(it.propId, false)}
                    >
                      减勾 1 件
                    </WxButton>
                  </span>
                </div>
              );
            })}
          </div>
        </ScrollRegion>
      )}
      <div className="wx-eco-toolbar">
        <WxButton
          variant="primary"
          disabled={!canSettle}
          disabledReason={settleReason}
          guideId="totem-qiwu-sacrifice"
          onClick={doSettle}
        >
          结算供奉（{selCount} 件）
        </WxButton>{" "}
        <WxButton guideId="totem-close" onClick={() => ctx.close()}>关闭</WxButton>
      </div>
      <p>注：牲祭将在猎兽开放后解锁。</p>
    </section>
  );
}

export default TotemWindowView;
