import { useState } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { getRole1 } from "../../core/settlement.js";
import { applyEventOption, isEventPacketSettled } from "../../core/events/apply.js";
import type { ApplyEventResult, EventPacket, EventPayload } from "../../core/events/types.js";
import { eventDetailLines, eventKindTag } from "./events/detail.js";

/**
 * 结算包装（P2 接口与边界 §6.1）：结算器可以抛错（领域线表外行、脏存档等），
 * 组件里必须把异常收成「失败句 + 已结算态」，否则 onPick 中断会让窗口卡在可点状态。
 * 抽成纯函数以便在 Node 下直接测（本仓无 jsdom，不点不动组件）。
 */
export function settleOption(params: {
  injected?: EventPayload["onApply"];
  packet: EventPacket;
  optionId: string;
  fallback: () => ApplyEventResult;
  failureText?: string;
}): { result: ApplyEventResult; error?: unknown } {
  try {
    const { injected, packet, optionId, fallback } = params;
    const result = typeof injected === "function" ? injected(packet, optionId) : fallback();
    return { result };
  } catch (error) {
    return {
      error,
      result: {
        ok: false,
        text: params.failureText ?? "结算未能完成，本次不改动任何数值。",
        packet: params.packet,
      },
    };
  }
}

/** 照抄契约 §3 窗口形状（本线自带，不从 shell 导入）。 */
export interface WindowContext {
  data: import("../../core/types.js").SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}
export interface WindowDescriptor {
  id: string;
  title: string;
  render: (ctx: WindowContext) => React.ReactElement;
  layer?: "window" | "popup";
  modal?: boolean;
  entry?: { group: "修炼" | "经营" | "装备" | "成员" | "系统"; label: string; order: number; openId?: number };
}

function asPacket(p: unknown): EventPacket | null {
  if (!p || typeof p !== "object") return null;
  const pkt = p as EventPacket;
  if (typeof pkt.type !== "number") return null;
  return pkt;
}

/** 确定性种子：由事件类型/kind/成员/日期/灵石等存档要点派生（无墙钟）。 */
function stableSeed(packet: EventPacket, data: WindowContext["data"]): number {
  let h = 2166136261 >>> 0;
  const mix = (n: number) => { h = Math.imul(h ^ (n | 0), 16777619) >>> 0; };
  mix(packet.type); mix(packet.kind ?? 0);
  for (const id of packet.roleIds ?? []) mix(id);
  mix(data.base.year); mix(data.base.month); mix(data.base.day);
  mix(data.base.gold); mix(data.base.diamond); mix(data.base.tuiyan); mix(data.base.shenyuan);
  return h >>> 0;
}

/** 选项结算后的下一屏视图（窗口渲染与单测共用）。 */
export interface EventStepView {
  /** 下一屏显示的包：多步事件换成结算器返回的下一步包，否则维持当前包。 */
  packet: EventPacket;
  /** 结果文案：中间步为 null（继续选，不显示结果），末步/单步为结算文案。 */
  result: string | null;
  /** 是否已结算（true 时隐藏选项）。 */
  settled: boolean;
}

/**
 * 多步事件包的推进规则（P1-第二批接口与边界 §3）：
 * 结算器返回 next=true 且返回包仍有选项 → 用返回包替换当前包、清掉已结算态继续显示选项；
 * 其余情况（末步不带 next、返回包无选项、未返回包）→ 停在当前包并显示结果文案。
 * 纯函数，不碰 DOM、不读墙钟。
 */
export function eventStepView(current: EventPacket, result: ApplyEventResult): EventStepView {
  const nextPacket = result.packet;
  const hasOptions = !!nextPacket?.payload && (nextPacket.payload.options?.length ?? 0) > 0;
  if (result.next === true && nextPacket && hasOptions) {
    return { packet: nextPacket, result: null, settled: false };
  }
  const text = typeof result.text === "string" && result.text !== "" ? result.text : "已结算。";
  return { packet: current, result: text, settled: true };
}

