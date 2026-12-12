/**
 * 乾坤宝箱窗口（qiankun.panel）：锁定 / 待开箱 / 答题 / 冷却 四态 + 最近奖品。
 *
 * 渲染路径不读墙钟：渲染用 nowMs 取 payload.nowMs 或事件回调写入的 nowOverride，
 * 初始均为固定值 0，故 renderToString 完全确定。真实 Date.now() 只在 onClick 回调里取。
 * 业务全部走 core/qiankun 纯函数；窗口只负责 ctx.mutate + 文案反馈。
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

export function QiankunWindow({ ctx }: { ctx: QiankunWindowCtx }): ReactElement {
  const { data } = ctx;
  ensureQiankun(data);
  const [nowOverride, setNowOverride] = useState<number | null>(null);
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
    const nowMs = stamp();
    let text = "";
    ctx.mutate(() => { text = openQiankun(data, deps, months, nowMs).text; });
    setMsg(text);
  };
  const doAnswer = (pick: 1 | 2) => {
    stamp();
    let text = "";
    ctx.mutate(() => { text = answerQiankun(data, deps, pick).text; });
    setMsg(text);
  };
  const doRefresh = () => { stamp(); setMsg("已刷新宝箱状态。"); };

  const cooldownSec = qiankunCooldownSeconds(data, renderNow);
  const disabledOpen = status.phase === "locked" || status.phase === "question" || status.phase === "cooling";
  let openReason = "";
  if (status.phase === "locked") openReason = "需家族历满 " + QIANKUN_UNLOCK_MONTHS + " 个月（当前 " + months + " 月）。";
  else if (status.phase === "question") openReason = "当前有未作答的题目，请先作答。";
  else if (status.phase === "cooling") openReason = "宝箱冷却中，还需 " + cooldownSec + " 秒（可点「刷新状态」）。";

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 560 }}>
      <h2>乾坤宝箱</h2>
      <p>家族历 {months} 月 · 解锁需 {QIANKUN_UNLOCK_MONTHS} 月 · 阶段：{status.phase}</p>
      {msg ? <p style={{ color: "#0a6b24", margin: "6px 0" }}>{msg}</p> : null}

      {status.phase === "locked" ? (
        <p>宝箱尚未现世，还差 {status.remainMonths} 个月。</p>
      ) : null}
      {status.phase === "ready" ? (
        <p>宝箱静静悬浮，似有谜题待解。开启后需作答一道问题，答对即可领取奖励。</p>
      ) : null}
      {status.phase === "question" ? (
        <div>
          <p>{row ? row.problem : "题目数据缺失，请刷新状态。"}</p>
          {row ? (
            <div>
              <button onClick={() => doAnswer(1)}>{row.respond1}</button>{" "}
              <button onClick={() => doAnswer(2)}>{row.respond2}</button>
            </div>
          ) : null}
        </div>
      ) : null}
      {status.phase === "cooling" ? (
        <p>宝箱蓄势中，剩余冷却 {cooldownSec} 秒（按真实墙钟计时）。</p>
      ) : null}

      <div style={{ marginTop: 10 }}>
        <button disabled={disabledOpen} onClick={doOpen} title={openReason || "开启宝箱"}>开启宝箱</button>{" "}
        <button onClick={doRefresh}>刷新状态</button>{" "}
        <button onClick={() => ctx.close()}>关闭</button>
      </div>
      {disabledOpen && openReason ? <p style={{ color: "#b00020", fontSize: 12, margin: "4px 0" }}>{openReason}</p> : null}

      <p style={{ marginTop: 10 }}>
        最近一次奖品：{status.lastAward ? awardLabel(status.lastAward) : "暂无（首次开启后显示）"}
      </p>
      <p style={{ color: "#555", fontSize: 12 }}>
        答对直接发放灵石与仙晶到家族资源；每轮奖励后有 {Math.round((data.teXing.cd || 7200))} 秒冷却。答错可重新选择，不消耗次数。
      </p>
    </div>
  );
}

export default QiankunWindow;
