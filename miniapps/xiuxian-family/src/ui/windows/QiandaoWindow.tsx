/**
 * 签到（福利）窗（qiandao.panel）。
 *
 * 对应原文 WqianWeek.shouWqiandao / jiangLi 的七天格三态与领取/双倍两档：
 * - 每格显示天序、两份奖励（表 lz_qian）与状态；
 * - 「领取」仅基础礼可领（claimable）时可用；「双倍」仅 double 时可用（本地免费，原作走激励视频，已登记差异）；
 * - 不可用按钮保留并禁用，title 与状态标记给出原因；
 * - 原作领奖另开 WqianWeek2 小窗展示，本地改为窗内一行结果提示 + toast（已登记差异）；
 * - 日期推进（dayy 跨自然日 +1、满 8 回卷）由 timeSettlement.eveDayCz 落实，本窗只读 qiandaoInfo。
 *
 * P3：表现统一（WxButton/格子/空态/toast/音效/≥44px/内滚），顶栏补签到图标 iconForTop("qiandao")；
 * 组件只用 core/qiandao.ts 纯函数取数/发奖，不碰 DOM、不读存储；保留既有 data-testid。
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
import { Icon, ScrollRegion, Tag, WxButton } from "../components/index.js";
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
      <h2 className="wx-sys-title">
        <Icon art={iconForTop("qiandao")} size={26} className="wx-sys-title-icon" />
        福利
      </h2>
      <p className="wx-sys-meta">
        七天签到循环：到达某天即可领取当日礼，领过基础礼后还可再领一份同样的双倍礼。跨过自然日后天序推进，满一轮自动重开。
      </p>

      <div className="wx-sys-panel" data-testid="qiandao-progress">
        <div>{"本轮进度 " + summary.dayy + "/" + summary.total}</div>
        <div className="wx-sys-meta">
          {"已领基础礼 " + summary.claimed + " 天 · 双倍礼 " + summary.doubled + " 天（共 " + summary.total + " 天）"}
        </div>
        {roundDone ? <div className="wx-sys-ok" data-testid="qiandao-round-done">本轮已完成，跨日重开。</div> : null}
      </div>

      {msg ? (
        <p className={bad ? "wx-sys-warn" : "wx-sys-ok"} role="alert" data-testid="qiandao-msg">{msg}</p>
      ) : null}

      <h3 className="wx-sys-subtitle">七日签到</h3>
      <ScrollRegion className="wx-sys-scroll" testId="qiandao-grid-scroll">
        <div className="wx-sys-grid">
          {days.map((d) => {
            const cReason = qiandaoClaimReason(d.day, d.state);
            const dReason = qiandaoDoubleReason(d.day, d.state);
            return (
              <div
                key={d.day}
                className={"wx-sys-grid-cell wx-sys-grid-" + d.state}
                data-testid={"qiandao-day-" + d.day}
                data-state={d.state}
              >
                <div className="wx-sys-grid-head">
                  <strong>{"第" + d.day + "天"}</strong>
                  <Tag tone={STATE_TONE[d.state]}>{STATE_TEXT[d.state]}</Tag>
                </div>
                <div className="wx-sys-meta">{qiandaoAwardText(d.award1, d.award2)}</div>
                <div className="wx-sys-grid-actions">
                  <WxButton
                    disabled={cReason !== null}
                    disabledReason={cReason ?? undefined}
                    testId={"qiandao-claim-" + d.day}
                    onClick={() => doClaim(d.day, false)}
                  >
                    领取
                  </WxButton>
                  <WxButton
                    variant="primary"
                    disabled={dReason !== null}
                    disabledReason={dReason ?? undefined}
                    testId={"qiandao-double-" + d.day}
                    onClick={() => doClaim(d.day, true)}
                  >
                    双倍
                  </WxButton>
                </div>
                {cReason ? <div className="wx-sys-meta">{cReason}</div> : null}
              </div>
            );
          })}
        </div>
      </ScrollRegion>

      <div className="wx-sys-toolbar">
        <WxButton onClick={() => ctx.close()}>关闭</WxButton>
      </div>
    </section>
  );
}

export const QiandaoWindow = QiandaoWindowView;
export default QiandaoWindowView;
