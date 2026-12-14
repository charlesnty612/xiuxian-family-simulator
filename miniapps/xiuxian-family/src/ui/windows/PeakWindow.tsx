/**
 * 仙峰窗（cultivation.peak）：槽位分配/撤人、按评价阶与消耗升级、一键分配/取消。
 *
 * P3-C 表现层：成员用头像、槽位与操作用统一按钮、不可升级给出可见原因；
 * 引导锚点 xianfeng-window / xianfeng-auto / xianfeng-close 对齐 GUIDE_TARGETS
 * （WYingdao.yin1guide8/9/10 原圈选仙峰窗、一键安排、关闭）。
 * 业务仍只调 core/peak.ts 的纯函数。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { iconForResource, iconForTop } from "../assets/index.js";
import { Avatar, EmptyState, Icon, ScrollRegion, Tag, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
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

export function PeakWindow({ ctx }: { ctx: WindowCtxLike }): ReactElement {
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
  const upgradeReason = !titleOk
    ? "评价阶不足：需 " + num(nextRow?.need_lv) + " 阶，当前 " + num(data.shijiaInfo.titId) + " 阶"
    : !canAfford
      ? (RES_NAMES[need[0]] ?? "资源") + "不足"
      : "";
  return (
    <section aria-label="仙峰" className="wx-mem-peak" data-testid="peak-window" data-guide-id="xianfeng-window">
      <header className="wx-mem-head">
        <Icon art={iconForTop("paiming")} size={36} alt="仙峰" />
        <div className="wx-mem-head-main">
          <h2>仙峰</h2>
          <div className="wx-mem-tags">
            <Tag tone="jade">当前评价阶 {num(data.shijiaInfo.titId)}</Tag>
            <Tag tone="muted">仙峰 {peaks.length} 座</Tag>
          </div>
        </div>
      </header>

      <div className="wx-mem-actions">
        <WxButton
          guideId="xianfeng-auto"
          variant="primary"
          onClick={() => {
            ctx.mutate(() => fenpeiXianfengSorted(data, deps));
            toast("已按规则一键安排仙峰。", "success");
            playSfx("confirm");
            ctx.refresh();
          }}
        >
          一键分配
        </WxButton>
        <WxButton
          onClick={() => {
            ctx.mutate(() => onekeyCancelPeak(data, deps));
            toast("已一键取消仙峰安排。", "info");
            playSfx("cancel");
            ctx.refresh();
          }}
        >
          一键取消
        </WxButton>
        <WxButton guideId="xianfeng-close" onClick={() => { playSfx("cancel"); ctx.close(); }}>
          关闭
        </WxButton>
      </div>

      {peaks.length === 0 ? <EmptyState text="暂无仙峰。" /> : (
        <div className="wx-mem-split">
          <ScrollRegion className="wx-mem-peak-list" testId="peak-list">
            {peaks.map((p) => {
              const r = peakRowFor(deps.config, p.id, p.lv);
              return (
                <button
                  key={p.id}
                  type="button"
                  className={"wx-mem-gongfa-item" + (p.id === peakId ? " is-active" : "")}
                  onClick={() => { setSelPeak(p.id); setSelSlot(0); playSfx("click"); }}
                >
                  <Icon art={iconForTop("chengjiu")} size={26} />
                  <span className="wx-mem-gongfa-item-name">
                    {String(r?.name ?? p.id)}（{p.lv}级）· 已占 {peakOccupantsOf(data, p.id).length}/{r ? num(r.num) : 0}
                  </span>
                </button>
              );
            })}
          </ScrollRegion>

          <div className="wx-mem-detail-pane">
            <p className="wx-mem-gongfa-summary">
              {String(curRow?.name ?? peakId)} · 修为加成 {curRow ? num(curRow.add) : 0}% · 容量 {cap} 人（已占 {occupants.length}）
            </p>
            <div className="wx-mem-slots">
              {Array.from({ length: cap }, (_, i) => {
                const rid = xf?.num[i] || 0;
                const occ = rid ? getRole1(data, rid) : undefined;
                return (
                  <WxButton
                    key={i}
                    className="wx-mem-slot-btn"
                    variant={i === slot ? "primary" : "normal"}
                    onClick={() => { setSelSlot(i); playSfx("click"); }}
                  >
                    槽{i + 1}：{occ ? occ.xing + occ.ming : "空"}
                  </WxButton>
                );
              })}
            </div>
            <div className="wx-mem-member-pick">
              <div className="wx-mem-subtitle">分配到槽{slot + 1}（存活、已觉醒印记成员；一人一峰）：</div>
              {memberOptions.length === 0 ? <EmptyState text="暂无可选成员。" /> : (
                <div className="wx-mem-member-grid">
                  {memberOptions.map((m) => (
                    <div key={m.id} className="wx-mem-member-chip">
                      <span className="wx-mem-member-pick-label">
                        <Avatar role={m} size={28} alt={m.xing + m.ming} />
                        <span>{m.xing}{m.ming}</span>
                      </span>
                      {occupantOfSlot === m.id ? (
                        <WxButton
                          onClick={() => {
                            ctx.mutate(() => { removePeakMember(data, deps, peakId, slot); });
                            toast("已撤下槽" + (slot + 1) + "。", "info");
                            playSfx("cancel");
                            ctx.refresh();
                          }}
                        >
                          撤下
                        </WxButton>
                      ) : (
                        <WxButton
                          onClick={() => {
                            // 用对象容器接返回值：`let res = "ok"` 会被 TS 收窄成字面量，后续比较被判无重叠。
                            const box: { res: ReturnType<typeof assignPeakMember> } = { res: "ok" };
                            ctx.mutate(() => { box.res = assignPeakMember(data, deps, peakId, slot, m.id); });
                            const moved = box.res === "ok";
                            const reason = box.res === "full" ? "该槽位超出当前容量。" : box.res === "no-role" ? "成员不可安排（需在世且已觉醒印记）。" : "安排未生效。";
                            toast(moved ? "已分配到槽" + (slot + 1) + "。" : reason, moved ? "success" : "error");
                            playSfx(moved ? "confirm" : "error");
                            ctx.refresh();
                          }}
                        >
                          分配
                        </WxButton>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            {nextRow ? (
              <div className="wx-mem-upgrade">
                <Icon art={iconForResource(need.length >= 2 ? need[0] : 1)} size={18} />
                <span>
                  下一级：{String(nextRow.step)} · 修为加成 {num(nextRow.add)}% · 容量 {num(nextRow.num)} · 需评价阶 {num(nextRow.need_lv)}（当前 {num(data.shijiaInfo.titId)}）· 消耗 {needLabel}
                </span>{" "}
                <WxButton
                  variant="primary"
                  disabled={!titleOk || !canAfford}
                  disabledReason={upgradeReason || undefined}
                  onClick={() => {
                    const box: { res: ReturnType<typeof upgradePeak> } = { res: "ok" };
                    ctx.mutate(() => { box.res = upgradePeak(data, deps, peakId); });
                    const ok = box.res === "ok";
                    const reason = box.res === "title-locked" ? "评价阶不足" : box.res === "cannot-afford" ? "资源不足" : box.res === "maxed" ? "已达最高等级" : "条件不满足";
                    toast(ok ? "仙峰已升级。" : "升级未生效（" + reason + "）。", ok ? "success" : "error");
                    playSfx(ok ? "levelup" : "error");
                    ctx.refresh();
                  }}
                >
                  升级
                </WxButton>
                {!titleOk ? <span className="wx-mem-warn">评价阶不足</span> : !canAfford ? <span className="wx-mem-warn">资源不足</span> : null}
              </div>
            ) : <p>已达最高等级。</p>}
          </div>
        </div>
      )}
    </section>
  );
}

export default PeakWindow;
