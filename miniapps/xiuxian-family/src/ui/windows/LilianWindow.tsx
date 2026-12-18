/**
 * 历练窗（lilian.panel）：24 个历练地、派遣、在途天数与归来结算。
 *
 * 原文依据（W L i l i a n 系列，只读 modules/）：
 * - `WLilian.load`：sw1 列表 + `top/guanbi`；`lay/btn_2`（一键开始 keyStart）、`lay/btn_4/btn_3`（一键安排 keyPut）；
 * - `WLilian.bindInfo`：每行显示 name / 天数（40 号串）/ 境界（lz_realm grade+name）/ 可派人数（9 号串 number1~number2）/
 *   des；`btn_2`（派队）active=!finish，点后 `finish=1, days=lz_lilian.day` 并给成员写 `llid`；
 *   `btn_3`（结算）active=0==days&&finish，点后 `finish=0` 并开 `WLilian2` 结算窗；
 * - `WLilian.pohuiPage`：**关窗时把未出发（finish==0）队伍的 pos 清空**——这是原作的口径，
 *   不是「召回」按钮；`WLilian` 全模块（含 WLilian1/2）都没有中途召回的入口（见回传 §6.2 表）。
 * - `WLilian1.bindTips`：候选列表用成员头像（showPren/showRenBg）+ 姓名/境界/灵根/辈分/年龄/天资/暗疾。
 * - `WLilian2.showWLilian2`：逐人 `add_flair`、掷宝数、掉宝入仓、写生平 sp2。
 *
 * 本地口径（沿用 core/lilian.ts 文件头登记）：一窗合并原作的列表/选人/结算三屏；
 * 候选改为行内勾选（同一筛选口径），结算结果在窗内提示 + toast。
 *
 * V2 §2.4 爽点化（只动 UI/交互层，结算与存档口径不变）：
 * - 候选 Chip 补齐境界名 + 综合战力（展示四维攻/命/防/速合计，取自 core 只读展示函数）；
 * - 「推荐阵容」一键勾选满足门槛、战力最高的至多 LILIAN_MAX_MEMBERS 人；
 * - 勾选态提升到模块级缓存（会话内关窗再开仍保留，不写存档；派遣成功后清除该行缓存）；
 * - 星标族人置顶并带金色描边；不可派者沿用 dispatchBlockReason 给出可读原因。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import type { ConfigRow } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SettlementDeps } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";
import { getRole1 } from "../../core/settlement.js";
import {
  LILIAN_MAX_MEMBERS, activeRuns, dispatchBlockReason, dispatchLilian, ensureLilianState,
  dispatchRecommendedBatchLilian, lilianBatchSkipText, lilianCandidates, lilianGateText, lilianList,
  lilianResourceReward, lilianPower, planBatchLilian, recommendedLilianLineup, returnedRuns, settleAndRedispatchLilian,
  settleLilian, type LilianRun,
} from "../../core/lilian.js";
import { playSfx } from "../audio/index.js";
import {
  Avatar, Card, Chip, EmptyState, Notice, ScrollRegion, StatGrid, Tag, WxButton,
} from "../components/index.js";
import { toast } from "../feedback/index.js";
import { useUiPrefs } from "../shell/uiPrefs.js";

export interface WindowCtxLike {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/** 本窗的随机只用于「归来掉落」，与其它窗一致的确定性种子口径。 */
function makeDeps(): SettlementDeps {
  return { config: defaultGameConfig, rng: createSeededRandom(20261213) };
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function nameOf(data: SaveData, id: number): string {
  const r = getRole1(data, id);
  if (!r) return "#" + id;
  return (String(r.xing ?? "") + String(r.ming ?? "")) || "#" + id;
}

/** 成员头像入参（原作 WLilian1 的 showPren；胚胎不可能出现在候选里）。 */
function avatarOf(data: SaveData, id: number): { id: number; sex: number; age: number; zhuyan: number; embryonic: number } {
  const r = getRole1(data, id);
  return {
    id,
    sex: Number(r?.sex ?? 1),
    age: Number(r?.age ?? 0),
    zhuyan: Number(r?.zhuyan ?? 0),
    embryonic: Number(r?.embryonic ?? 0),
  };
}

/** 模块级勾选缓存：历练 id → 已勾选成员 id（会话内保留，不写存档；派遣成功后清除该行）。 */
const pickCache = new Map<number, number[]>();

/** 重置存档时清理历练勾选缓存，避免跨档残留。 */
export function clearLilianPickCache(): void {
  pickCache.clear();
}

function readCachedPicks(): Record<number, number[]> {
  const out: Record<number, number[]> = {};
  for (const [k, v] of pickCache) out[k] = [...v];
  return out;
}

export interface LilianRowView {
  row: ConfigRow;
  id: number;
  name: string;
  gateText: string;
  days: number;
  flair: number;
  baoLow: number;
  baoHigh: number;
  desc: string;
  run: LilianRun | null;
  members: number[];
  returned: boolean;
}

/** 24 个历练地的视图模型（纯函数，窗口与单测共用）。 */
export function lilianView(data: SaveData, config = defaultGameConfig): LilianRowView[] {
  const st = ensureLilianState(data);
  return lilianList(config).map((row) => {
    const id = Number(row.id);
    const run = st.objs[String(id)] ?? null;
    const members = run ? run.pos.filter((x) => x > 0) : [];
    return {
      row,
      id,
      name: String(row.name ?? ""),
      gateText: lilianGateText(row),
      days: run ? run.days : Number(row.day ?? 0),
      flair: Number(row.add_flair ?? 0),
      baoLow: Number(row.award_bao_num1 ?? 0),
      baoHigh: Number(row.award_bao_num2 ?? 0),
      desc: String(row.des ?? ""),
      run,
      members,
      returned: !!run && run.days <= 0 && run.finish === 0,
    };
  });
}

/** 派遣按钮文案（与战斗窗发起路径一致：动作 + 人数）。 */
export function lilianDispatchLabel(picked: number): string {
  return picked > 0 ? "派遣（" + picked + " 人）" : "派遣";
}

export type LilianListFilter = "all" | "idle" | "active" | "returned";

/** 历练地列表筛选（纯函数）：可派遣＝未在途（含已归来待结算可重新安排）；在途＝天数>0；待结算＝已归来未结算。 */
export function filterLilianRows<T extends { run: { days: number } | null; returned: boolean }>(
  rows: readonly T[], filter: LilianListFilter,
): T[] {
  if (filter === "idle") return rows.filter((r) => !r.run || r.run.days <= 0);
  if (filter === "active") return rows.filter((r) => !!r.run && r.run.days > 0);
  if (filter === "returned") return rows.filter((r) => r.returned);
  return [...rows];
}

/** 候选成员的展示信息：境界名 + 综合战力（四维合计）+ 单人不可派原因（沿用 core 校验）。 */
interface CandidateInfo {
  realmName: string;
  power: number;
  block: string | null;
}

export function LilianWindowView({ ctx, deps }: { ctx: WindowCtxLike; deps?: SettlementDeps }): ReactElement {
  const activeDeps = deps ?? makeDeps();
  const config = activeDeps.config;
  const { data } = ctx;
  const [selected, setSelected] = useState<Record<number, number[]>>(readCachedPicks);
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);
  /** 手风琴：同一时刻只展开一个历练地的选人区（默认全收起，避免 24×40 候选把窗口撑到 60k 像素）。 */
  const [openId, setOpenId] = useState<number | null>(null);
  /** 列表筛选：全部 / 可派遣 / 在途 / 待结算（24 个历练地默认太长，按状态筛）。 */
  const [listFilter, setListFilter] = useState<LilianListFilter>("all");
  const say = (text: string, isBad = false) => { setMsg(text); setBad(isBad); };
  const { starredRoleIds } = useUiPrefs();
  const starred = new Set(starredRoleIds);

  const rows = lilianView(data, config);
  const active = activeRuns(data).length;
  const waiting = returnedRuns(data).length;
  // 批量预览（纯读、不耗 RNG）：「一键派满」与「结算并再派」各自将派几地几人、跳过几地。
  const planNow = planBatchLilian(data, activeDeps);
  const planAfterSettle = waiting > 0
    ? planBatchLilian(data, activeDeps, { assumeSettledReturned: true })
    : planNow;
  const batchPreviewLine = (prefix: string, plan: typeof planNow): string =>
    prefix + "：" + (plan.dispatch.length > 0
      ? "可派 " + plan.dispatch.length + " 地，将派 " + plan.memberTotal + " 人"
      : "暂无可派地点，将派 0 人")
    + (plan.skipped.length > 0
      ? "；跳过 " + plan.skipped.length + " 地（" + lilianBatchSkipText(plan.skipped) + "）"
      : "") + "。";
  const dispatchDisabledReason = planNow.dispatch.length === 0
    ? "暂无可一键派满的历练地" + (planNow.skipped.length > 0 ? "：" + lilianBatchSkipText(planNow.skipped) : "") + "。"
    : undefined;

  /** 写状态并同步模块级缓存（空名单不落缓存）。 */
  const commit = (next: Record<number, number[]>) => {
    setSelected(next);
    pickCache.clear();
    for (const [k, v] of Object.entries(next)) {
      if (v.length > 0) pickCache.set(Number(k), [...v]);
    }
  };

  const toggle = (lilianId: number, roleId: number) => {
    playSfx("click");
    const cur = selected[lilianId] ?? [];
    const has = cur.includes(roleId);
    const next = has ? cur.filter((x) => x !== roleId) : (cur.length >= LILIAN_MAX_MEMBERS ? cur : [...cur, roleId]);
    commit({ ...selected, [lilianId]: next });
  };

  const doDispatch = (lilianId: number) => {
    playSfx("click");
    const ids = selected[lilianId] ?? [];
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = dispatchLilian(data, config, lilianId, ids);
      text = res.text;
      ok = res.ok;
    });
    if (ok) {
      const rest = { ...selected };
      delete rest[lilianId];
      commit(rest);
    }
    say(text, !ok);
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "confirm" : "error");
  };

  const doSettle = (lilianId: number) => {
    playSfx("click");
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = settleLilian(data, activeDeps, lilianId);
      text = res.text;
      ok = res.ok;
    });
    say(text, !ok);
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "award" : "error");
  };

  /** 一键按推荐阵容派满所有可派遣地（与逐地手动推荐+派遣等价）。 */
  const doBatchDispatch = () => {
    playSfx("click");
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = dispatchRecommendedBatchLilian(data, activeDeps);
      text = res.text;
      ok = res.ok;
    });
    if (ok) commit({});
    say(text, !ok);
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "confirm" : "error");
  };

  /** 归来一键：全部结算并按推荐阵容再派空出的地点。 */
  const doSettleRedispatch = () => {
    playSfx("click");
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = settleAndRedispatchLilian(data, activeDeps);
      text = res.text;
      ok = res.ok;
    });
    if (ok) commit({});
    say(text, !ok);
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "award" : "error");
  };

  return (
    <section aria-label="历练" data-testid="lilian-panel" className="wx-bat-window">
      <StatGrid
        columns={3}
        items={[
          { label: "在途队伍", value: active + " 支" },
          { label: "待归来结算", value: waiting + " 支" },
          { label: "每队人数上限", value: LILIAN_MAX_MEMBERS + " 人" },
        ]}
      />
      <p className="wx-bat-lead">历练派遣：天数每天递减，归零后归来结算；队伍出发后不能中途召回。每次归来都会带回灵石、仙晶、推演点与神源（按历练地门槛与队伍人数计算）。</p>
      {msg ? (
        <Notice tone={bad ? "error" : "success"} testId="lilian-msg">{msg}</Notice>
      ) : null}

      <div className="wx-bat-stack-sm" data-testid="lilian-batch">
        {waiting > 0 ? (
          <p className="wx-bat-lead" data-testid="lilian-batch-preview">
            {batchPreviewLine("结算并再派预览（结算 " + waiting + " 支后）", planAfterSettle)}
          </p>
        ) : null}
        <p className="wx-bat-lead" data-testid="lilian-batch-preview-dispatch">
          {batchPreviewLine("一键派满预览", planNow)}
        </p>
        <div className="wx-bat-actions">
          <WxButton
            variant={waiting > 0 ? "primary" : "secondary"}
            testId="lilian-batch-settle-redispatch"
            onClick={doSettleRedispatch}
            disabled={waiting === 0}
            disabledReason={waiting === 0 ? "暂无归来待结算的队伍。" : undefined}
          >
            {"结算并再派（" + waiting + " 支）"}
          </WxButton>
          <WxButton
            variant={waiting > 0 ? "secondary" : "primary"}
            testId="lilian-batch-dispatch"
            onClick={doBatchDispatch}
            disabled={planNow.dispatch.length === 0}
            disabledReason={dispatchDisabledReason}
          >
            {planNow.dispatch.length > 0
              ? "一键派满（" + planNow.dispatch.length + " 地 · " + planNow.memberTotal + " 人）"
              : "一键派满"}
          </WxButton>
        </div>
      </div>

      {(() => {
        const returnedRows = rows.filter((r) => r.returned);
        const activeRows = rows.filter((r) => r.run && r.run.days > 0);
        if (returnedRows.length === 0 && activeRows.length === 0) return null;
        return (
          <div className="wx-stack-sm" data-testid="lilian-summary">
            {returnedRows.length > 0 ? (
              <div className="wx-bat-stack-sm" data-testid="lilian-returned">
                {returnedRows.map((v) => (
                  <div key={v.id} className="wx-bat-row-head" data-testid={"lilian-returned-row-" + v.id}>
                    <Tag tone="gold">{v.name}</Tag>
                    <span className="wx-muted">{v.members.length + " 人 · 天资 +" + v.flair + " · 宝物 " + v.baoLow + "~" + v.baoHigh + " 件 · 灵石 +" + lilianResourceReward(v.row, v.members.length).gold + " / 仙晶 +" + lilianResourceReward(v.row, v.members.length).diamond + " / 推演点 +" + lilianResourceReward(v.row, v.members.length).tuiyan + " / 神源 +" + lilianResourceReward(v.row, v.members.length).shenyuan}</span>
                    <WxButton size="sm" variant="primary" testId={"lilian-quick-settle-" + v.id} onClick={() => doSettle(v.id)}>
                      {"归来结算"}
                    </WxButton>
                  </div>
                ))}
              </div>
            ) : null}
            {activeRows.length > 0 ? (
              <p className="wx-muted" data-testid="lilian-active-line">
                {"在途：" + activeRows.map((v) => v.name + "（剩 " + (v.run?.days ?? 0) + " 天）").join("、")}
              </p>
            ) : null}
          </div>
        );
      })()}

      <div className="wx-bat-actions" role="group" aria-label="历练地筛选" data-testid="lilian-filter">
        {(["all", "idle", "active", "returned"] as const).map((k) => (
          <Chip
            key={k}
            selected={listFilter === k}
            testId={"lilian-filter-" + k}
            onClick={() => {
              playSfx("click");
              setListFilter(k);
            }}
          >
            {k === "all" ? "全部" : k === "idle" ? "可派遣" : k === "active" ? "在途" : "待结算"}
          </Chip>
        ))}
      </div>

      <ScrollRegion className="wx-bat-stack" testId="lilian-scroll">
        {filterLilianRows(rows, listFilter).length === 0 ? (
          <EmptyState text="当前筛选下没有对应的历练地。" />
        ) : null}
        {filterLilianRows(rows, listFilter).map((v) => {
          const cands = v.run && v.run.days > 0 ? [] : lilianCandidates(data, v.id);
          const candSet = new Set(cands);
          const picked = (selected[v.id] ?? []).filter((id) => candSet.has(id));
          const reason = v.run && v.run.days > 0
            ? null
            : dispatchBlockReason(data, config, v.id, picked);

          const isOpen = openId === v.id;
          // 候选展示信息：境界名 + 四维合计战力 + 单人不可派原因（只读 core 口径）；收起时不计算。
          const infoMap = !isOpen ? new Map<number, CandidateInfo>() : new Map<number, CandidateInfo>(cands.map((id) => {
            const r = getRole1(data, id);
            const realmRow = config.row<ConfigRow>("lz_realm", num(r?.jinjie));
            const realmName = realmRow ? String(realmRow.name ?? "未知境界") : "未知境界";
            const power = lilianPower(data, activeDeps, id);
            const block = dispatchBlockReason(data, config, v.id, [id]);
            return [id, { realmName, power, block }] as const;
          }));

          // 排序：星标置顶，其余按战力降序；收起时不排序。
          const sorted = !isOpen ? [] : [...cands].sort((a, b) => {
            const sa = starred.has(a) ? 1 : 0;
            const sb = starred.has(b) ? 1 : 0;
            if (sa !== sb) return sb - sa;
            return (infoMap.get(b)?.power ?? 0) - (infoMap.get(a)?.power ?? 0);
          });

          const recommend = (lilianId: number) => {
            playSfx("click");
            const next = recommendedLilianLineup(data, activeDeps, lilianId);
            commit({ ...selected, [lilianId]: next });
            if (next.length === 0) {
              say("暂无人满足该历练地的境界门槛。", true);
              toast("暂无人满足该历练地的境界门槛。", "error");
              playSfx("error");
            } else {
              const top = lilianPower(data, activeDeps, next[0]);
              const text = "已按战力勾选 " + next.length + " 人（最高战力 " + top + "）。";
              say(text);
              toast(text, "success");
              playSfx("confirm");
            }
          };

          return (
            <Card
              key={v.id}
              testId={"lilian-row-" + v.id}
              title={v.name}
              extra={(
                <div className="wx-bat-row-head">
                  <Tag tone="gold">{"门槛 " + v.gateText}</Tag>
                  <Tag tone="jade">{"天数 " + v.days}</Tag>
                </div>
              )}
            >
              <div className="wx-bat-stack-sm">
                <div className="wx-bat-row-head">
                  <Tag>{"天资 +" + v.flair}</Tag>
                  <Tag>{"宝物 " + v.baoLow + "~" + v.baoHigh + " 件"}</Tag>
                </div>
                {v.desc ? <p className="wx-bat-lead">{v.desc}</p> : null}

                {v.run && v.run.days > 0 ? (
                  <p className="wx-bat-lead">
                    {"在途：" + v.members.map((id) => nameOf(data, id)).join("、") + "，还剩 " + v.run.days + " 天（出发后不能中途召回，归来后自动结算）"}
                  </p>
                ) : null}

                {v.returned ? (
                  <div className="wx-bat-stack-sm">
                    <p className="wx-bat-lead">
                      {"归来：" + v.members.map((id) => nameOf(data, id)).join("、") + "（先结算，结算后可再派）"}
                    </p>
                    <div className="wx-bat-actions">
                      <WxButton variant="primary" testId={"lilian-settle-" + v.id} onClick={() => doSettle(v.id)}>
                        {"归来结算（" + v.members.length + " 人）"}
                      </WxButton>
                    </div>
                  </div>
                ) : null}

                {(!v.run || v.run.days <= 0) && !v.returned ? (
                  <div className="wx-bat-stack-sm">
                    {cands.length === 0 ? (
                      <EmptyState text="暂无可派成员（境界不足或都在途中）。" />
                    ) : (
                      <div className="wx-bat-actions">
                        <WxButton
                          variant={isOpen ? "ghost" : "secondary"}
                          testId={"lilian-expand-" + v.id}
                          onClick={() => {
                            playSfx("click");
                            setOpenId(isOpen ? null : v.id);
                          }}
                        >
                          {isOpen ? "收起选人" : (picked.length > 0 ? "选人（已选 " + picked.length + " 人）" : "选人")}
                        </WxButton>
                      </div>
                    )}
                    {cands.length > 0 && isOpen ? (
                      <>
                        <p className="wx-bat-lead">{"可选成员（点选，最多 " + LILIAN_MAX_MEMBERS + " 人；星标族人置顶，按战力排序）："}</p>
                        <div className="wx-bat-pick-list wx-lil-pick-list">
                        {sorted.slice(0, 40).map((id) => {
                          const on = picked.includes(id);
                          const info = infoMap.get(id);
                          const blocked = !!info?.block;
                          const isStar = starred.has(id);
                          const chipCls = [
                            "wx-lil-chip",
                            isStar ? "wx-lil-starred" : "",
                            blocked ? "wx-lil-blocked" : "",
                          ].filter(Boolean).join(" ");
                          return (
                            <Chip
                              key={id}
                              selected={on}
                              disabled={blocked}
                              testId={"lilian-pick-" + id}
                              onClick={() => toggle(v.id, id)}
                              className={chipCls}
                            >
                              <span className="wx-lil-chip-inner">
                                <Avatar role={avatarOf(data, id)} size={28} />
                                <span className="wx-lil-chip-main">
                                  <span className="wx-lil-chip-name">{nameOf(data, id)}</span>
                                  <span className="wx-lil-chip-meta">
                                    <span className="wx-lil-realm">{info?.realmName ?? "未知境界"}</span>
                                    <span className="wx-lil-power">{"战力 " + (info?.power ?? 0)}</span>
                                  </span>
                                  {blocked ? <span className="wx-lil-reason">{info?.block}</span> : null}
                                </span>
                              </span>
                            </Chip>
                          );
                        })}
                        </div>
                        <div className="wx-bat-actions">
                          <WxButton variant="ghost" testId={"lilian-recommend-" + v.id} onClick={() => recommend(v.id)}>
                            推荐阵容
                          </WxButton>
                          <WxButton
                            variant="secondary"
                            onClick={() => doDispatch(v.id)}
                            disabled={!!reason}
                            disabledReason={reason ?? undefined}
                            testId={"lilian-dispatch-" + v.id}
                          >
                            {lilianDispatchLabel(picked.length)}
                          </WxButton>
                        </div>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </Card>
          );
        })}
      </ScrollRegion>

      <p className="wx-bat-lead">
        本次会话内，未派出的勾选名单会保留；在途队伍不能中途召回，天数归零后归来结算。
      </p>
    </section>
  );
}

export const LilianWindow = LilianWindowView;
export default LilianWindowView;
