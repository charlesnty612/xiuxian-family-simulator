/** 历练窗（lilian.panel）：24 个历练地、派遣、在途天数与归来结算。 */
import { useState } from "react";
import type { CSSProperties, ReactElement } from "react";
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

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", fontSize: 13 };
const rowStyle: CSSProperties = { borderTop: "1px solid #e2d8c0", padding: "6px 0" };
const muted: CSSProperties = { color: "#7a6a45" };
const warn: CSSProperties = { color: "#9a3b2e" };
const okStyle: CSSProperties = { color: "#2f6b2f" };

function nameOf(data: SaveData, id: number): string {
  const r = getRole1(data, id);
  if (!r) return "#" + id;
  return (String(r.xing ?? "") + String(r.ming ?? "")) || "#" + id;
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
    const cur = selected[lilianId] ?? [];
    const has = cur.includes(roleId);
    const next = has ? cur.filter((x) => x !== roleId) : (cur.length >= LILIAN_MAX_MEMBERS ? cur : [...cur, roleId]);
    setSelected({ ...selected, [lilianId]: next });
  };

  const doDispatch = (lilianId: number) => {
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
  };

  const doSettle = (lilianId: number) => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = settleLilian(data, activeDeps, lilianId);
      text = res.text;
      ok = res.ok;
    });
    say(text, !ok);
  };

  return (
    <section style={box} aria-label="历练">
      <h2>历练</h2>
      <p style={muted}>
        {"在途队伍 " + active + " 支 · 待归来结算 " + waiting + " 支。每次最多派 " + LILIAN_MAX_MEMBERS + " 人；天数每天递减，归零后可结算。"}
      </p>
      {msg ? <p style={bad ? warn : okStyle}>{msg}</p> : null}
      <div>
        {rows.map((v) => {
          const cands = v.run && v.run.days > 0 ? [] : lilianCandidates(data, v.id);
          const picked = selected[v.id] ?? [];
          const reason = v.run && v.run.days > 0
            ? null
            : dispatchBlockReason(data, config, v.id, picked);
          return (
            <div key={v.id} style={rowStyle} data-testid={"lilian-row-" + v.id}>
              <strong>{v.name}</strong>
              <span style={muted}>
                {" · 门槛 " + v.gateText + " · 天数 " + v.days + " · 天资 +" + v.flair
                  + " · 宝物 " + v.baoLow + "~" + v.baoHigh + " 件"}
              </span>
              {v.desc ? <div style={muted}>{v.desc}</div> : null}
              {v.run && v.run.days > 0 ? (
                <div>
                  {"在途：" + v.members.map((id) => nameOf(data, id)).join("、") + "，还剩 " + v.run.days + " 天"}
                </div>
              ) : null}
              {v.returned ? (
                <div>
                  <button type="button" onClick={() => doSettle(v.id)}>{"归来结算（" + v.members.length + " 人）"}</button>
                </div>
              ) : null}
              {(!v.run || v.run.days <= 0) ? (
                <div>
                  <div style={muted}>{"可选成员（点选，最多 " + LILIAN_MAX_MEMBERS + " 人）："}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {cands.slice(0, 40).map((id) => {
                      const on = picked.includes(id);
                      return (
                        <label key={id} style={{ display: "inline-flex", gap: 3, alignItems: "center" }}>
                          <input type="checkbox" checked={on} onChange={() => toggle(v.id, id)} />
                          <span>{nameOf(data, id)}</span>
                        </label>
                      );
                    })}
                    {cands.length === 0 ? <span style={warn}>暂无可派成员（境界不足或都在途中）。</span> : null}
                  </div>
                  <button type="button" onClick={() => doDispatch(v.id)} disabled={!!reason} title={reason ?? undefined}>
                    {"派遣" + (picked.length > 0 ? "（" + picked.length + " 人）" : "")}
                  </button>
                  {reason ? <span style={warn}>{" " + reason}</span> : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      <p><button type="button" onClick={() => ctx.close()}>关闭</button></p>
    </section>
  );
}

export const LilianWindow = LilianWindowView;
export default LilianWindowView;
