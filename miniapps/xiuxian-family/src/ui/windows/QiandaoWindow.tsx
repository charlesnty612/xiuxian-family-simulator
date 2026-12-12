/**
 * 签到（福利）窗（qiandao.panel）。
 *
 * 对应原文 WqianWeek.shouWqiandao / jiangLi 的七天格三态与领取/双倍两档：
 * - 每格显示天序、两份奖励（表 lz_qian）与状态；
 * - 「领取」仅基础礼可领（claimable）时可用；「双倍」仅 double 时可用（本地免费，原作走激励视频，已登记差异）；
 * - 不可用按钮保留并禁用，title 与状态标记给出原因；
 * - 原作领奖另开 WqianWeek2 小窗展示，本地改为窗内一行结果提示（已登记差异）；
 * - 日期推进（dayy 跨自然日 +1、满 8 回卷）由 timeSettlement.eveDayCz 落实，本窗只读 qiandaoInfo。
 *
 * 组件只用 core/qiandao.ts 纯函数取数/发奖，不碰 DOM、不读存储，可在纯 Node 下 renderToString 不抛错。
 */
import type { CSSProperties, ReactElement } from "react";
import { useState } from "react";
import {
  claimQiandao, ensureQiandao, qiandaoAwardText, qiandaoDays, qiandaoSummary,
} from "../../core/qiandao.js";
import type { QiandaoDayState, QiandaoDeps } from "../../core/qiandao.js";
import type { SaveData } from "../../core/types.js";

export interface QiandaoWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", fontSize: 13 };
const panel: CSSProperties = { border: "1px solid #d8cdb2", borderRadius: 8, padding: "8px 10px", marginTop: 8 };
const muted: CSSProperties = { color: "#7a6a45" };
const okStyle: CSSProperties = { color: "#2f6b2f" };
const warn: CSSProperties = { color: "#9a3b2e" };
const rowStyle: CSSProperties = { borderTop: "1px solid #e2d8c0", padding: "5px 0" };

const STATE_TEXT: Record<QiandaoDayState, string> = {
  locked: "未开始",
  claimable: "可领取",
  double: "基础已领 · 可领双倍",
  done: "已领取（双倍）",
};

function claimReason(day: number, state: QiandaoDayState): string | null {
  if (state === "claimable") return null;
  if (state === "locked") return "第 " + day + " 天尚未到达";
  if (state === "double") return "第 " + day + " 天基础奖励已领取";
  return "第 " + day + " 天奖励已领满";
}

function doubleReason(day: number, state: QiandaoDayState): string | null {
  if (state === "double") return null;
  if (state === "locked") return "第 " + day + " 天尚未到达";
  if (state === "claimable") return "先领取第 " + day + " 天基础奖励";
  return "第 " + day + " 天双倍奖励已领取";
}

/**
 * 福利窗（系统组，id qiandao.panel）：七天格状态与领取/双倍，
 * 本轮进度显示 dayy/7；双领全满时提示跨日重开。
 */
export function QiandaoWindowView(props: { ctx: QiandaoWindowCtx; deps: QiandaoDeps }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);

  ensureQiandao(data);
  const days = qiandaoDays(data, deps);
  const summary = qiandaoSummary(data, deps);
  const roundDone = summary.claimed >= summary.total && summary.doubled >= summary.total;

  const doClaim = (day: number, doubled: boolean): void => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = claimQiandao(data, deps, day, doubled);
      text = res.text;
      ok = res.ok;
    });
    setMsg(text);
    setBad(!ok);
    ctx.refresh();
  };

  return (
    <section style={box} aria-label="福利签到" data-testid="qiandao-panel">
      <h2>福利</h2>
      <p style={muted}>
        {"七天签到循环：到达某天即可领取当日礼，领过基础礼后还可再领一份同样的双倍礼。跨过自然日后天序推进，满一轮自动重开。"}
      </p>

      <div style={panel} data-testid="qiandao-progress">
        <div>{"本轮进度 " + summary.dayy + "/" + summary.total}</div>
        <div style={muted}>
          {"已领基础礼 " + summary.claimed + " 天 · 双倍礼 " + summary.doubled + " 天（共 " + summary.total + " 天）"}
        </div>
        {roundDone ? <div style={okStyle} data-testid="qiandao-round-done">{"本轮已完成，跨日重开。"}</div> : null}
      </div>

      {msg ? (
        <p role="alert" aria-live="polite" style={bad ? warn : okStyle} data-testid="qiandao-msg">{msg}</p>
      ) : null}

      <h3>七日签到</h3>
      <div>
        {days.map((d) => {
          const cReason = claimReason(d.day, d.state);
          const dReason = doubleReason(d.day, d.state);
          return (
            <div key={d.day} style={rowStyle} data-testid={"qiandao-day-" + d.day}>
              <strong>{"第" + d.day + "天"}</strong>
              <span style={muted}>
                {" · " + qiandaoAwardText(d.award1, d.award2) + " · " + STATE_TEXT[d.state]}
              </span>
              <div style={{ marginTop: 3 }}>
                <button
                  type="button"
                  data-testid={"qiandao-claim-" + d.day}
                  disabled={cReason !== null}
                  title={cReason ?? undefined}
                  onClick={() => doClaim(d.day, false)}
                >
                  {"领取"}
                </button>
                {" "}
                <button
                  type="button"
                  data-testid={"qiandao-double-" + d.day}
                  disabled={dReason !== null}
                  title={dReason ?? undefined}
                  onClick={() => doClaim(d.day, true)}
                >
                  {"双倍"}
                </button>
                {cReason ? <span style={muted}>{" " + cReason}</span> : null}
              </div>
            </div>
          );
        })}
      </div>

      <p style={{ marginTop: 10 }}>
        <button type="button" onClick={() => ctx.close()}>关闭</button>
      </p>
    </section>
  );
}

export const QiandaoWindow = QiandaoWindowView;
export default QiandaoWindowView;
