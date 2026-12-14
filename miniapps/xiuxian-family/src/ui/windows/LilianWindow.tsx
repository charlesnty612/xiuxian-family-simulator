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
 * P3：统一 WxButton/头像/空态/toast/音效/内滚，候选带成员头像（对应 WLilian1 的 showPren），
 * 保留既有 data-testid；业务与存档口径不变。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import type { ConfigRow } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SettlementDeps } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";
import {
  LILIAN_MAX_MEMBERS, activeRuns, dispatchBlockReason, dispatchLilian, ensureLilianState,
  lilianCandidates, lilianGateText, lilianList, returnedRuns, settleLilian,
  type LilianRun,
} from "../../core/lilian.js";
import { getRole1 } from "../../core/settlement.js";
import { iconForOpen } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import { Avatar, EmptyState, Icon, ScrollRegion, Tag, WxButton } from "../components/index.js";
import { toast } from "../feedback/index.js";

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

export function LilianWindowView({ ctx, deps }: { ctx: WindowCtxLike; deps?: SettlementDeps }): ReactElement {
  const activeDeps = deps ?? makeDeps();
  const config = activeDeps.config;
  const { data } = ctx;
  const [selected, setSelected] = useState<Record<number, number[]>>({});
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);
  const say = (text: string, isBad = false) => { setMsg(text); setBad(isBad); };

  const rows = lilianView(data, config);
  const active = activeRuns(data).length;
  const waiting = returnedRuns(data).length;

  const toggle = (lilianId: number, roleId: number) => {
    playSfx("click");
    const cur = selected[lilianId] ?? [];
    const has = cur.includes(roleId);
    const next = has ? cur.filter((x) => x !== roleId) : (cur.length >= LILIAN_MAX_MEMBERS ? cur : [...cur, roleId]);
    setSelected({ ...selected, [lilianId]: next });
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
    if (ok) setSelected({ ...selected, [lilianId]: [] });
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

  return (
    <section aria-label="历练" data-testid="lilian-panel" className="wx-sys-window wx-sys-window-fill">
      <h2 className="wx-sys-title">
        <Icon art={iconForOpen(100011)} size={26} className="wx-sys-title-icon" />
        历练
      </h2>
      <p className="wx-sys-meta">
        {"在途队伍 " + active + " 支 · 待归来结算 " + waiting + " 支。每次最多派 " + LILIAN_MAX_MEMBERS + " 人；天数每天递减，归零后可结算。"}
      </p>
      {msg ? (
        <p className={bad ? "wx-sys-warn" : "wx-sys-ok"} role="status" data-testid="lilian-msg">{msg}</p>
      ) : null}

      <ScrollRegion className="wx-sys-scroll" testId="lilian-scroll">
        <div className="wx-sys-rows">
          {rows.map((v) => {
            const cands = v.run && v.run.days > 0 ? [] : lilianCandidates(data, v.id);
            const picked = selected[v.id] ?? [];
            const reason = v.run && v.run.days > 0
              ? null
              : dispatchBlockReason(data, config, v.id, picked);
            return (
              <article key={v.id} className="wx-sys-row wx-sys-row-block" data-testid={"lilian-row-" + v.id}>
                <div className="wx-sys-row-head">
                  <strong>{v.name}</strong>
                  <Tag tone="gold">{"门槛 " + v.gateText}</Tag>
                  <Tag tone="jade">{"天数 " + v.days}</Tag>
                  <Tag>{"天资 +" + v.flair}</Tag>
                  <Tag>{"宝物 " + v.baoLow + "~" + v.baoHigh + " 件"}</Tag>
                </div>
                {v.desc ? <div className="wx-sys-meta">{v.desc}</div> : null}

                {v.run && v.run.days > 0 ? (
                  <div className="wx-sys-inline">
                    <span>{"在途：" + v.members.map((id) => nameOf(data, id)).join("、") + "，还剩 " + v.run.days + " 天"}</span>
                    <span className="wx-sys-meta">（队伍出发后不能中途召回，归来后自动结算）</span>
                  </div>
                ) : null}

                {v.returned ? (
                  <div className="wx-sys-row-actions">
                    <WxButton variant="primary" testId={"lilian-settle-" + v.id} onClick={() => doSettle(v.id)}>
                      {"归来结算（" + v.members.length + " 人）"}
                    </WxButton>
                  </div>
                ) : null}

                {(!v.run || v.run.days <= 0) ? (
                  <div>
                    <div className="wx-sys-meta">{"可选成员（点选，最多 " + LILIAN_MAX_MEMBERS + " 人）："}</div>
                    {cands.length === 0 ? (
                      <EmptyState text="暂无可派成员（境界不足或都在途中）。" />
                    ) : (
                      <div className="wx-sys-pick-list">
                        {cands.slice(0, 40).map((id) => {
                          const on = picked.includes(id);
                          return (
                            <button
                              key={id}
                              type="button"
                              className={"wx-sys-pick" + (on ? " wx-sys-pick-on" : "")}
                              aria-pressed={on}
                              data-testid={"lilian-pick-" + id}
                              onClick={() => toggle(v.id, id)}
                            >
                              <Avatar role={avatarOf(data, id)} size={28} />
                              <span>{nameOf(data, id)}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="wx-sys-row-actions">
                      <WxButton
                        variant="primary"
                        onClick={() => doDispatch(v.id)}
                        disabled={!!reason}
                        disabledReason={reason ?? undefined}
                        testId={"lilian-dispatch-" + v.id}
                      >
                        {lilianDispatchLabel(picked.length)}
                      </WxButton>
                      {reason ? <span className="wx-sys-warn">{reason}</span> : null}
                    </div>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      </ScrollRegion>

      <div className="wx-sys-toolbar">
        <WxButton onClick={() => ctx.close()}>关闭</WxButton>
      </div>
      <p className="wx-sys-meta">
        关闭窗口后，已选但尚未派出的名单不会保留，下次进入需要重新点选；在途队伍不能中途召回，天数归零后归来结算。
      </p>
    </section>
  );
}

export const LilianWindow = LilianWindowView;
export default LilianWindowView;