/**
 * 多步推进时把注入的结算器带到下一步的包上。
 * 领域线按契约只返回「下一步的包」，不会自己带 payload.onApply；若不携带，第二步就会退回
 * 窗口的确定性种子结算（丢掉会话配置与 rng）。已自带 onApply 的包不覆盖。
 */
export function carryOnApply(packet: EventPacket, onApply?: EventPayload["onApply"]): EventPacket {
  if (typeof onApply !== "function") return packet;
  if (!packet.payload || typeof packet.payload.onApply === "function") return packet;
  return { ...packet, payload: { ...packet.payload, onApply } };
}

/**
 * 结算后显示哪几句结果文案（纯函数，窗口渲染与单测共用）。
 * - successText：自动型包，或「已落定、非失败、非婉拒」；
 * - failureText：已落定且（失败 或 婉拒）——婉拒在结算器里是 ok=true，但语义不是成功；
 * - 未落定（例如资源不足，选项还留着让玩家换档）两句都不出，只留结算文本。
 */
export function resultTexts(
  payload: Pick<EventPayload, "requiresPlayerChoice" | "successText" | "failureText">,
  state: { applied: boolean; ok: boolean | null; declined: boolean },
): { success: string | null; failure: string | null } {
  const auto = payload.requiresPlayerChoice === false;
  const success = (auto || (state.applied && !state.declined && state.ok !== false)) ? (payload.successText ?? null) : null;
  const failure = (state.applied && (state.declined || state.ok === false)) ? (payload.failureText ?? null) : null;
  return { success, failure };
}

/**
 * 本屏是否算「已执行」（决定是否隐藏选项）。判据是「有没有真的写盘」而不是「成功与否」：
 * 资源不足这类没写盘的失败（幂等闸不会登记该包）要保留选项让玩家换档重试。
 */
export function wasExecuted(
  packetSettled: boolean,
  result: ApplyEventResult,
  requiresPlayerChoice: boolean | undefined,
): boolean {
  return packetSettled || result.wrote === true || requiresPlayerChoice === false;
}

