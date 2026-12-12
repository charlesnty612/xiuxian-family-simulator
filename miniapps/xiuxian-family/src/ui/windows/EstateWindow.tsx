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

export interface EconomyWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

function slotLabel(v: number): string {
  if (v === -1) return "未解锁";
  if (v === 0) return "空位";
  return "在岗";
}

export function EstateWindowView(props: { ctx: EconomyWindowCtx; deps: { config: GameConfig; rng: unknown } }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const st = deps as never;
  const [hint, setHint] = useState<EstateHint>({ text: "", isError: false });
  const applyResult = (result: ReturnType<typeof assignEstateRole>, kind: Parameters<typeof estateHintFor>[1]) => {
    setHint(estateHintFor(result as never, kind));
  };
  const estates = listEstates(data, deps as never);
  const candidates = estateCandidates(data);
  const nameOf = (id: number): string => {
    const r = getRole1(data, id);
    return r ? r.xing + r.ming : ("#" + id);
  };
  return (
    <section aria-label="产业">
      <h2>产业（七处经营场所）</h2>
      <p>宗门月收入：{data.base.goldAdd} 灵石/月。点空位选人派工，点在岗成员撤下；未解锁岗位点金色锁扩建。</p>
      {hint.text ? (
        <p role="alert" aria-live="polite" style={{ color: hint.isError ? "#b00020" : "#333", border: "1px solid #d8a", borderRadius: 6, padding: "6px 10px" }}>{hint.text}</p>
      ) : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button onClick={() => ctx.mutate(() => { applyResult(clearEstateAssignments(data, st), "clear"); ctx.refresh(); })}>一键取消安排</button>
        <button onClick={() => ctx.mutate(() => { applyResult(initEstateRoleset(data, st), "auto"); ctx.refresh(); })}>一键安排</button>
        <button onClick={() => ctx.close()}>关闭</button>
      </div>
      {estates.map((e) => (
        <article key={e.id} style={{ border: "1px solid #cbb", borderRadius: 8, padding: 10, marginTop: 10 }}>
          <h3 style={{ marginTop: 0 }}>{e.name}（{e.unit}×{e.count} · 品阶 {e.grade}）</h3>
          <p>单产 {e.output} 灵石 · 境界加成 +{e.add}% · 月入约 {e.income} 灵石</p>
          <ol>
            {e.lock.map((v, slot) => {
              const occupant = v > 0 ? nameOf(v) : slotLabel(v);
              const need = estateUnlockNeed(deps as never, e.id, slot);
              return (
                <li key={slot}>
                  岗{slot + 1}：{occupant}
                  {v === -1 ? (
                    <button disabled={e.count <= 0} onClick={() => ctx.mutate(() => { applyResult(unlockEstateSlot(data, st, e.id, slot), "unlock"); ctx.refresh(); })}>
                      扩建（{need[0] === 2 ? "仙晶" : need[0] === 1 ? "灵石" : "免费"} {need[1] > 0 ? need[1] : ""}）
                    </button>
                  ) : null}
                  {v === 0 ? (
                    <span>
                      {" "}
                      {candidates.length === 0 ? "（暂无可派成员）" : (
                        <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap", maxWidth: 520, maxHeight: 96, overflowY: "auto" }}>
                          {candidates.map((cid) => (
                            <button key={cid} onClick={() => ctx.mutate(() => { applyResult(assignEstateRole(data, st, e.id, slot, cid), "assign"); ctx.refresh(); })}>{nameOf(cid)} 入岗</button>
                          ))}
                        </span>
                      )}
                    </span>
                  ) : null}
                  {v > 0 ? (
                    <button onClick={() => ctx.mutate(() => { applyResult(removeEstateRole(data, st, e.id, slot), "remove"); ctx.refresh(); })}>撤下</button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </article>
      ))}
      {estates.length === 0 ? <p>尚未建置任何产业行。</p> : null}
    </section>
  );
}

export default EstateWindowView;
