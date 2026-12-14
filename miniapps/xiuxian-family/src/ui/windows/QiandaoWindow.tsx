/**
 * 签到（福利）窗（qiandao.panel）。
 *
 * 对应原文 WqianWeek.shouWqiandao / jiangLi 的七天格三态与领取/双倍两档：
 * - 顶部七日周历条（7 个可点日格，状态一目了然）＋下方选中日详情卡（奖励与两档按钮）；
 * - 「领取」仅基础礼可领（claimable）时可用；「双倍」仅 double 时可用（本地免费，原作走激励视频，已登记差异）；
 * - 不可用按钮保留并禁用，disabledReason 在按钮内第二行给出原因；
 * - 原作领奖另开 WqianWeek2 小窗展示，本地改为窗内一行结果提示 + toast（已登记差异）；
 * - 日期推进（dayy 跨自然日 +1、满 8 回卷）由 timeSettlement.eveDayCz 落实，本窗只读 qiandaoInfo。
 */
import type { ReactElement } from "react";
import { useState } from "react";
import {
  claimQiandao, ensureQiandao, qiandaoAwardText, qiandaoDays, qiandaoSummary,
} from "../../core/qiandao.js";
import type { QiandaoDayState, QiandaoDeps } from "../../core/qiandao.js";
import type { SaveData } from "../../core/types.js";
import { iconForTop } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import { Card, Notice, ScrollRegion, Tag, WxButton } from "../components/index.js";
import { toast } from "../feedback/index.js";

export interface QiandaoWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const STATE_TEXT: Record<QiandaoDayState, string> = {
  locked: "未开始",
  claimable: "可领取",
  double: "基础已领 · 可领双倍",
  done: "已领取（双倍）",
};

const STATE_TONE: Record<QiandaoDayState, "muted" | "gold" | "jade" | "ink"> = {
  locked: "muted",
  claimable: "gold",
  double: "gold",
  done: "jade",
};

/** 领取按钮禁用原因（null＝可领）；导出供单测断言。 */
export function qiandaoClaimReason(day: number, state: QiandaoDayState): string | null {
  if (state === "claimable") return null;
  if (state === "locked") return "第 " + day + " 天尚未到达";
  if (state === "double") return "第 " + day + " 天基础奖励已领取";
  return "第 " + day + " 天奖励已领满";
}

/** 双倍按钮禁用原因（null＝可领）；导出供单测断言。 */
export function qiandaoDoubleReason(day: number, state: QiandaoDayState): string | null {
  if (state === "double") return null;
  if (state === "locked") return "第 " + day + " 天尚未到达";
  if (state === "claimable") return "先领取第 " + day + " 天基础奖励";
  return "第 " + day + " 天双倍奖励已领取";
}

/**
 * 福利窗（系统组，id qiandao.panel）：七日周历条选日 + 当日详情卡领取/双倍，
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
  const [sel, setSel] = useState<number>(() => {
    const first = days.find((d) => d.state === "claimable" || d.state === "double");
    const locked = days.find((d) => d.state === "locked");
    return (first ?? locked ?? days[days.length - 1])?.day ?? 1;
  });
  const selDay = days.find((d) => d.day === sel) ?? days[0];
  const cReason = selDay ? qiandaoClaimReason(selDay.day, selDay.state) : null;
  const dReason = selDay ? qiandaoDoubleReason(selDay.day, selDay.state) : null;

  const doClaim = (day: number, doubled: boolean): void => {
    playSfx("click");
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = claimQiandao(data, deps, day, doubled);
      text = res.text;
      ok = res.ok;
    });
    setMsg(text);
    setBad(!ok);
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "award" : "error");
    ctx.refresh();
  };

  return (
    <section aria-label="福利签到" data-testid="qiandao-panel" className="wx-sys-window wx-sys-window-fill">
      <Card
        title="七日福利签到"
        icon={iconForTop("qiandao")}
        extra={
          <span className="wx-sys-meta">
            {"本轮进度 " + summary.dayy + "/" + summary.total}
          </span>
        }
      >
        <p className="wx-sys-help-p">
          到日子即可领当日礼；领过基础礼后还能再领一份同样的双倍礼。跨过自然日后天序推进，满七日自动重开。
        </p>
        <div className="wx-sys-panel" data-testid="qiandao-progress">
          <div className="wx-sys-meta">
            {"已领基础礼 " + summary.claimed + " 天 · 双倍礼 " + summary.doubled + " 天（共 " + summary.total + " 天）"}
          </div>
          {roundDone ? <div className="wx-sys-ok" data-testid="qiandao-round-done">本轮已完成，跨日重开。</div> : null}
        </div>
      </Card>

      {selDay ? (
        <div className="wx-qiandao-week" data-testid="qiandao-week" role="group" aria-label="七日签到">
          {days.map((d) => {
            const on = d.day === selDay.day;
            // 锁定日补 title 原因（沿用「尚未到达」口径，悬停可读）；aria-label 仍用状态短文案。
            const lockReason = d.state === "locked" ? qiandaoClaimReason(d.day, d.state) : null;
            return (
              <button
                type="button"
                key={d.day}
                className={"wx-qiandao-day wx-qiandao-day-" + d.state + (on ? " wx-qiandao-day-on" : "")}
                data-testid={"qiandao-day-" + d.day}
                data-state={d.state}
                aria-pressed={on}
                aria-label={"第 " + d.day + " 天：" + STATE_TEXT[d.state] + "；点开看当天奖励"}
                title={lockReason ?? undefined}
                onClick={() => {
                  setSel(d.day);
                  playSfx("click");
                }}
              >
                <span className="wx-qiandao-day-no">{"第" + d.day + "天"}</span>
                <span className="wx-qiandao-day-mark" aria-hidden="true">
                  {d.state === "done" ? "✓" : d.state === "locked" ? "○" : "●"}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {msg ? (
        <Notice tone={bad ? "error" : "success"} data-testid="qiandao-msg">
          {msg}
        </Notice>
      ) : null}

      {selDay ? (
        <ScrollRegion className="wx-sys-scroll" testId="qiandao-grid-scroll">
          <div
            className={"wx-sys-grid-cell wx-sys-grid-" + selDay.state}
            data-testid={"qiandao-detail-" + selDay.day}
            data-state={selDay.state}
          >
            <div className="wx-sys-grid-head">
              <strong>{"第" + selDay.day + "天"}</strong>
              <Tag tone={STATE_TONE[selDay.state]}>{STATE_TEXT[selDay.state]}</Tag>
            </div>
            <div className="wx-sys-meta">{qiandaoAwardText(selDay.award1, selDay.award2)}</div>
            <div className="wx-sys-grid-actions">
              <WxButton
                disabled={cReason !== null}
                disabledReason={cReason ?? undefined}
                testId={"qiandao-claim-" + selDay.day}
                onClick={() => doClaim(selDay.day, false)}
              >
                领取
              </WxButton>
              <WxButton
                variant="primary"
                disabled={dReason !== null}
                disabledReason={dReason ?? undefined}
                testId={"qiandao-double-" + selDay.day}
                onClick={() => doClaim(selDay.day, true)}
              >
                双倍
              </WxButton>
            </div>
          </div>
        </ScrollRegion>
      ) : null}
    </section>
  );
}

export const QiandaoWindow = QiandaoWindowView;
export default QiandaoWindowView;
