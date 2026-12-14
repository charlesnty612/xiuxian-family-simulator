/**
 * 功法窗（cultivation.gongfa）：五类页签 [3,2,1,4,5]、六槽装配、升级、图腾锁定提示、一键分配/取消。
 *
 * P3-C 表现层：功法图标走 A 素材层（`gongfaArtOf`）、槽位/成员用统一按钮与标签、空态与
 * 不可升级原因可见；引导锚点 gongfa-member-select / gongfa-close 对齐 GUIDE_TARGETS。
 * 业务仍只调 core/gongfa.ts 的纯函数，结算与随机口径零改动。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { iconForResource, totemArt } from "../assets/index.js";
import type { ArtRef } from "../assets/index.js";
import { Avatar, EmptyState, Icon, ScrollRegion, Tag, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import type { SaveData } from "../../core/types.js";
import { defaultGameConfig, parseNeed } from "../../core/configRuntime.js";
import type { GameConfig } from "../../core/configRuntime.js";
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

/**
 * 功法图标（A 素材层）。
 *
 * 口径：P3-接口与边界 §4.1「表内 img 只作索引键」——lz_gong 当前生成表无 img 列，
 * 若将来补列则优先 iconForOpen(img)。当前按语义退两级：
 * - 图腾专属功法（lz_gong.guard_id=201/202/203）→ `totemArt(guard_id)`，即所属图腾的守护图；
 * - 通用功法池（guard_id=0，lz_gong_buy 购买）→ `iconForResource(3)` 推演点图标
 *   （原文 yin1guide3 明示「推演点可用于提升功法品级」，是本仓唯一与功法品级相关的图标语义）。
 * 说明：manifest 没有功法专用图标，这是表现层近似，不冒充原作素材。
 */
export function gongfaArtOf(config: GameConfig, gongId: number): ArtRef {
  const row = config.row("lz_gong", gongId) as { img?: unknown; guard_id?: unknown } | undefined;
  const img = row?.img;
  if (typeof img === "number" && Number.isFinite(img) && img > 0) return iconForResource(img);
  const guard = num(row?.guard_id);
  if (guard > 0) return totemArt(guard);
  return iconForResource(3);
}

