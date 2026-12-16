/**
 * 功法窗（cultivation.gongfa）：五类页签 [3,2,1,4,5]、六槽装配、升级、图腾锁定提示、一键分配/取消。
 *
 * 改造口径（UI-UX 改造规范 §1）：主信息前置到 StatGrid；成员装配与升级明细分组进 Card/Section；
 * 锁定/禁用原因显性化；全窗唯一主操作为所选功法的「升级」；标题与关闭钮由外壳统一承载；
 * 图标走 A 素材层与统一组件，不画 emoji、不内联色值。
 * 业务仍只调 core/gongfa.ts 的纯函数，结算与随机口径零改动。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { iconForResource, totemArt } from "../assets/index.js";
import type { ArtRef } from "../assets/index.js";
import {
  Card, Chip, EmptyState, Icon, ListItem, Section, StatGrid, Tabs, Tag, WxButton,
} from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import { useUiPrefs } from "../shell/uiPrefs.js";
import type { SaveData } from "../../core/types.js";
import { defaultGameConfig, parseNeed } from "../../core/configRuntime.js";
import type { GameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { checkConst, getRole1 } from "../../core/settlement.js";
import { rosterRow } from "../../core/roster.js";
import {
  equipGongfa, gongfaCapacity, gongfaCandidates, gongfaFenpei,
  gongfaPool, gongfaUpRowFor, gongfaUpRows,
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

/** 功法列表行的效果摘要（纯函数）：当前等级行上的非零增量 + 容量，方便不点开也能比较 35 部功法。 */
export function gongfaEffectSummary(row: Record<string, unknown> | undefined): string {
  if (!row) return "";
  const parts: string[] = [];
  for (const [k, label] of DELTA_LABELS) {
    const v = num(row[k]);
    if (v !== 0) parts.push(label + " +" + v);
  }
  const cap = num(row.num);
  if (cap > 0) parts.push("容量 " + cap);
  return parts.join(" · ");
}

function needText(raw: unknown): string {
  const p = parseNeed(raw);
  if (p.length >= 2) return (RES_NAMES[p[0]] ?? "资源" + p[0]) + " " + p[1];
  return "免费";
}

