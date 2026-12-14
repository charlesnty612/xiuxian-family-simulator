/**
 * 乾坤宝箱窗口（qiankun.panel）：锁定 / 待开箱 / 答题 / 冷却 四态 + 最近奖品。
 *
 * 渲染路径不读墙钟：渲染用 nowMs 取 payload.nowMs 或 nowOverride（浏览器首帧取一次 Date.now()、
 * SSR 取 null → 0 哨兵），故 renderToString 完全确定。逐帧的真实 Date.now() 只在 onClick 回调里取。
 * 业务全部走 core/qiankun 纯函数；窗口只负责 ctx.mutate + 文案反馈。
 *
 * P3 收口（P3-接口与边界 §6.1）：P2 的取证脚本靠整窗文本猜阶段不可靠。本窗把四态各自的
 * **可见文案字段**各给一个稳定 data-testid，按钮文案与这些字段一一对应，取证脚本按字段读即可：
 * - qiankun-progress  家族历 / 解锁月数
 * - qiankun-phase     阶段（中文）+ data-phase 原始值
 * - qiankun-lock      解锁态：「宝箱尚未现世，还差 N 个月。」
 * - qiankun-ready     待开箱态：「宝箱静静悬浮，似有谜题待解……」
 * - qiankun-question  答题态的问句（lz_dati.problem 原文）
 * - qiankun-respond-1 / qiankun-respond-2  两个选项原文
 * - qiankun-cooling   冷却态剩余秒数
 * - qiankun-award     最近一次奖品
 * - qiankun-msg       上一次操作结果
 * 按钮：qiankun-open（开启宝箱）/ qiankun-answer-1|2（选项）/ qiankun-refresh（刷新状态）/ qiankun-close。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import {
  QIANKUN_UNLOCK_MONTHS, answerQiankun, ensureQiankun, openQiankun,
  qiankunAnswerRow, qiankunCooldownSeconds, qiankunStatus,
  type QiankunDeps,
} from "../../core/qiankun.js";
import type { SaveData } from "../../core/types.js";
import { iconForOpen } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import { Icon, ScrollRegion, WxButton } from "../components/index.js";
import { toast } from "../feedback/index.js";

export interface QiankunWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/** 窗口 deps：固定种子（与 registry 同口径），渲染期不掷随机，仅操作回调掷。 */
const deps: QiankunDeps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