export function GongfaWindow({ ctx }: { ctx: WindowCtxLike }): ReactElement {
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
  // 已装备：该功法行任一槽位有人（原作 gfInfo.num 记录装配者）。
  const equippedIds = new Set((gf?.num ?? []).filter(Boolean));
  const upgradeReason = locked
    ? "图腾等级不足：需 " + num(grow?.lv) + " 级"
    : !canAfford
      ? (RES_NAMES[need[0]] ?? "资源") + "不足"
      : "";
  const toastResult = (text: string, ok: boolean): void => {
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "levelup" : "error");
  };
  const doEquip = (roleId: number) => {
    let err = "";
    ctx.mutate(() => {
      const res = equipGongfa(data, deps, selId, roleId, slot);
      if (res === "locked") err = "图腾等级不足，暂不能装配。";
      else if (res === "no-gongfa") err = "功法不存在。";
      else if (res === "no-role") err = "成员不可装配（需在世且已觉醒印记）。";
      else if (res === "full") err = "该槽位超出当前容量。";
      else if (res === "occupied") err = "该成员已在本功法其它槽位。";
    });
    if (err) toast(err, "error");
    else {
      toast("已装配到槽" + (slot + 1) + "。", "success");
      playSfx("confirm");
    }
    ctx.refresh();
  };
  const doUnequip = (roleId: number) => {
    ctx.mutate(() => { unequipGongfa(data, deps, selId, roleId); });
    toast("已撤下槽" + (slot + 1) + "。", "info");
    playSfx("cancel");
    ctx.refresh();
  };
  return (
    <section aria-label="功法" className="wx-mem-gongfa" data-testid="gongfa-window">
      <header className="wx-mem-gongfa-head">
        <Icon art={totemArt(num(data.jzttInfo.id))} size={40} alt="家族图腾" />
        <div className="wx-mem-gongfa-head-main">
          <h2>功法</h2>
          <div className="wx-mem-tags">
            <Tag tone="gold">图腾等级 {num(data.jzttInfo.lv)}</Tag>
            <Tag tone="muted">功法池 {gongfaPool(data, deps).length} 部</Tag>
          </div>
        </div>
      </header>

      <div className="wx-mem-actions">
        <WxButton
          variant="primary"
          onClick={() => {
            ctx.mutate(() => gongfaFenpei(data, deps));
            toast("已按天资顺序一键分配。", "success");
            playSfx("confirm");
          }}
        >
          一键分配
        </WxButton>
        <WxButton
          onClick={() => {
            ctx.mutate(() => onekeyCancelGongfa(data, deps));
            toast("已一键取消全部装配。", "info");
            playSfx("cancel");
          }}
        >
          一键取消
        </WxButton>
        <WxButton guideId="gongfa-close" onClick={() => { playSfx("cancel"); ctx.close(); }}>
          关闭
        </WxButton>
      </div>

      <div className="wx-mem-tabs" role="tablist" aria-label="功法分类">
        {TAB_ORDER.map((t) => (
          <WxButton
            key={t}
            className="wx-mem-tab"
            variant={tab === t ? "primary" : "normal"}
            onClick={() => { setTab(t); setSelGong(0); setSelSlot(0); playSfx("click"); }}
          >
            {KIND_NAMES[t]}
          </WxButton>
        ))}
      </div>

      {pool.length === 0 ? (
        <EmptyState text="该类暂无功法（需先在图腾界面解锁功法池）。" />
      ) : (
        <div className="wx-mem-gongfa-body">
          <ScrollRegion className="wx-mem-gongfa-list" testId="gongfa-list">
            {pool.map((p) => {
              const r = gongfaUpRowFor(deps.config, p.id, p.lv);
              const equipped = (data.gfInfo.objs[String(p.id)]?.num ?? []).some(Boolean);
              return (
                <button
                  key={p.id}
                  type="button"
                  className={"wx-mem-gongfa-item" + (p.id === selId ? " is-active" : "")}
                  onClick={() => { setSelGong(p.id); setSelSlot(0); playSfx("click"); }}
                >
                  <Icon art={gongfaArtOf(deps.config, p.id)} size={28} />
                  <span className="wx-mem-gongfa-item-name">{String(r?.name ?? p.id)}（{p.lv}级）</span>
                  {equipped ? <Tag tone="jade">已装备</Tag> : null}
                  {p.locked ? <Tag tone="muted">未解锁</Tag> : null}
                </button>
              );
            })}
          </ScrollRegion>

          <div className="wx-mem-gongfa-detail">
            {locked && grow ? (
              <p className="wx-mem-warn">🔒 图腾等级不足：需 {num(grow.lv)} 级，当前 {num(data.jzttInfo.lv)} 级。</p>
            ) : null}
            <p className="wx-mem-gongfa-summary">
              <Icon art={gongfaArtOf(deps.config, selId)} size={24} />
              {String(curRow?.name ?? selId)} · 当前 {deltaText(curRow as Record<string, unknown> | undefined)} · 容量 {cap} 人（已占 {equippedIds.size}）
            </p>

            <div className="wx-mem-slots">
              {Array.from({ length: cap }, (_, i) => {
                const rid = gf?.num[i] || 0;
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

            <div className="wx-mem-member-pick" data-guide-id="gongfa-member-select">
              <div className="wx-mem-subtitle">装配到槽{slot + 1}（存活、已觉醒印记成员）：</div>
              {memberOptions.length === 0 ? <EmptyState text="暂无可选成员。" /> : (
                <div className="wx-mem-member-grid">
                  {memberOptions.map((m) => (
                    <div
                      key={m.id}
                      className={"wx-mem-member-chip" + (m.id === selMember ? " is-active" : "")}
                    >
                      <button
                        type="button"
                        className="wx-mem-member-pick-btn"
                        onClick={() => { setSelMember(m.id); playSfx("click"); }}
                      >
                        <Avatar role={m} size={28} alt={m.xing + m.ming} />
                        <span>{m.xing}{m.ming}</span>
                      </button>
                      {occupantOfSlot === m.id ? (
                        <WxButton disabled={locked} disabledReason="图腾等级不足，暂不能撤装。" onClick={() => doUnequip(m.id)}>
                          撤装
                        </WxButton>
                      ) : (
                        <WxButton disabled={locked} disabledReason="图腾等级不足，暂不能装配。" onClick={() => doEquip(m.id)}>
                          装配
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
                <span>下一级：{String(nextRow.name)} · {deltaText(nextRow as unknown as Record<string, unknown>)} · 容量 {num(nextRow.num)} · 消耗 {needText(nextRow.need)}</span>{" "}
                <WxButton
                  variant="primary"
                  disabled={locked || !canAfford}
                  disabledReason={upgradeReason || undefined}
                  onClick={() => {
                    let res: string = "ok";
                    ctx.mutate(() => { res = upgradeGongfa(data, deps, selId); });
                    toastResult(res === "ok" ? "功法已升级。" : "升级未生效（" + res + "）。", res === "ok");
                    ctx.refresh();
                  }}
                >
                  升级
                </WxButton>
                {!canAfford ? <span className="wx-mem-warn">资源不足</span> : null}
              </div>
            ) : <p>已达最高品级。</p>}
          </div>
        </div>
      )}
    </section>
  );
}

export default GongfaWindow;