/**
 * 功法图标（A 素材层）。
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
  const prefs = useUiPrefs();
  const starredSet = new Set(prefs.starredRoleIds);
  const [tab, setTab] = useState<number>(3);
  const [selGong, setSelGong] = useState<number>(0);
  const [selSlot, setSelSlot] = useState<number>(0);
  const [selMember, setSelMember] = useState<number>(0);
  /** 开局引导（1..13 步）会圈选成员选择区（gongfa-member-select）：引导期间默认展开，其余时候默认收起免得 38 行按钮墙。 */
  const guideOnMemberStep = (() => {
    const id = Number(data.config.guideId);
    return id >= 1 && id < 1000;
  })();
  // 未解锁功法不展示给玩家：各分类只保留当前图腾等级可用的功法，整类皆锁时页签也不出现。
  const poolByTab = new Map<number, ReturnType<typeof gongfaPool>>();
  for (const t of TAB_ORDER) {
    const unlocked = gongfaPool(data, deps, t).filter((p) => !p.locked);
    unlocked.sort((a, b) => a.reqLv - b.reqLv || a.id - b.id);
    poolByTab.set(t, unlocked);
  }
  const availableTabs = TAB_ORDER.filter((t) => (poolByTab.get(t)?.length ?? 0) > 0);
  const activeTab = availableTabs.includes(tab) ? tab : (availableTabs[0] ?? TAB_ORDER[0]);
  const pool = poolByTab.get(activeTab) ?? [];
  const selId = pool.some((p) => p.id === selGong) ? selGong : (pool[0]?.id ?? 0);
  const gf = selId ? data.gfInfo.objs[String(selId)] : undefined;
  const curRow = gf ? gongfaUpRowFor(deps.config, gf.id, gf.lv) : undefined;
  const nextRow = gf ? gongfaUpRows(deps.config, gf.id)[gf.lv] : undefined;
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
  // 星标族人置顶；其余保持候选原序（确定化，不引入随机）。
  memberOptions.sort((a, b) => Number(starredSet.has(b.id)) - Number(starredSet.has(a.id)));
  const equippedCountOf = (rid: number): number =>
    Object.values(data.gfInfo.objs).filter((g) => Array.isArray(g.num) && g.num.includes(rid)).length;
  const realmTextOf = (jinjie: number): string => {
    const row = rosterRow(deps.config, "lz_realm", jinjie);
    return row ? String(row.name) : "未知境界";
  };
  // 已装备：该功法行任一槽位有人（原作 gfInfo.num 记录装配者）。
  const equippedIds = new Set((gf?.num ?? []).filter(Boolean));
  const upgradeReason = !canAfford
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

  const unlockedPool = gongfaPool(data, deps).filter((p) => !p.locked);
  const poolTotal = unlockedPool.length;
  const assignCandidates = gongfaCandidates(data).length;
  const assignUnavailableReason = poolTotal === 0
    ? "暂无可装配的功法（提升图腾等级后解锁）"
    : assignCandidates === 0
      ? "暂无可选成员（需在世且已觉醒印记）"
      : "";
  const stats = [
    { label: "图腾等级", value: num(data.jzttInfo.lv) + " 级", tone: "gold" as const },
    { label: "功法池", value: poolTotal + " 部", tone: "default" as const },
    selId ? { label: "所选功法占用", value: equippedIds.size + " / " + cap + " 人", tone: "default" as const } : undefined,
  ].filter((s): s is NonNullable<typeof s> => Boolean(s));

  return (
    <section aria-label="功法" className="wx-stack" data-testid="gongfa-window">
      <StatGrid columns={3} items={stats} />

      {availableTabs.length > 0 ? (
        <Tabs
          ariaLabel="功法分类"
          value={String(activeTab)}
          onChange={(k) => { const t = Number(k); setTab(t); setSelGong(0); setSelSlot(0); playSfx("click"); }}
          items={availableTabs.map((t) => ({ key: String(t), label: KIND_NAMES[t] }))}
        />
      ) : null}

      <div className="wx-row-wrap">
        <WxButton
          variant="secondary"
          disabled={assignUnavailableReason !== ""}
          disabledReason={assignUnavailableReason || undefined}
          onClick={() => {
            let res = { assigned: 0, gongfaCount: 0 };
            ctx.mutate(() => { res = gongfaFenpei(data, deps); });
            if (res.assigned > 0) {
              toast("已按天资顺序为 " + res.assigned + " 人分配 " + res.gongfaCount + " 部功法。", "success");
              playSfx("confirm");
            } else {
              toast("没有可分配的功法或成员。", "error");
              playSfx("error");
            }
            ctx.refresh();
          }}
        >
          一键分配
        </WxButton>
        <WxButton
          variant="ghost"
          onClick={() => {
            ctx.mutate(() => onekeyCancelGongfa(data, deps));
            toast("已一键取消全部装配。", "info");
            playSfx("cancel");
          }}
        >
          一键取消
        </WxButton>
      </div>

      {pool.length === 0 ? (
        <EmptyState
          title="暂无可修功法"
          description="图腾升级后，符合条件的功法会在这里出现。"
        />
      ) : (
        <div className="wx-cul-split">
          <Section title="功法列表" collapsible={false} className="wx-cul-list" testId="gongfa-list">
            {pool.map((p) => {
              const r = gongfaUpRowFor(deps.config, p.id, p.lv);
              const equipped = (data.gfInfo.objs[String(p.id)]?.num ?? []).some(Boolean);
              return (
                <ListItem
                  key={p.id}
                  avatar={gongfaArtOf(deps.config, p.id)}
                  title={String(r?.name ?? p.id) + "（" + p.lv + "级）"}
                  subtitle={gongfaEffectSummary(r as unknown as Record<string, unknown> | undefined) || undefined}
                  meta={equipped ? <Tag tone="jade">已装备</Tag> : null}
                  selected={p.id === selId}
                  onClick={() => { setSelGong(p.id); setSelSlot(0); playSfx("click"); }}
                />
              );
            })}
          </Section>

          <div className="wx-cul-detail">
            <Card
              title={String(curRow?.name ?? selId)}
              icon={gongfaArtOf(deps.config, selId)}
              extra={<Tag tone="gold">{deltaText(curRow as Record<string, unknown> | undefined)}</Tag>}
            >
              <div className="wx-cul-line">
                <span>容量 {cap} 人，已占 {equippedIds.size} 人。</span>
              </div>

              <div className="wx-cul-slot-row">
                {Array.from({ length: cap }, (_, i) => {
                  const rid = gf?.num[i] || 0;
                  const occ = rid ? getRole1(data, rid) : undefined;
                  return (
                    <Chip
                      key={i}
                      selected={i === slot}
                      onClick={() => { setSelSlot(i); playSfx("click"); }}
                    >
                      槽{i + 1}：{occ ? occ.xing + occ.ming : "空"}
                    </Chip>
                  );
                })}
              </div>
            </Card>

            <Section
              title="安排成员"
              extra={"槽" + (slot + 1)}
              collapsible
              defaultOpen={guideOnMemberStep}
              summary={"点开选人：当前槽位可派 " + memberOptions.length + " 人（需在世且已觉醒印记）"}
            >
              <div className="wx-cul-member-grid" data-guide-id="gongfa-member-select">
                {memberOptions.length === 0 ? (
                  <EmptyState title="暂无可选成员" description="需在世且已觉醒印记的成员方可装配。" />
                ) : (
                  memberOptions.map((m) => (
                    <ListItem
                      key={m.id}
                      avatarRole={m}
                      title={(
                        /* 行本身不再是按钮（原来 onClick 行里又放「装配/撤装」按钮会嵌套 button）：
                           点名做成可点的 44px 按钮，点名字选中成员。 */
                        <button
                          type="button"
                          className="wx-cul-member-name-btn"
                          data-testid={"gongfa-member-" + m.id}
                          onClick={() => { setSelMember(m.id); playSfx("click"); }}
                        >
                          {m.xing + m.ming}
                        </button>
                      )}
                      subtitle={realmTextOf(num(m.jinjie)) + " · 已装 " + equippedCountOf(m.id) + " 部"}
                      meta={starredSet.has(m.id) ? <Tag tone="gold">星标</Tag> : null}
                      selected={m.id === selMember}
                      action={occupantOfSlot === m.id ? (
                        <WxButton
                          size="sm"
                          variant="ghost"
                          onClick={() => doUnequip(m.id)}
                        >
                          撤装
                        </WxButton>
                      ) : (
                        <WxButton
                          size="sm"
                          variant="secondary"
                          onClick={() => doEquip(m.id)}
                        >
                          装配
                        </WxButton>
                      )}
                    />
                  ))
                )}
              </div>
            </Section>

            <Card title="功法精进">
              {nextRow ? (
                <div className="wx-cul-card-rows">
                  <div className="wx-cul-line">
                    <Icon art={iconForResource(need.length >= 2 ? need[0] : 1)} size={18} fallbackGlyph="star" />
                    <span>
                      下一级：{String(nextRow.name)} · {deltaText(nextRow as unknown as Record<string, unknown>)} · 容量 {num(nextRow.num)} · 消耗 {needText(nextRow.need)}
                    </span>
                  </div>
                  <div className="wx-cul-card-actions">
                    <WxButton
                      variant="primary"
                      disabled={!canAfford}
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
                  </div>
                </div>
              ) : (
                <p className="wx-muted">已达最高品级。</p>
              )}
            </Card>
          </div>
        </div>
      )}
    </section>
  );
}

export default GongfaWindow;
