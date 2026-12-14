import { useState } from "react";
import type { ReactElement } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import {
  assignEstateRole, clearEstateAssignments, estateCandidates, estateHintFor, estateUnlockNeed,
  initEstateRoleset, listEstates, removeEstateRole, unlockEstateSlot,
  type EstateHint,
} from "../../core/estate.js";
import { getRole1 } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";
import { estateArt } from "../assets/index.js";
import { ArtImg, EmptyState, ScrollRegion, Tag, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";

export interface EconomyWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
  /** 引导动作收口：动作类步骤完成后通知宿主推进（不命中则 no-op）。 */
  guideAction?: (signal: { windowId: string; eventType?: number; anchors: readonly string[] }) => void;
}

function slotLabel(v: number): string {
  if (v === -1) return "未解锁";
  if (v === 0) return "空位";
  return "在岗";
}

/** 产业图键：视图行不带 img，从 lz_estate 配置行取（101..107 → "101aa"…）。 */
export function estateImgOf(deps: { config: GameConfig }, estateId: number): string {
  const row = deps.config.row("lz_estate", estateId) as unknown as { img?: unknown } | undefined;
  const img = row?.img;
  return typeof img === "string" && img !== "" ? img : String(estateId);
}

/** 本窗判定「未解锁」：count<=0 且六岗全为 -1（无一已解锁）时整卡灰显，纯函数供测试与渲染共用。 */
export function isEstateLocked(lock: number[], count: number): boolean {
  return count <= 0 && lock.length > 0 && lock.every((v) => v === -1);
}

export function EstateWindowView(props: { ctx: EconomyWindowCtx; deps: { config: GameConfig; rng: unknown } }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const st = deps as never;
  const [hint, setHint] = useState<EstateHint>({ text: "", isError: false });
  const applyResult = (result: ReturnType<typeof assignEstateRole>, kind: Parameters<typeof estateHintFor>[1]) => {
    const h = estateHintFor(result as never, kind);
    setHint(h);
    if (h.text) {
      toast(h.text, h.isError ? "error" : "success");
      playSfx(h.isError ? "error" : "confirm");
    }
  };
  const estates = listEstates(data, deps as never);
  const candidates = estateCandidates(data);
  const nameOf = (id: number): string => {
    const r = getRole1(data, id);
    return r ? r.xing + r.ming : ("#" + id);
  };
  return (
    <section aria-label="产业" data-testid="estate-window">
      <h2>产业（七处经营场所）</h2>
      <p>家族月收入：{data.base.goldAdd} 灵石/月。点空位选人派工，点在岗成员撤下；未解锁岗位点金色锁扩建。</p>
      {hint.text ? (
        <p role="alert" aria-live="polite" className={"wx-eco-hint" + (hint.isError ? " wx-eco-hint-error" : "")}>{hint.text}</p>
      ) : null}
      {/* 窄屏三按钮放不进一行：wx-eco-toolbar-split 让「一键取消安排」独占一行、
          「一键安排」与「关闭」并排，任何按钮都不越出内容区右边界（360/390 实测）。 */}
      <div className="wx-eco-toolbar wx-eco-toolbar-split">
        <WxButton onClick={() => ctx.mutate(() => { applyResult(clearEstateAssignments(data, st), "clear"); ctx.refresh(); })}>一键取消安排</WxButton>
        <WxButton onClick={() => ctx.mutate(() => { applyResult(initEstateRoleset(data, st), "auto"); ctx.refresh(); })}>一键安排</WxButton>
        <WxButton onClick={() => ctx.close()}>关闭</WxButton>
      </div>
      {estates.length === 0 ? (
        <EmptyState text="尚未建置任何产业行。" />
      ) : (
        <ScrollRegion className="wx-eco-scroll" testId="estate-scroll">
          <div className="wx-eco-grid">
            {estates.map((e) => {
              const locked = isEstateLocked(e.lock, e.count);
              const lockedSlots = e.lock.filter((v) => v === -1).length;
              return (
                <article key={e.id} className={"wx-eco-card" + (locked ? " wx-eco-card-locked" : "")} data-testid={"estate-card-" + e.id}>
                  <div className="wx-eco-card-head">
                    <ArtImg art={estateArt(estateImgOf(deps, e.id))} alt={e.name} className="wx-eco-card-art" />
                    <div className="wx-eco-card-head-main">
                      <h3 className="wx-eco-card-title">{e.name}（{e.unit}×{e.count} · 品阶 {e.grade}）</h3>
                      {locked ? <Tag tone="muted">未解锁</Tag> : null}
                      {lockedSlots > 0 && !locked ? <Tag tone="gold">未解锁岗 {lockedSlots}</Tag> : null}
                      <p style={{ margin: "4px 0 0" }}>单产 {e.output} 灵石 · 境界加成 +{e.add}% · 月入约 {e.income} 灵石</p>
                    </div>
                  </div>
                  <ol className="wx-eco-slot-list">
                    {e.lock.map((v, slot) => {
                      const occupant = v > 0 ? nameOf(v) : slotLabel(v);
                      const need = estateUnlockNeed(deps as never, e.id, slot);
                      const needText = need[0] === 2 ? "仙晶" : need[0] === 1 ? "灵石" : "免费";
                      return (
                        <li key={slot} className="wx-eco-slot">
                          {/* 标签与动作拆成两个 flex 项：360 下按钮换行也不压住「未解锁」文字 */}
                          <span className="wx-eco-slot-label">岗{slot + 1}：{occupant}</span>
                          {v === -1 ? (
                            <span className="wx-eco-slot-action">
                              <WxButton
                                disabled={e.count <= 0}
                                disabledReason={e.count <= 0 ? "该产业尚未建成（count 为 0），先保证有产出再扩建岗位" : undefined}
                                onClick={() => ctx.mutate(() => { applyResult(unlockEstateSlot(data, st, e.id, slot), "unlock"); ctx.refresh(); })}
                              >
                                扩建（{needText} {need[1] > 0 ? need[1] : ""}）
                              </WxButton>
                            </span>
                          ) : null}
                          {v === 0 ? (
                            <span className="wx-eco-slot-action wx-eco-slot-cands">
                              {candidates.length === 0 ? "（暂无可派成员）" : (
                                <span className="wx-eco-candidates">
                                  {candidates.map((cid) => (
                                    <WxButton key={cid} onClick={() => ctx.mutate(() => { applyResult(assignEstateRole(data, st, e.id, slot, cid), "assign"); ctx.refresh(); })}>{nameOf(cid)} 入岗</WxButton>
                                  ))}
                                </span>
                              )}
                            </span>
                          ) : null}
                          {v > 0 ? (
                            <span className="wx-eco-slot-action">
                              <WxButton onClick={() => ctx.mutate(() => { applyResult(removeEstateRole(data, st, e.id, slot), "remove"); ctx.refresh(); })}>撤下</WxButton>
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ol>
                </article>
              );
            })}
          </div>
        </ScrollRegion>
      )}
    </section>
  );
}

export default EstateWindowView;
