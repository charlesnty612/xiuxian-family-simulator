import { useState } from "react";
import type { ReactElement } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import {
  BAOWU_FOUR_STATS, BAOWU_TYPES, addBaoRole, autoAssignBaowu, baowuGainPreview, baoTypeLabel,
  equippedBaowuOf, equippedIdOf, listBaowuStock, removeBaoRole, roleLianqiPercent, sellBaowu,
  type BaowuStockItem,
} from "../../core/baowu.js";
import { resourceLabel } from "../../core/resourceLabels.js";
import { findFamilyNoBaby, getShowRoleAttInfo } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";
import { beastArt } from "../assets/index.js";
import {
  ArtImg, Avatar, EmptyState, Glyph, Notice, Section, StatGrid, Tag, WxButton,
} from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { confirmAction, toast } from "../feedback/index.js";
import { useUiPrefs } from "../shell/uiPrefs.js";

/** 契约 §3 窗口上下文（照抄进本文件，不从 shell 导入）。 */
export interface BaowuWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
  /** 引导动作收口：动作类步骤完成后通知宿主推进（不命中则 no-op）。 */
  guideAction?: (signal: { windowId: string; eventType?: number; anchors: readonly string[] }) => void;
}

interface Hint {
  text: string;
  error: boolean;
}

const SORT_OPTIONS: Array<{ code: number; label: string }> = [
  { code: 1, label: "天资从高到低" },
  { code: 2, label: "境界从高到低" },
  { code: 3, label: "年龄从小到大" },
  { code: 4, label: "四维总和从高到低" },
];

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function roleNameOf(data: SaveData, id: number): string {
  const r = data.roleInfo1.objs[String(id)];
  if (!r) return "#" + id;
  return (r.xing + r.ming) || ("#" + id);
}

/** 境界名：读 lz_realm 行 name，缺行回落「未知境界」（纯展示口径）。 */
function realmNameOf(config: GameConfig, jinjie: number): string {
  const row = config.row("lz_realm", jinjie) as { name?: unknown } | undefined;
  return row && typeof row.name === "string" && row.name !== "" ? row.name : "未知境界";
}

/** 品阶色档：1–6 品映射 --wx-grade-1..6，越界一律按 1 品（墨灰）处理。 */
export function baowuGradeOf(pin: unknown): number {
  const g = Math.round(numOf(pin));
  return g >= 1 && g <= 6 ? g : 1;
}

/** 选人条一行的视图模型（纯读，供组件与单测共用）。 */
export interface BaowuMemberChip {
  roleId: number;
  name: string;
  realm: string;
  /** 综合战力：展示四维（攻/命/防/速）合计，取自 core 只读展示函数。 */
  power: number;
  starred: boolean;
}

/**
 * 换装四维差值（纯读）：新宝 − 旧宝，只取四维（攻/命/防/速）。
 * 两边都走 core 只读 `baowuGainPreview`（已乘该成员炼器系数），不改任何结算公式。
 */
export function baowuReplaceDeltas(
  data: SaveData,
  deps: { config: GameConfig; rng: unknown },
  newBaoId: number,
  oldBaoId: number,
  roleId: number,
): Array<{ key: string; label: string; value: number }> {
  if (!(roleId > 0)) return [];
  const st = deps as never;
  const next = baowuGainPreview(data, st, newBaoId, roleId);
  const prev = baowuGainPreview(data, st, oldBaoId, roleId);
  const four = new Set<string>(BAOWU_FOUR_STATS);
  const oldMap = new Map(prev.map((p) => [p.key, p.value]));
  return next
    .filter((p) => four.has(p.key))
    .map((p) => ({ key: p.key, label: p.label, value: p.value - (oldMap.get(p.key) ?? 0) }));
}

/** 宝物图键（纯函数）：lz_bao 行无 img 列时回落 baoId 走 beastArt 索引（缺项由 ArtImg 兜底）。 */
export function baowuImgOf(config: GameConfig, baoId: number): string {
  const row = config.row("lz_bao", baoId) as unknown as { img?: unknown } | undefined;
  const img = row?.img;
  return typeof img === "string" && img !== "" ? img : String(baoId);
}

export function baowuArtOf(config: GameConfig, item: { baoId: number }) {
  return beastArt(baowuImgOf(config, item.baoId));
}

/**
 * 宝物窗（装备组）：宝库列表 + 选中成员装备/替换/卸装 + 一键分配 + 出售。
 * 所有写盘包在 ctx.mutate；操作结果统一走 hint 文案（成功/失败都有明确提示）。
 * 纯 Node 下 renderToString 不抛错：无 useEffect、无墙钟、无 DOM API。
 */
