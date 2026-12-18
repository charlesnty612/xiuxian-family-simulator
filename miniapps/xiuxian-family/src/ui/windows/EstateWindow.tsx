import { useState } from "react";
import type { ReactElement } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import {
  assignEstateRole, clearEstateAssignments, estateAddOf, estateCandidates, estateHintFor, estateUnlockNeed,
  initEstateRoleset, listEstates, removeEstateRole, unlockEstateSlot,
  type EstateDeps, type EstateHint,
} from "../../core/estate.js";
import { getRole1 } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";
import { estateArt } from "../assets/index.js";
import {
  ArtImg, Drawer, EmptyState, Glyph, ListItem, Notice, ScrollRegion, StatGrid, Tag, WxButton, formatNumber,
} from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import { useUiPrefs } from "../shell/uiPrefs.js";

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

/** 境界名：读 lz_realm 行 name，缺行回落「未知境界」（纯展示口径）。 */
function realmNameOf(config: GameConfig, jinjie: number): string {
  const row = config.row("lz_realm", jinjie) as { name?: unknown } | undefined;
  return row && typeof row.name === "string" && row.name !== "" ? row.name : "未知境界";
}

/** 选人浮层一行的视图模型（纯读，供组件与单测共用）。 */
export interface EstatePickerRow {
  roleId: number;
  name: string;
  realm: string;
  /** 成员境界 estate_add 百分比（core 只读函数 estateAddOf 口径）。 */
  add: number;
  /** 本岗视角的预计月增灵石（本人入岗/换上岗后的边际月入差，预览口径，不写盘）。 */
  monthlyDelta: number;
  starred: boolean;
}

export interface EstatePickerOptions {
  /** 产业单产（listEstates.output，core 只读视图）。 */
  output: number;
  /** 产业份数（listEstates.count，core 只读视图）。 */
  count: number;
  /** 现任在岗者的 estate_add（空位为 0）；换人预览时按差额估算。 */
  occupantAdd: number;
  starred: ReadonlySet<number>;
}

/**
 * 选人浮层候选行：星标置顶；其余按预计月增灵石降序（稳定序保持候选建档序）。
 * 加成百分比只取自 core 只读函数 `estateAddOf`；月增灵石预估沿用 `listEstates.income`
 * 同一单项公式（output×count×(1+add/100)）的边际差：output×count×(add−occupantAdd)/100，
 * 不新增、不改写任何结算公式。
 */
export function estatePickerRows(
  data: SaveData,
  deps: EstateDeps,
  candidates: readonly number[],
  opts: EstatePickerOptions,
): EstatePickerRow[] {
  const rows = candidates.map((roleId) => {
    const role = getRole1(data, roleId);
    const add = estateAddOf(data, deps, roleId);
    return {
      roleId,
      name: role ? role.xing + role.ming : ("#" + roleId),
      realm: role ? realmNameOf(deps.config, Number(role.jinjie) || 0) : "未知境界",
      add,
      monthlyDelta: Math.round((opts.output * opts.count * (add - opts.occupantAdd)) / 100),
      starred: opts.starred.has(roleId),
    };
  });
  rows.sort((a, b) => {
    if (a.starred !== b.starred) return a.starred ? -1 : 1;
    return b.monthlyDelta - a.monthlyDelta;
  });
  return rows;
}

