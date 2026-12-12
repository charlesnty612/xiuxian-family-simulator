/** 仙峰窗（cultivation.peak）：槽位分配/撤人、按评价阶与消耗升级、一键分配/取消。 */
import { useState } from "react";
import type { SaveData } from "../../core/types.js";
import { defaultGameConfig, parseNeed } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { checkConst, getRole1 } from "../../core/settlement.js";
import {
  assignPeakMember, fenpeiXianfengSorted, num, onekeyCancelPeak, peakCandidates,
  peakOccupantsOf, peakRowFor, peakNextRowFor, removePeakMember, upgradePeak,
} from "../../core/peak.js";

export interface WindowCtxLike {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const RES_NAMES: Record<number, string> = { 1: "灵石", 2: "仙晶", 3: "推演点", 4: "神源", 5: "宝玉" };

function makeDeps() { return { config: defaultGameConfig, rng: createSeededRandom(1) }; }

export function PeakWindow({ ctx }: { ctx: WindowCtxLike }) {
  const { data } = ctx;
  const deps = makeDeps();
  const [selPeak, setSelPeak] = useState<number>(0);
  const [selSlot, setSelSlot] = useState<number>(0);
  const peaks = Object.values(data.xFInfo.objs).sort((a, b) => a.id - b.id);
  const peakId = peaks.some((p) => p.id === selPeak) ? selPeak : (peaks[0]?.id ?? 0);
  const xf = peakId ? data.xFInfo.objs[String(peakId)] : undefined;
  const curRow = xf ? peakRowFor(deps.config, xf.id, xf.lv) : undefined;
  const nextRow = xf ? peakNextRowFor(deps.config, xf.id, xf.lv) : undefined;
  const cap = curRow ? num(curRow.num) : 0;
  const slot = Math.min(selSlot, Math.max(0, cap - 1));
  const occupants = xf ? peakOccupantsOf(data, xf.id) : [];
  const titleOk = nextRow ? num(data.shijiaInfo.titId) >= num(nextRow.need_lv) : false;
  const need = nextRow ? parseNeed(nextRow.need) : [];
  const canAfford = need.length >= 2 ? checkConst(data, [need[0], need[1]]) : true;
  const needLabel = need.length >= 2 ? (RES_NAMES[need[0]] ?? "资源" + need[0]) + " " + need[1] : "免费";
  const members = peakCandidates(data);
  const occupantOfSlot = xf && cap > 0 ? (xf.num[slot] || 0) : 0;
  const memberOptions = [...members];
  if (occupantOfSlot && !memberOptions.some((m) => m.id === occupantOfSlot)) {
    const occ = getRole1(data, occupantOfSlot);
    if (occ) memberOptions.unshift(occ);
  }
  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 640 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <strong>仙峰</strong>
        <button onClick={() => ctx.mutate(() => fenpeiXianfengSorted(data, deps))}>一键分配</button>
        <button onClick={() => ctx.mutate(() => onekeyCancelPeak(data, deps))}>一键取消</button>
        <button onClick={() => ctx.close()}>关闭</button>
      </div>
      {peaks.length === 0 ? <p>暂无仙峰。</p> : (
        <div style={{ display: "flex", gap: 12, marginTop: 8, alignItems: "flex-start" }}>
          <div style={{ minWidth: 180 }}>
            {peaks.map((p) => {
              const r = peakRowFor(deps.config, p.id, p.lv);
              return (
                <button key={p.id} onClick={() => { setSelPeak(p.id); setSelSlot(0); }} style={{ display: "block", width: "100%", textAlign: "left", fontWeight: p.id === peakId ? "bold" : "normal" }}>
                  {String(r?.name ?? p.id)}（{p.lv}级）· 已占 {peakOccupantsOf(data, p.id).length}/{r ? num(r.num) : 0}
                </button>
              );
            })}
          </div>
          <div style={{ flex: 1 }}>
            <p>{String(curRow?.name ?? peakId)} · 修为加成 {curRow ? num(curRow.add) : 0}% · 容量 {cap} 人（已占 {occupants.length}）</p>
            <div>
              {Array.from({ length: cap }, (_, i) => {
                const rid = xf?.num[i] || 0;
                const occ = rid ? getRole1(data, rid) : undefined;
                return (
                  <button key={i} onClick={() => setSelSlot(i)} style={{ marginRight: 6, fontWeight: i === slot ? "bold" : "normal" }}>
                    槽{i + 1}：{occ ? occ.xing + occ.ming : "空"}
                  </button>
                );
              })}
            </div>
            <div style={{ marginTop: 8 }}>
              <div>分配到槽{slot + 1}（存活、已觉醒印记成员；一人一峰）：</div>
              {memberOptions.length === 0 ? <span>暂无可选成员</span> : memberOptions.map((m) => (
                <span key={m.id} style={{ marginRight: 6 }}>
                  {occupantOfSlot === m.id
                    ? <button onClick={() => ctx.mutate(() => { removePeakMember(data, deps, peakId, slot); })}>撤下</button>
                    : <button onClick={() => ctx.mutate(() => { assignPeakMember(data, deps, peakId, slot, m.id); })}>分配</button>}
                  <span>{m.xing}{m.ming}</span>
                </span>
              ))}
            </div>
            {nextRow ? (
              <div style={{ marginTop: 8 }}>
                <span>下一级：{String(nextRow.step)} · 修为加成 {num(nextRow.add)}% · 容量 {num(nextRow.num)} · 需评价阶 {num(nextRow.need_lv)}（当前 {num(data.shijiaInfo.titId)}）· 消耗 {needLabel}</span>{" "}
                <button disabled={!titleOk || !canAfford} onClick={() => ctx.mutate(() => { upgradePeak(data, deps, peakId); })}>升级</button>
                {!titleOk ? <span>评价阶不足</span> : !canAfford ? <span>资源不足</span> : null}
              </div>
            ) : <p>已达最高等级。</p>}
          </div>
        </div>
      )}
    </div>
  );
}