function renderNowOf(payload: unknown): number {
  if (payload && typeof payload === "object") {
    const v = (payload as { nowMs?: unknown }).nowMs;
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return 0; // renderToString 固定哨兵；不读 Date.now()
}

/** 与 ui/shell/unlock.ts 的 totalMonths 同口径，但本窗口不从 shell 导入。 */
function monthsOf(data: SaveData): number {
  return 12 * ((data.base.year || 1) - 1) + (data.base.month || 1);
}

function awardLabel(raw: string): string {
  const names: Record<number, string> = { 1: "灵石", 2: "仙晶", 3: "推演点", 4: "神源", 5: "黑曜宝玉" };
  const p = raw.split(",").map((s) => parseInt(s, 10)).filter((n) => Number.isFinite(n));
  const out: string[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) out.push((names[p[i] as number] ?? ("资源" + p[i])) + "×" + p[i + 1]);
  return out.join("、");
}

/** 阶段中文名（与 data-phase 原始值一一对应；取证按中文字段读图面）。 */
const PHASE_TEXT: Record<string, string> = {
  locked: "未解锁",
  ready: "待开箱",
  question: "答题中",
  cooling: "冷却中",
};

export function QiankunWindow({ ctx }: { ctx: QiankunWindowCtx }): ReactElement {
  const { data } = ctx;
  ensureQiankun(data);
  // 浏览器首帧必须取真实时间：nowOverride 若保持 null，renderNow 会退到 renderNowOf 的 0 哨兵，
  // 冷却按 qiankunCooldownSeconds(data, 0) = endTime/1000 算，首帧会显示成十几亿秒（必须点「刷新状态」才对）。
  // SSR（node 无 window）仍取 null，保持 renderToString 输出与原来完全一致；渲染期只在这次惰性初始化读一次钟。
  const [nowOverride, setNowOverride] = useState<number | null>(() =>
    typeof window === "undefined" ? null : Date.now(),
  );
  const [msg, setMsg] = useState("");
  const renderNow = nowOverride ?? renderNowOf(ctx.payload);
  const months = monthsOf(data);
  const status = qiankunStatus(data, months, renderNow);
  const row = status.phase === "question" ? qiankunAnswerRow(data, deps) : null;

  // 所有真实时间只在事件回调里取；回调内同步更新 nowOverride 供下次渲染显示正确冷却。
  const stamp = (): number => {
    const n = Date.now();
    setNowOverride(n);
    return n;
  };

  const doOpen = () => {
    playSfx("click");
    const nowMs = stamp();
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = openQiankun(data, deps, months, nowMs);
      text = res.text;
      ok = res.ok;
    });
    setMsg(text);
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "confirm" : "error");
  };
  const doAnswer = (pick: 1 | 2) => {
    playSfx("click");
    stamp();
    let text = "";
    let ok = false;
    let correct = false;
    ctx.mutate(() => {
      const res = answerQiankun(data, deps, pick);
      text = res.text;
      ok = res.ok;
      correct = res.correct;
    });
    setMsg(text);
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "award" : correct ? "error" : "cancel");
  };
  const doRefresh = () => {
    playSfx("click");
    stamp();
    setMsg("已刷新宝箱状态。");
  };

  const cooldownSec = qiankunCooldownSeconds(data, renderNow);
  const disabledOpen = status.phase === "locked" || status.phase === "question" || status.phase === "cooling";
  let openReason = "";
  if (status.phase === "locked") openReason = "需家族历满 " + QIANKUN_UNLOCK_MONTHS + " 个月（当前 " + months + " 月）。";
  else if (status.phase === "question") openReason = "当前有未作答的题目，请先作答。";
  else if (status.phase === "cooling") openReason = "宝箱冷却中，还需 " + cooldownSec + " 秒（可点「刷新状态」）。";

  return (
    <section aria-label="乾坤宝箱" data-testid="qiankun-panel" className="wx-sys-window">
      <h2 className="wx-sys-title">
        <Icon art={iconForOpen(100012)} size={26} className="wx-sys-title-icon" />
        乾坤宝箱
      </h2>
      <p className="wx-sys-meta" data-testid="qiankun-progress">
        家族历 {months} 月 · 解锁需 {QIANKUN_UNLOCK_MONTHS} 月
      </p>
      <p className="wx-sys-meta" data-testid="qiankun-phase" data-phase={status.phase}>
        阶段：{PHASE_TEXT[status.phase] ?? status.phase}
      </p>
      {msg ? <p className="wx-sys-ok" data-testid="qiankun-msg" role="status">{msg}</p> : null}

      <ScrollRegion className="wx-sys-scroll" testId="qiankun-body">
        {status.phase === "locked" ? (
          <p data-testid="qiankun-lock">宝箱尚未现世，还差 {status.remainMonths} 个月。</p>
        ) : null}

        {status.phase === "ready" ? (
          <p data-testid="qiankun-ready">宝箱静静悬浮，似有谜题待解。开启后需作答一道问题，答对即可领取奖励。</p>
        ) : null}

        {status.phase === "question" ? (
          <div className="wx-sys-quiz">
            <p data-testid="qiankun-question">{row ? row.problem : "题目数据缺失，请刷新状态。"}</p>
            {row ? (
              <div className="wx-sys-quiz-actions">
                <WxButton variant="primary" testId="qiankun-answer-1" onClick={() => doAnswer(1)}>{row.respond1}</WxButton>
                <WxButton testId="qiankun-answer-2" onClick={() => doAnswer(2)}>{row.respond2}</WxButton>
              </div>
            ) : null}
          </div>
        ) : null}

        {status.phase === "cooling" ? (
          <p data-testid="qiankun-cooling">宝箱蓄势中，剩余冷却 {cooldownSec} 秒（按真实时间计时）。</p>
        ) : null}
      </ScrollRegion>

      <div className="wx-sys-toolbar">
        <WxButton
          variant="primary"
          disabled={disabledOpen}
          disabledReason={openReason}
          testId="qiankun-open"
          onClick={doOpen}
        >
          开启宝箱
        </WxButton>
        <WxButton testId="qiankun-refresh" onClick={doRefresh}>刷新状态</WxButton>
        <WxButton testId="qiankun-close" onClick={() => ctx.close()}>关闭</WxButton>
      </div>
      {disabledOpen && openReason ? <p className="wx-sys-warn">{openReason}</p> : null}

      <p className="wx-sys-meta" data-testid="qiankun-award">
        最近一次奖品：{status.lastAward ? awardLabel(status.lastAward) : "暂无（首次开启后显示）"}
      </p>
      <p className="wx-sys-meta">
        答对直接发放灵石与仙晶到家族资源；每轮奖励后有 {Math.round((data.teXing.cd || 7200))} 秒冷却。答错可重新选择，不消耗次数。
      </p>
    </section>
  );
}

export default QiankunWindow;