export function EstateWindowView(props: { ctx: EconomyWindowCtx; deps: { config: GameConfig; rng: unknown } }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const st = deps as never;
  const prefs = useUiPrefs();
  const [hint, setHint] = useState<EstateHint>({ text: "", isError: false });
  const [picker, setPicker] = useState<{ estateId: number; slot: number } | null>(null);
  const applyResult = (result: ReturnType<typeof assignEstateRole>, kind: Parameters<typeof estateHintFor>[1]) => {
    const h = estateHintFor(result as never, kind);
    setHint(h);
    if (h.text) {
      toast(h.text, h.isError ? "error" : "success");
      playSfx(h.isError ? "error" : "confirm");
    }
  };
  const estates = listEstates(data, deps as never);
  const built = estates.filter((e) => e.count > 0);
  const unbuilt = estates.filter((e) => e.count <= 0);
  const candidates = estateCandidates(data);
  const occupied = estates.reduce((n, e) => n + e.lock.filter((v) => v > 0).length, 0);
  const totalSlots = estates.reduce((n, e) => n + e.lock.length, 0);
  const nameOf = (id: number): string => {
    const r = getRole1(data, id);
    return r ? r.xing + r.ming : ("#" + id);
  };

  /* 选人浮层：当前打开的产业岗与候选行（按预计月增灵石降序、星标置顶）。 */
  const pickerEstate = picker ? estates.find((e) => e.id === picker.estateId) : undefined;
  const pickerOccupant = pickerEstate && picker ? pickerEstate.lock[picker.slot] ?? 0 : 0;
  const pickerOccupantAdd = pickerOccupant > 0 ? estateAddOf(data, deps, pickerOccupant) : 0;
  const pickerRows = pickerEstate
    ? estatePickerRows(data, deps, candidates, {
        output: pickerEstate.output,
        count: pickerEstate.count,
        occupantAdd: pickerOccupantAdd,
        starred: new Set(prefs.starredRoleIds),
      })
    : [];
  const pickerTitle = pickerEstate
    ? `${pickerOccupant > 0 ? "换人" : "派人"}到「${pickerEstate.name}」岗${(picker?.slot ?? 0) + 1}`
    : "选择成员";

  const doAssign = (roleId: number) => {
    if (!picker) return;
    const target = picker;
    ctx.mutate(() => {
      applyResult(assignEstateRole(data, st, target.estateId, target.slot, roleId), "assign");
    });
    setPicker(null);
    ctx.refresh();
  };

  return (
    <section aria-label="产业" data-testid="estate-window" className="wx-stack">
      <StatGrid
        columns={3}
        items={[
          { label: "家族月收入", value: formatNumber(data.base.goldAdd) + " 灵石/月", tone: "gold" },
          { label: "在岗岗位", value: occupied + " / " + totalSlots },
          { label: "可派候选", value: candidates.length + " 人" },
        ]}
      />

      {hint.text ? (
        <Notice tone={hint.isError ? "error" : "success"}>{hint.text}</Notice>
      ) : null}

      <div className="wx-eco-toolbar wx-eco-toolbar-split">
        <WxButton variant="ghost" onClick={() => ctx.mutate(() => { applyResult(clearEstateAssignments(data, st), "clear"); ctx.refresh(); })}>一键取消安排</WxButton>
        <WxButton variant="primary" onClick={() => ctx.mutate(() => { applyResult(initEstateRoleset(data, st), "auto"); ctx.refresh(); })}>一键最优安排</WxButton>
      </div>

      {estates.length === 0 ? (
        <EmptyState title="尚未建置任何产业行" description="推进家族事件获得产业场所后，可在此派人经营、扩建岗位。" />
      ) : (
        <ScrollRegion testId="estate-scroll">
          {built.length > 0 ? (
            <div className="wx-eco-grid">
              {built.map((e) => {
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
                        <p className="wx-eco-card-desc">单产 {e.output} 灵石 · 境界加成 +{e.add}% · 月入约 {e.income} 灵石</p>
                      </div>
                    </div>
                    <ol className="wx-eco-slot-list">
                      {e.lock.map((v, slot) => {
                        const occupant = v > 0 ? nameOf(v) : slotLabel(v);
                        const need = estateUnlockNeed(deps as never, e.id, slot);
                        const needText = need[0] === 2 ? "仙晶" : need[0] === 1 ? "灵石" : "免费";
                        return (
                          <li key={slot} className="wx-eco-slot">
                            {/* 标签与动作拆成两个 flex 项：窄屏按钮换行也不压住「未解锁」文字 */}
                            <span className="wx-eco-slot-label">岗{slot + 1}：{occupant}</span>
                            {v === -1 ? (
                              <span className="wx-eco-slot-action">
                                <WxButton
                                  size="sm"
                                  disabled={e.count <= 0}
                                  disabledReason={e.count <= 0 ? "该产业尚未建成，先保证有产出再扩建岗位" : undefined}
                                  onClick={() => ctx.mutate(() => { applyResult(unlockEstateSlot(data, st, e.id, slot), "unlock"); ctx.refresh(); })}
                                >
                                  扩建（{needText} {need[1] > 0 ? need[1] : ""}）
                                </WxButton>
                              </span>
                            ) : null}
                            {v === 0 ? (
                              <span className="wx-eco-slot-action">
                                {candidates.length === 0 ? (
                                  <span className="wx-muted">（暂无可派成员）</span>
                                ) : (
                                  <WxButton
                                    size="sm"
                                    className="wx-est-pick-btn"
                                    disabled={e.count <= 0}
                                    disabledReason={e.count <= 0 ? "该产业尚未建成，先保证有产出再派人" : undefined}
                                    onClick={() => setPicker({ estateId: e.id, slot })}
                                  >
                                    派人
                                  </WxButton>
                                )}
                              </span>
                            ) : null}
                            {v > 0 ? (
                              <span className="wx-eco-slot-action">
                                <WxButton size="sm" variant="ghost" onClick={() => ctx.mutate(() => { applyResult(removeEstateRole(data, st, e.id, slot), "remove"); ctx.refresh(); })}>撤下</WxButton>
                                <WxButton size="sm" className="wx-est-pick-btn" onClick={() => setPicker({ estateId: e.id, slot })}>换人</WxButton>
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
          ) : null}
          {unbuilt.length > 0 ? (
            <section className="wx-eco-unbuilt" data-testid="estate-unbuilt-group" aria-label="未建成产业">
              <div className="wx-eco-unbuilt-head">
                <h3 className="wx-eco-unbuilt-title">未建成产业</h3>
                <span className="wx-eco-unbuilt-count">{unbuilt.length + " 座 · 随家族发展陆续开启"}</span>
              </div>
              <ul className="wx-eco-unbuilt-list">
                {unbuilt.map((e) => (
                  <li key={e.id} className="wx-eco-unbuilt-row" data-testid={"estate-card-" + e.id}>
                    <ArtImg art={estateArt(estateImgOf(deps, e.id))} alt={e.name} className="wx-eco-unbuilt-art" />
                    {/* 未建成行 count 恒为 0，去掉冗余的座数计数让长名一行放得下；已建成岗位卡口径保持不变。 */}
                    <span className="wx-eco-unbuilt-name">{e.name}（品阶 {e.grade}）</span>
                    <span className="wx-eco-unbuilt-tag" data-testid={"estate-unbuilt-" + e.id}><Tag tone="muted">未建成</Tag></span>
                    <span className="wx-eco-unbuilt-desc">单产 {e.output} 灵石</span>
                  </li>
                ))}
              </ul>
              <p className="wx-eco-unbuilt-note">该产业尚未建成：家族发展到一定阶段会遇到产业机缘，获得场所后即可派人经营、扩建岗位；建成后仍可能在家族事件中获得更多场所。</p>
            </section>
          ) : null}
        </ScrollRegion>
      )}

      <Drawer
        open={picker !== null}
        title={pickerTitle}
        onClose={() => setPicker(null)}
        className="wx-est-picker"
        testId="estate-picker"
      >
        {pickerRows.length === 0 ? (
          <EmptyState title="暂无可派成员" description="需在世且已觉醒印记、尚未在岗的族人方可派人经营。" />
        ) : (
          <div className="wx-est-picker-list">
            {pickerRows.map((row) => {
              const role = getRole1(data, row.roleId);
              const down = row.monthlyDelta < 0;
              const deltaText = (row.monthlyDelta >= 0 ? "+" : "−") + formatNumber(Math.abs(row.monthlyDelta)) + " 灵石/月";
              return (
                <ListItem
                  key={row.roleId}
                  avatarRole={role ?? undefined}
                  title={
                    <>
                      {row.starred ? <Glyph name="star" size={14} className="wx-est-star" /> : null}
                      {row.name}
                    </>
                  }
                  meta={<Tag tone="jade">{row.realm}</Tag>}
                  value={<span className={"wx-est-picker-delta" + (down ? " wx-est-picker-delta-down" : " wx-est-picker-delta-up")}>{deltaText}</span>}
                  valueHint={"境界加成 +" + row.add + "%"}
                  className="wx-est-picker-row"
                  testId={"estate-picker-row-" + row.roleId}
                  onClick={() => doAssign(row.roleId)}
                />
              );
            })}
          </div>
        )}
      </Drawer>
    </section>
  );
}

export default EstateWindowView;