export function EventPopupView({ ctx }: { ctx: WindowContext }) {
  const initial = asPacket(ctx.payload);
  // 当前事件包放进 state：多步事件用结算器返回的包替换它继续选（首次由 payload 初始化；
  // 每个事件包打开的都是新窗口实例，主界面按 instanceId 挂载）。
  const [current, setCurrent] = useState<EventPacket | null>(initial);
  const [result, setResult] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  // 结算成败：决定结算后显示 successText 还是 failureText（原作结算窗只显示一句结果）。
  const [okState, setOkState] = useState<boolean | null>(null);
  // 本屏是否因「婉拒/放弃」而收尾：婉拒在结算器里是 ok=true（没有写盘失败），
  // 但玩家点的是「此事暂缓」「不予理会」「离开摊位」，不能给它配成功句。
  const [declined, setDeclined] = useState(false);
  const packet = current ?? initial;
  if (!packet || !packet.payload) {
    return (<div data-testid="event-empty"><p>暂无事件。</p><button type="button" onClick={() => ctx.close()}>关闭</button></div>);
  }
  const payload = packet.payload;
  const roleName = (id: number) => {
    const r = getRole1(ctx.data, id);
    return r ? (r.xing + r.ming) || ("#" + id) : ("#" + id);
  };
  const lines = eventDetailLines(packet, roleName);
  const texts = resultTexts(payload, { applied, ok: okState, declined });
  const onPick = (optionId: string) => {
    // 优先走集成注入的结算器（契约 §4：随机一律走注入 rng），并把「当前包」传进去——
    // 多步事件的下一步必须用上一步返回的包结算，不能再用首包。无注入时用
    // 「事件包 + 存档」派生的确定性种子（同包同档同结果），不用墙钟。
    const date = (ctx.data.base.year && ctx.data.base.month && ctx.data.base.day)
      ? { year: ctx.data.base.year, month: ctx.data.base.month, day: ctx.data.base.day }
      : { year: 1, month: 1, day: 1 };
    const injected = payload.onApply;
    // P2-A 集成（P2 接口与边界 §6.1）：结算器抛错不得把窗口卡死。此前异常会中断本函数，
    // applied 保持 false、选项仍可点、玩家反复触发同一次崩溃，时间也因弹窗一直在而停住。
    // 现在把异常收成一条「结算失败」结果句并置为已结算态（选项收起），关闭按钮照常可用，
    // modalCount 由壳层按窗口栈自然归零；同时 console.error 留痕便于排查。
    const settled = settleOption({
      injected,
      packet,
      optionId,
      failureText: payload.failureText,
      fallback: () => applyEventOption(
        { data: ctx.data, deps: { config: defaultGameConfig, rng: createSeededRandom(stableSeed(packet, ctx.data)) }, date },
        packet,
        optionId,
      ),
    });
    if (settled.error !== undefined) console.error("[events.popup] settlement threw", settled.error);
    const r: ApplyEventResult = settled.result;
    ctx.mutate(() => { /* 结算已直写 data 行 */ });
    const view = eventStepView(packet, r);
    // 婉拒档：所有婉拒选项都带 applySpec.decline（内置 9 类与四条领域线一致），
    // 从包本身就能判定，不依赖结算器改变 ok 语义。
    const pickedOpt = payload.options.find((o) => o.id === optionId);
    const isDecline = !!(pickedOpt?.applySpec as { decline?: boolean } | undefined)?.decline;
    // 「是否真的落定」以幂等闸为准，而不是无条件 true：资源不足这类没写盘的失败不算落定，
    // 选项要留着让玩家换个档再试（apply.ts 的幂等闸注释承诺了这条重试通道）。
    const executed = wasExecuted(isEventPacketSettled(packet), r, payload.requiresPlayerChoice);
    setCurrent(carryOnApply(view.packet, injected));
    setResult(view.result);
    setApplied(view.settled && executed);
    setOkState(r.ok);
    setDeclined(isDecline);
  };
  return (
    <div data-testid="event-popup" data-event-type={packet.type}>
      <h2>{payload.title}{eventKindTag(packet) ? " · " + eventKindTag(packet) : ""}</h2>
      <p>{payload.body}</p>
      {lines.length > 0 ? (
        <ul aria-label="事件明细">
          {lines.map((line, i) => (<li key={i}>{line}</li>))}
        </ul>
      ) : null}
      {(!applied) ? (
        <div aria-label="事件选项">
          {payload.options.map((opt) => (
            <button key={opt.id} type="button" disabled={!!opt.disabled} onClick={() => onPick(opt.id)}>
              {opt.label}
              {opt.detail ? "：" + opt.detail : ""}
              {opt.cost && opt.cost.length > 0 ? "（消耗 " + opt.cost.map((c) => (c.label ?? "") + " " + c.amount).join("、") + "）" : ""}
              {opt.rewardPreview ? " — " + opt.rewardPreview : ""}
            </button>
          ))}
        </div>
      ) : null}
      {/*
        结果文案只在「已经有结果」之后渲染（原作的结算窗是选完才切文案页）：
        - 自动型包（requiresPlayerChoice=false）在处理器阶段就已落盘，故挂上即可显示 successText；
        - 选择型包必须等玩家选完（applied）才显示，否则领域事件把 successText 填进包后，
          玩家还没选就看到「成功」文案，等于提前剧透并掩盖尚未结算的事实；
        - failureText 对「已结算且失败（ok=false）」以及「婉拒档」显示；婉拒在结算器里是 ok=true，
          但语义上不是成功，早年实现在「此事暂缓」下面挂「血脉有了延续」正是这一处错。
        - 自动型包没有失败分支，无条件渲染 failureText 会在已落盘的成功事件下面多出一行矛盾文案。
      */}
      {texts.success ? (<p data-testid="event-success">{texts.success}</p>) : null}
      {texts.failure ? (<p data-testid="event-failure">{texts.failure}</p>) : null}
      {result ? (<p role="status" aria-live="polite">{result}</p>) : null}
      <button type="button" onClick={() => ctx.close()}>关闭</button>
    </div>
  );
}

export const eventWindow: WindowDescriptor = {
  id: "events.popup",
  title: "事件",
  render: (ctx) => <EventPopupView ctx={ctx} /> ,
  layer: "popup",
  modal: true,
};
