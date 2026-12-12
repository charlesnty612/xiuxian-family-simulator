/** 功法窗（cultivation.gongfa）：五类页签 [3,2,1,4,5]、六槽装配、升级、图腾锁定提示、一键分配/取消。 */
import { useState } from "react";
import type { SaveData } from "../../core/types.js";
import { defaultGameConfig, parseNeed } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { checkConst, getRole1 } from "../../core/settlement.js";
import {
  equipGongfa, gongfaCapacity, gongfaCandidates, gongfaFenpei,
  gongfaPool, gongfaRowFor, gongfaUpRowFor, gongfaUpRows, isGongfaLocked,
  num, onekeyCancelGongfa, unequipGongfa, upgradeGongfa,
} from "../../core/gongfa.js";

export interface WindowCtxLike {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const KIND_NAMES: Record<number, string> = { 1: "真元", 2: "杀伐", 3: "气血", 4: "炼体", 5: "步法" };
const TAB_ORDER = [3, 2, 1, 4, 5];
const DELTA_LABELS: Array<[string, string]> = [["exp", "修为"], ["att", "攻击"], ["hp", "气血"], ["def", "防御"], ["speed", "步法"]];
const RES_NAMES: Record<number, string> = { 1: "灵石", 2: "仙晶", 3: "推演点", 4: "神源", 5: "宝玉" };

// 功法/仙峰_ops 为确定性纯计算（不掷随机），rng 仅满足统一 deps 签名。
function makeDeps() { return { config: defaultGameConfig, rng: createSeededRandom(1) }; }

function deltaText(row: Record<string, unknown> | undefined): string {
  if (!row) return "-";
  for (const [k, label] of DELTA_LABELS) {
    const v = num(row[k]);
    if (v !== 0) return label + " +" + v;
  }
  return "无增量";
}

function needText(raw: unknown): string {
  const p = parseNeed(raw);
  if (p.length >= 2) return (RES_NAMES[p[0]] ?? "资源" + p[0]) + " " + p[1];
  return "免费";
}

export function GongfaWindow({ ctx }: { ctx: WindowCtxLike }) {
  const { data } = ctx;
  const deps = makeDeps();
  const [tab, setTab] = useState<number>(3);
  const [selGong, setSelGong] = useState<number>(0);
  const [selSlot, setSelSlot] = useState<number>(0);
  const [selMember, setSelMember] = useState<number>(0);
  const pool = gongfaPool(data, deps, tab).sort((a, b) =>
    (a.locked === b.locked ? (a.reqLv - b.reqLv || a.id - b.id) : a.locked ? 1 : -1));
  const selId = pool.some((p) => p.id === selGong) ? selGong : (pool[0]?.id ?? 0);
  const gf = selId ? data.gfInfo.objs[String(selId)] : undefined;
  const grow = gf ? gongfaRowFor(deps.config, gf.id) : undefined;
  const curRow = gf ? gongfaUpRowFor(deps.config, gf.id, gf.lv) : undefined;
  const nextRow = gf ? gongfaUpRows(deps.config, gf.id)[gf.lv] : undefined;
  const locked = selId ? isGongfaLocked(data, deps, selId) : false;
  const cap = gf ? gongfaCapacity(deps.config, gf.id, gf.lv) : 0;
  const slot = Math.min(selSlot, Math.max(0, cap - 1));
  const need = nextRow ? parseNeed(nextRow.need) : [];
  const canAfford = need.length >= 2 ? checkConst(data, [need[0], need[1]]) : true;
  const members = gongfaCandidates(data);
  const occupantOfSlot = gf && cap > 0 ? (gf.num[slot] || 0) : 0;
  const memberOptions = [...members];
  if (occupantOfSlot && !memberOptions.some((m) => m.id === occupantOfSlot)) {
    const occ = getRole1(data, occupantOfSlot);
    if (occ) memberOptions.unshift(occ);
  }
  const doEquip = (roleId: number) => ctx.mutate(() => { equipGongfa(data, deps, selId, roleId, slot); });
  const doUnequip = (roleId: number) => ctx.mutate(() => { unequipGongfa(data, deps, selId, roleId); });
  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 640 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <strong>功法</strong>
        <span>图腾等级 {num(data.jzttInfo.lv)}</span>
        <button onClick={() => ctx.mutate(() => gongfaFenpei(data, deps))}>一键分配</button>
        <button onClick={() => ctx.mutate(() => onekeyCancelGongfa(data, deps))}>一键取消</button>
        <button onClick={() => ctx.close()}>关闭</button>
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        {TAB_ORDER.map((t) => (
          <button key={t} onClick={() => { setTab(t); setSelGong(0); setSelSlot(0); }} style={{ fontWeight: tab === t ? "bold" : "normal" }}>{KIND_NAMES[t]}</button>
        ))}
      </div>
      {pool.length === 0 ? <p>该类暂无功法（需先在图腾界面解锁功法池）。</p> : (
        <div style={{ display: "flex", gap: 12, marginTop: 8, alignItems: "flex-start" }}>
          <div style={{ minWidth: 180 }}>
            {pool.map((p) => {
              const r = gongfaUpRowFor(deps.config, p.id, p.lv);
              return (
                <button key={p.id} onClick={() => { setSelGong(p.id); setSelSlot(0); }} style={{ display: "block", width: "100%", textAlign: "left", fontWeight: p.id === selId ? "bold" : "normal" }}>
                  {String(r?.name ?? p.id)}（{p.lv}级）{p.locked ? " 🔒" : ""}
                </button>
              );
            })}
          </div>
          <div style={{ flex: 1 }}>
            {locked && grow ? <p>🔒 图腾等级不足：需 {num(grow.lv)} 级，当前 {num(data.jzttInfo.lv)} 级。</p> : null}
            <p>{String(curRow?.name ?? selId)} · 当前 {deltaText(curRow as Record<string, unknown> | undefined)} · 容量 {cap} 人（已占 {(gf?.num ?? []).filter(Boolean).length}）</p>
            <div>
              {Array.from({ length: cap }, (_, i) => {
                const rid = gf?.num[i] || 0;
                const occ = rid ? getRole1(data, rid) : undefined;
                return (
                  <button key={i} onClick={() => setSelSlot(i)} style={{ marginRight: 6, fontWeight: i === slot ? "bold" : "normal" }}>
                    槽{i + 1}：{occ ? occ.xing + occ.ming : "空"}
                  </button>
                );
              })}
            </div>
            <div style={{ marginTop: 8 }}>
              <div>装配到槽{slot + 1}（存活、已觉醒印记成员）：</div>
              {memberOptions.length === 0 ? <span>暂无可选成员</span> : memberOptions.map((m) => (
                <span key={m.id} style={{ marginRight: 6 }}>
                  <button onClick={() => setSelMember(m.id)} style={{ fontWeight: m.id === selMember ? "bold" : "normal" }}>{m.xing}{m.ming}</button>
                  {occupantOfSlot === m.id
                    ? <button disabled={locked} onClick={() => doUnequip(m.id)}>撤装</button>
                    : <button disabled={locked} onClick={() => doEquip(m.id)}>装配</button>}
                </span>
              ))}
            </div>
            {nextRow ? (
              <div style={{ marginTop: 8 }}>
                <span>下一级：{String(nextRow.name)} · {deltaText(nextRow as unknown as Record<string, unknown>)} · 容量 {num(nextRow.num)} · 消耗 {needText(nextRow.need)}</span>{" "}
                <button disabled={locked || !canAfford} onClick={() => ctx.mutate(() => { upgradeGongfa(data, deps, selId); })}>升级</button>
                {!canAfford ? <span>资源不足</span> : null}
              </div>
            ) : <p>已达最高品级。</p>}
          </div>
        </div>
      )}
    </div>
  );
}