export function BaowuWindowView(props: { ctx: BaowuWindowCtx; deps: { config: GameConfig; rng: unknown } }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const st = deps as never;
  const stock = listBaowuStock(data, st);
  const members = findFamilyNoBaby(data);
  const { starredRoleIds } = useUiPrefs();
  const starred = new Set(starredRoleIds);
  const [pickedRoleId, setPickedRoleId] = useState<number>(members[0]?.id ?? 0);
  const [sortCode, setSortCode] = useState<number>(Number(data.sortType.baowufpSort) || 1);
  const [hint, setHint] = useState<Hint>({ text: "", error: false });

  const activeId = members.some((m) => m.id === pickedRoleId) ? pickedRoleId : (members[0]?.id ?? 0);
  const activeMember = activeId > 0 ? data.roleInfo1.objs[String(activeId)] : undefined;
  const activeName = activeId > 0 ? roleNameOf(data, activeId) : "成员";
  const coef = activeId > 0 ? roleLianqiPercent(data, st, activeId) : 100;
  const equipped = activeId > 0 ? equippedBaowuOf(data, st, activeId) : [];
  const inUse = stock.reduce((n, s) => n + s.equipped.length, 0);

  /** 横向选人条：星标置顶，其余保持候选原序（稳定排序）。 */
  const chips: BaowuMemberChip[] = members
    .map((m) => {
      const att = getShowRoleAttInfo(data, st, m.id);
      return {
        roleId: m.id,
        name: roleNameOf(data, m.id),
        realm: realmNameOf(deps.config, numOf(m.jinjie)),
        power: numOf(att.att) + numOf(att.hp) + numOf(att.def) + numOf(att.speed),
        starred: starred.has(m.id),
      };
    })
    .sort((a, b) => (a.starred === b.starred ? 0 : a.starred ? -1 : 1));

  const applyHint = (result: { ok: boolean; text: string }): void => {
    setHint({ text: result.text, error: !result.ok });
    toast(result.text, result.ok ? "success" : "error");
    playSfx(result.ok ? "confirm" : "error");
  };

  const doEquip = (baoId: number): void => {
    if (!(activeId > 0)) { setHint({ text: "请先选择一个成员。", error: true }); return; }
    ctx.mutate(() => {
      applyHint(addBaoRole(data, st, baoId, activeId));
      ctx.refresh();
    });
  };
  /**
   * 一键替换（V2 §2.1）：目标槽位已占时自动「卸旧 → 装新」，免去玩家滑到底部先卸装。
   * 装新失败会把旧宝装回去，保证槽位不悬空。
   */
  const doReplace = (item: BaowuStockItem): void => {
    if (!(activeId > 0)) { setHint({ text: "请先选择一个成员。", error: true }); return; }
    const oldId = equippedIdOf(data, activeId, item.type);
    if (!(oldId > 0)) { doEquip(item.baoId); return; }
    const oldName = equipped.find((e) => e.type === item.type)?.name ?? ("宝物#" + oldId);
    ctx.mutate(() => {
      const rm = removeBaoRole(data, st, oldId, activeId);
      if (!rm.ok) { applyHint(rm); ctx.refresh(); return; }
      const ad = addBaoRole(data, st, item.baoId, activeId);
      if (!ad.ok) {
        const back = addBaoRole(data, st, oldId, activeId);
        applyHint({
          ok: false,
          text: ad.text + (back.ok ? "（已恢复原装备「" + oldName + "」）" : "（原装备未能恢复，请在已装备区重新装备）"),
        });
        ctx.refresh();
        return;
      }
      applyHint({ ok: true, text: "「" + item.name + "」已替换「" + oldName + "」装备给 " + activeName + "。" });
      ctx.refresh();
    });
  };
  const doUnequip = (baoId: number): void => {
    ctx.mutate(() => {
      applyHint(removeBaoRole(data, st, baoId, activeId));
      ctx.refresh();
    });
  };
  const doSell = async (baoId: number, count: number): Promise<void> => {
    const item = stock.find((s) => s.baoId === baoId);
    const gain = item && item.awardType > 0 ? resourceLabel(item.awardType) + "×" + item.awardAmount * count : "无";
    const yes = await confirmAction({
      title: "出售「" + (item?.name ?? "宝物") + "」×" + count + "？",
      body: "将获得 " + gain + "。出售后不可撤销。",
      danger: true,
      confirmLabel: "出售",
      cancelLabel: "取消",
    });
    if (!yes) { playSfx("cancel"); return; }
    ctx.mutate(() => {
      applyHint(sellBaowu(data, st, baoId, count));
      ctx.refresh();
    });
  };
  const doAutoAssign = (): void => {
    ctx.mutate(() => {
      const res = autoAssignBaowu(data, st, sortCode);
      applyHint(res);
      // 组3 第2步是动作步：确实分配成功（ok）才通知宿主推进，失败/无可分配不动引导。
      if (res.ok) ctx.guideAction?.({ windowId: "baowu.baowu", anchors: ["baowu-auto-assign"] });
      ctx.refresh();
    });
  };

  return (
    <section aria-label="宝物" data-testid="baowu-window" className="wx-stack">
      <StatGrid
        columns={3}
        items={[
          { label: "宝库", value: stock.length + " 种" },
          { label: "在装", value: inUse + " 件" },
          { label: "存活成员", value: members.length + " 人" },
        ]}
      />

      <Notice tone="info">神兵与宝甲按成员炼器系数放大四维，灵兽与神火直接加。</Notice>

      {hint.text ? <Notice tone={hint.error ? "error" : "success"}>{hint.text}</Notice> : null}

      <div className="wx-eco-toolbar">
        <label className="wx-eco-sort">
          分配顺序
          <select value={sortCode} onChange={(e) => setSortCode(Number(e.target.value))}>
            {SORT_OPTIONS.map((o) => (<option key={o.code} value={o.code}>{o.label}</option>))}
          </select>
        </label>
        <WxButton
          variant="primary"
          guideId="baowu-auto-assign"
          onClick={doAutoAssign}
          disabled={stock.length === 0 || members.length === 0}
          disabledReason={stock.length === 0 ? "宝库空空如也，没有可分配的宝物" : members.length === 0 ? "族中暂无存活成员可分配" : undefined}
        >
          一键分配
        </WxButton>
      </div>

      <Section title="选择成员" collapsible={false}>
        {members.length === 0 ? (
          <EmptyState title="族中暂无存活成员" description="宝物只能先存入宝库。" />
        ) : (
          <>
            <div className="wx-bao-member-strip" role="group" aria-label="装备目标成员">
              {chips.map((chip) => {
                const role = data.roleInfo1.objs[String(chip.roleId)];
                const on = chip.roleId === activeId;
                return (
                  <button
                    key={chip.roleId}
                    type="button"
                    className={"wx-bao-member" + (on ? " wx-bao-member-active" : "") + (chip.starred ? " wx-bao-member-starred" : "")}
                    aria-pressed={on}
                    data-testid={"baowu-member-" + chip.roleId}
                    onClick={() => { playSfx("click"); setPickedRoleId(chip.roleId); }}
                  >
                    {role ? <Avatar role={role} size={44} alt={chip.name} /> : null}
                    <span className="wx-bao-member-name">
                      {chip.starred ? <Glyph name="star" size={12} className="wx-bao-star" /> : null}
                      {chip.name}
                    </span>
                    <span className="wx-bao-member-realm">{chip.realm}</span>
                    <span className="wx-bao-member-power">战力 {chip.power}</span>
                  </button>
                );
              })}
            </div>
            <p className="wx-muted">炼器系数 {coef}%（仅神兵/宝甲生效）</p>
          </>
        )}
      </Section>

      <Section title="宝库" collapsible={false}>
        {stock.length === 0 ? (
          <EmptyState title="宝库空空如也" description="事件中获得的宝物会先入宝库，再从这里装备或出售。" />
        ) : (
          <div className="wx-stack-sm">
            {stock.map((item) => {
              // roleId<=0 时按基准系数 100 展示原始差异；选中成员后显示乘系数后的实际值。
              const preview = baowuGainPreview(data, st, item.baoId, activeId);
              const oldId = activeId > 0 ? equippedIdOf(data, activeId, item.type) : 0;
              const alreadyOn = oldId === item.baoId;
              const replaceMode = oldId > 0 && !alreadyOn;
              const oldName = replaceMode ? (equipped.find((e) => e.type === item.type)?.name ?? ("宝物#" + oldId)) : "";
              const four = new Set<string>(BAOWU_FOUR_STATS);
              const deltas = replaceMode ? baowuReplaceDeltas(data, deps, item.baoId, oldId, activeId) : [];
              const extras = preview.filter((p) => p.value !== 0 && !(replaceMode && four.has(p.key)));
              const grade = baowuGradeOf(item.pin);
              const equipReason = activeId <= 0
                ? "请先选择成员"
                : alreadyOn
                  ? "该成员已装备此宝物"
                  : item.spare <= 0
                    ? "库存已全部装备"
                    : undefined;
              return (
                <article key={item.baoId} className={"wx-eco-card wx-bao-card wx-bao-grade-" + grade}>
                  <div className="wx-eco-row">
                    <ArtImg art={baowuArtOf(deps.config, item)} alt={item.name} className="wx-eco-row-art" />
                    <div className="wx-eco-card-head-main">
                      <h3 className="wx-eco-card-title wx-bao-name">{item.name}</h3>
                      <p className="wx-eco-card-desc wx-bao-desc">
                        <Tag tone="muted">{item.typeLabel}</Tag>
                        <Tag tone="muted" className="wx-bao-pin">{item.step} 阶 {item.pin} 品</Tag>
                        <span>库存 {item.num} 件 · 在装 {item.equipped.length} · 可分配 {item.spare}</span>
                      </p>
                      <p className="wx-eco-row-sub">
                        {item.awardType > 0 ? "出售每件得 " + resourceLabel(item.awardType) + "×" + item.awardAmount : "不可出售"}
                      </p>
                    </div>
                  </div>
                  <div className="wx-bao-gains">
                    <span className="wx-bao-gains-label">
                      {activeId <= 0
                        ? "基准（未选成员）："
                        : replaceMode
                          ? "替换「" + oldName + "」后："
                          : "对 " + activeName + "："}
                    </span>
                    {replaceMode
                      ? deltas.map((d) => (
                        <span
                          key={d.key}
                          className={"wx-bao-gain " + (d.value > 0 ? "wx-bao-gain-up" : d.value < 0 ? "wx-bao-gain-down" : "wx-bao-gain-flat")}
                        >
                          {d.label} {d.value > 0 ? "+" + d.value + " ↑" : d.value < 0 ? d.value + " ↓" : "±0"}
                        </span>
                      ))
                      : null}
                    {extras.map((p) => (
                      <span
                        key={p.key}
                        className={"wx-bao-gain " + (p.value > 0 ? "wx-bao-gain-up" : p.value < 0 ? "wx-bao-gain-down" : "wx-bao-gain-flat")}
                      >
                        {p.label} {p.value > 0 ? "+" + p.value : p.value}
                      </span>
                    ))}
                    {!replaceMode && extras.length === 0 ? <span className="wx-bao-gain wx-bao-gain-flat">无属性加成</span> : null}
                  </div>
                  <div className="wx-eco-row-actions">
                    <WxButton
                      size="sm"
                      variant="secondary"
                      onClick={() => (replaceMode ? doReplace(item) : doEquip(item.baoId))}
                      disabled={equipReason !== undefined}
                      disabledReason={equipReason}
                    >
                      {replaceMode ? "替换装备" : alreadyOn ? "已装备" : "装备给" + activeName}
                    </WxButton>
                    <WxButton variant="danger" size="sm" onClick={() => { void doSell(item.baoId, 1); }} disabled={item.num <= 0} disabledReason={item.num <= 0 ? "库存已空" : undefined}>
                      出售 1 件
                    </WxButton>
                    <WxButton variant="danger" size="sm" onClick={() => { void doSell(item.baoId, item.num); }} disabled={item.num <= 0} disabledReason={item.num <= 0 ? "库存已空" : undefined}>
                      出售全部（{item.num} 件）
                    </WxButton>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </Section>

      <Section title={"已装备（" + (activeMember ? roleNameOf(data, activeId) : "未选成员") + "）"} collapsible={false}>
        {activeId <= 0 ? (
          <p className="wx-muted">选择成员后在此查看并卸装。</p>
        ) : (
          <div className="wx-stack-sm">
            {BAOWU_TYPES.map((type) => {
              const got = equipped.find((e) => e.type === type);
              return (
                <div key={type} className="wx-eco-row">
                  <span className="wx-eco-row-main">{baoTypeLabel(type)}：{got ? got.name : "空"}</span>
                  {got ? <WxButton size="sm" variant="ghost" onClick={() => doUnequip(got.baoId)}>卸装</WxButton> : null}
                </div>
              );
            })}
            {equipped.length === 0 ? <p className="wx-muted">该成员尚未装备任何宝物。</p> : null}
          </div>
        )}
      </Section>
    </section>
  );
}

export default BaowuWindowView;
