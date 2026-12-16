import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { eventArt, iconForResource } from "../assets/index.js";
import { ArtImg, Avatar, Card, CostLabel, DescList, EmptyState, Glyph, Tag } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast, celebrate } from "../feedback/index.js";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { getRole1 } from "../../core/settlement.js";
import { applyEventOption, isEventPacketSettled } from "../../core/events/apply.js";
import { eventBattlePlanOf } from "../../core/events/battleRelay.js";
import type { ApplyEventResult, EventBattlePlan, EventPacket, EventPayload } from "../../core/events/types.js";
import type { BattleRunResult } from "../../core/battleFlow.js";
import { ZhandouWindow } from "./ZhandouWindow.js";
import type { ZhandouFinish } from "./battleContract.js";
import { eventDetailLines, eventImgOf, eventKindTag } from "./events/detail.js";
import { spouseCardOf } from "./events/spouseCard.js";
import { eventTextLabel } from "./events/labels.js";
import { eventRoleIdsOf, eventSealOf, parseChoiceMeta } from "./events/choiceMeta.js";
import { baowuStockOf, diffBaowuGains, highGradeGains } from "./events/baowuGain.js";
import {
  diffLootGains, isBattleOption, lootDeltaText, payoffOf, takeLootSnapshot,
  type PayoffView,
} from "./lootDelta.js";
import { autoChoiceId, blockedByGuide, highestTierChoiceId, optionTierOf } from "../shell/autoPick.js";
import { battleWinRateOf, battleWinRateTone } from "./events/battleOdds.js";
import { setEventBackdropHandler } from "./events/eventBackdrop.js";
import { readUiPrefs, updateUiPrefs, useUiPrefs } from "../shell/uiPrefs.js";
import { battleChoiceLabel, battleKeyTagOf, battleQuickDecision } from "./events/battleQuick.js";

/**
 * 结算包装（P2 接口与边界 §6.1）：结算器可以抛错（领域线表外行、脏存档等），
 * 组件里必须把异常收成「失败句 + 已结算态」，否则 onPick 中断会让窗口卡在可点状态。
 * 抽成纯函数以便在 Node 下直接测（本仓无 jsdom，不点不动组件）。
 */
export function settleOption(params: {
  injected?: EventPayload["onApply"];
  packet: EventPacket;
  optionId: string;
  /** 手操战斗中继结果：玩家在战斗窗逐手打完的战果；缺省由 applier 自动模拟。 */
  battle?: BattleRunResult;
  fallback: () => ApplyEventResult;
  failureText?: string;
}): { result: ApplyEventResult; error?: unknown } {
  try {
    const { injected, packet, optionId, battle, fallback } = params;
    const extra = battle ? { battle } : undefined;
    const result = typeof injected === "function" ? injected(packet, optionId, extra) : fallback();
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
  /** 引导动作收口：动作类步骤完成后通知宿主推进（不命中则 no-op）。 */
  guideAction?: (signal: { windowId: string; eventType?: number; anchors: readonly string[] }) => void;
  /** 第 48 批：多步换屏时把当前屏的包回写宿主窗口栈（供外壳关闭钮引导锚点按最新阶段计算）。 */
  updatePayload?: (payload: unknown) => void;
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

/** 事件阶段（领域线在 payload.details.stage 标注）：只用于引导锚点，不改结算。 */
function stageOf(packet: EventPacket): string {
  const d = (packet.payload?.details ?? {}) as Record<string, unknown>;
  return typeof d.stage === "string" ? d.stage : "";
}

/**
 * 关闭钮锚点（P3-内部接口约定 §2 / GUIDE_TARGETS）：
 * - 孕育事件 type=3 → linggen-close（原作 WTufashijian6 的 top/gudieNode1）；
 * - 婚礼步 stage="wedding" → marriage-close（原作 WTufashijian17 的 top/gudieNode）。
 * 选项锚点不再挂在容器上，改由 guideOptionAnchorOf 逐个选项按钮挂（见下）。
 */
export function guideAnchorOf(packet: EventPacket, part: "options" | "close"): string | undefined {
  if (part === "options") return undefined;
  if (packet.type === 3) return "linggen-close";
  if (packet.type !== 1) return undefined;
  return stageOf(packet) === "wedding" ? "marriage-close" : undefined;
}

/** 本包选项里「大宴宾朋」档的 id（引导期只产这一档，见 core/events/domain/marriage.ts weddingPacket）。 */
const WEDDING_HOLD_ID = "wed:3";

/**
 * 单个选项按钮的引导锚点（锚点必须挂在「具体选项」上，不能挂在选项容器上）：
 * - 缘分第一步（stage="meet"）→ event-marriage-choice，只挂第一个非「换一段缘分」选项；
 * - 婚礼档（stage="wedding"）→ marriage-hold，只挂「大宴宾朋」档；
 * - 孕育窗 type=3 → linggen-strengthen，只挂「祈求更好的根基」（child:refresh*）。
 * 同一锚点只能出现在一个元素上（GuideLayer 用 querySelector 取第一个）；结算后该选项消失，
 * measureGuideTarget 找不到 → 退化为居中气泡，不遮结果。
 */
export function guideOptionAnchorOf(packet: EventPacket, optionId: string): string | undefined {
  if (packet.type === 1) {
    if (stageOf(packet) === "wedding") return optionId === WEDDING_HOLD_ID ? "marriage-hold" : undefined;
    if (stageOf(packet) === "meet") {
      const options = packet.payload?.options ?? [];
      // 相遇包带 details.correct（1/2）：优先圈「正确答案」，别把玩家指向注定作罢的那个选项。
      const correct = (packet.payload?.details as { correct?: unknown } | undefined)?.correct;
      const wanted = correct === 2 ? "meet:2" : correct === 1 ? "meet:1" : undefined;
      if (wanted && options.some((o) => o.id === wanted)) return optionId === wanted ? "event-marriage-choice" : undefined;
      const first = options.find((o) => o.id !== "meet:reroll")?.id;
      return optionId === first ? "event-marriage-choice" : undefined;
    }
    return undefined;
  }
  if (packet.type === 3) return optionId.startsWith("child:refresh") ? "linggen-strengthen" : undefined;
  return undefined;
}

/**
 * 本包中「哪些选项算当前引导动作」（动作步收口的判定信号，形状必须与包一致）：
 * - type=1 缘分相遇档（stage="meet" 且确实带可圈「正确」选项）→ ["event-marriage-choice"]
 *   （与 guideOptionAnchorOf 同口径：只圈正确答案，别把玩家指向注定作罢的选项）；
 * - type=1 婚礼档（stage="wedding" 且确实带婚礼档选项）→ ["marriage-hold"]（点大宴档即算动作完成）；
 * - type=3 孕育包且确实带刷新选项 → ["linggen-strengthen"]；
 * - 其余（含结算后刷新选项已消失的包）→ []。
 */
export function guideActionAnchorsOf(packet: EventPacket): readonly string[] {
  const options = packet.payload?.options ?? [];
  if (packet.type === 1) {
    const stage = stageOf(packet);
    if (stage === "wedding") return options.some((o) => o.id === WEDDING_HOLD_ID) ? ["marriage-hold"] : [];
    // 缘分第一步：点中带 event-marriage-choice 锚点的选项并落定即收口，与 guideOptionAnchorOf 同一口径
    if (stage === "meet") {
      return options.some((o) => guideOptionAnchorOf(packet, o.id) === "event-marriage-choice")
        ? ["event-marriage-choice"]
        : [];
    }
    return [];
  }
  if (packet.type === 3) {
    return options.some((o) => o.id.startsWith("child:refresh")) ? ["linggen-strengthen"] : [];
  }
  return [];
}

/**
 * 结算反馈：toast 与音效按「成功/失败/婉拒/未落定」分档（不改任何数值）。
 * rewardSfx="award"：本次结算出了 4 品以上重宝，成功音用重宝音替代普通 event，避免覆盖上面已播的 celebrate 音。
 */
function feedbackFor(
  state: { ok: boolean; text: string; declined: boolean; executed: boolean; payload: EventPayload },
  rewardSfx?: "award",
): void {
  const { ok, text, declined, executed, payload } = state;
  if (!executed) {
    // 未写盘（例如资源不足）：既不报成功也不报失败，只提示结算文本。
    toast(eventTextLabel(text) || "本次未执行。", "info");
    playSfx("error");
    return;
  }
  if (!ok || declined) {
    toast(eventTextLabel(text || payload.failureText) || "此事未成。", "error");
    playSfx(declined ? "cancel" : "error");
    return;
  }
  toast(eventTextLabel(text || payload.successText) || "已结算。", "success");
  playSfx(rewardSfx ?? "event");
}

/** 境界名（显示层只读；表里没有就留空，不影响任何结算）。 */
function realmNameOf(jinjie: number): string {
  try {
    const row = defaultGameConfig.row("lz_realm", jinjie) as { name?: unknown } | undefined;
    return typeof row?.name === "string" ? row.name : "";
  } catch {
    return "";
  }
}

export function EventPopupView({ ctx }: { ctx: WindowContext }): ReactElement {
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
  // V2.2 事件自动选择：与设置窗同源（localStorage 偏好），本窗只负责「开启时立刻结算本次」。
  const [autoPickOn, setAutoPickOn] = useState<boolean>(() => readUiPrefs().autoPickEvents);
  // 手操战斗中继（事件 6/16/22/30）：点了战斗档先切到内嵌战斗窗逐手打完，onFinish 回传战果再结算。
  const [battleStage, setBattleStage] = useState<{ plan: EventBattlePlan; optionId: string } | null>(null);
  // 第 12 轮：本次结算入账的战果卡（胜负印 + 战利品 chips），由结算前后快照差分得出，只展示不参与结算。
  const [payoff, setPayoff] = useState<PayoffView | null>(null);
  // R18 战斗速战：订阅偏好，选项文案与「需手操」标签随开关即时变（事件窗是 modal，设置窗开不到同时）。
  const prefs = useUiPrefs();
  /** 点窗外空白处时的动作（每次渲染更新）：有最高档就按它结算，否则返回 false 让外壳直接关窗。 */
  const backdropActionRef = useRef<() => boolean>(() => false);
  useEffect(() => {
    setEventBackdropHandler(() => backdropActionRef.current());
    return () => setEventBackdropHandler(null);
  }, []);
  const packet = current ?? initial;
  if (!packet || !packet.payload) {
    return (
      <div data-testid="event-empty" className="wx-bat-event">
        <EmptyState text="暂无事件。" />
      </div>
    );
  }
  const payload = packet.payload;
  /** 窗口缺省 deps（与结算回退同口径：默认配置 + 由包/存档要点派生的确定性种子，不用墙钟）。 */
  const coreDeps = { config: defaultGameConfig, rng: createSeededRandom(stableSeed(packet, ctx.data)) };
  const roleName = (id: number) => {
    const r = getRole1(ctx.data, id);
    return r ? (r.xing + r.ming) || ("#" + id) : ("#" + id);
  };
  // 涉事族人铭牌（头像 + 姓名 + 境界）。事件明细的默认分支原本只吐一串姓名（黑点列表），
  // 这里改画成铭牌，并把「纯姓名行」从明细里剔除——同一信息不出现两遍。
  const plates = eventRoleIdsOf(packet)
    .map((id) => {
      const r = getRole1(ctx.data, id);
      if (!r) return null;
      return {
        id,
        name: (r.xing + r.ming) || ("#" + id),
        realm: realmNameOf(Number(r.jinjie) || 0),
        role: {
          id: r.id,
          sex: r.sex,
          age: r.age,
          zhuyan: Number(r.zhuyan ?? 0),
          embryonic: Number(r.embryonic ?? 0),
        },
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);
  const plateNames = new Set(plates.map((p) => p.name));
  const lines = eventDetailLines(packet, roleName).filter((line) => !plateNames.has(line));
  // 第 14 轮：缘分相遇步展示对方资质卡（姓名/性别/年龄/境界/天资/灵根/印记/驻颜），只读 details.spouse。
  const spouseCard = spouseCardOf(packet, defaultGameConfig);
  const texts = resultTexts(payload, { applied, ok: okState, declined });
  const img = eventImgOf(packet);
  const kindTag = eventKindTag(packet);
  const seal = eventSealOf(packet);
  /**
   * 结算并刷新本屏（点选项 / 手操战斗打完共用的收口）。
   * battle 为手操战斗中继回传的战果：缺省时战斗事件由 applier 自动模拟。
   */
  const settlePick = (optionId: string, battle?: BattleRunResult) => {
    // 优先走集成注入的结算器（契约 §4：随机一律走注入 rng），并把「当前包」传进去——
    // 多步事件的下一步必须用上一步返回的包结算，不能再用首包。无注入时用
    // 「事件包 + 存档」派生的确定性种子（同包同档同结果），不用墙钟。
    const date = (ctx.data.base.year && ctx.data.base.month && ctx.data.base.day)
      ? { year: ctx.data.base.year, month: ctx.data.base.month, day: ctx.data.base.day }
      : { year: 1, month: 1, day: 1 };
    const injected = payload.onApply;
    // V2 §3.4：结算前先记一份宝物库存，结算后差分出「获得 4 品以上宝物」的高光。
    const stockBefore = baowuStockOf(ctx.data);
    // 第 12 轮：本次结算紧邻前后各取一份战利品只读快照（资源/道具/宝物/声势），差分出战果条。
    // 放在每次 settlePick 内部而不是打开弹窗时：多步事件的中间步扣费/入账不会串到末步战果里。
    const lootBefore = takeLootSnapshot(ctx.data);
    // P2-A 集成（P2 接口与边界 §6.1）：结算器抛错不得把窗口卡死。此前异常会中断本函数，
    // applied 保持 false、选项仍可点、玩家反复触发同一次崩溃，时间也因弹窗一直在而停住。
    // 现在把异常收成一条「结算失败」结果句并置为已结算态（选项收起），关闭按钮照常可用，
    // modalCount 由壳层按窗口栈自然归零；同时 console.error 留痕便于排查。
    const settled = settleOption({
      injected,
      packet,
      optionId,
      battle,
      failureText: payload.failureText,
      fallback: () => applyEventOption(
        { data: ctx.data, deps: coreDeps, date },
        packet,
        optionId,
        battle ? { battle } : undefined,
      ),
    });
    if (settled.error !== undefined) console.error("[events.popup] settlement threw", settled.error);
    const r: ApplyEventResult = settled.result;
    ctx.mutate(() => { /* 结算已直写 data 行 */ });
    // V2 §3.4：只有真的多出 4 品及以上的宝物才播金光（低品宝物不打扰）。
    // 放在多步事件的中间步之前：宝物一旦入库就该立刻播，不等最后一屏。
    const gains = highGradeGains(diffBaowuGains(stockBefore, ctx.data));
    const highlightedGain = gains.length > 0;
    if (highlightedGain) {
      const top = gains[0];
      celebrate("获得 " + top.name, top.pin + " 品重宝入库" + (gains.length > 1 ? "（另 " + (gains.length - 1) + " 件）" : ""));
    }
    const view = eventStepView(packet, r);
    // 婉拒档：所有婉拒选项都带 applySpec.decline（内置 9 类与四条领域线一致），
    // 从包本身就能判定，不依赖结算器改变 ok 语义。
    const pickedOpt = payload.options.find((o) => o.id === optionId);
    const isDecline = !!(pickedOpt?.applySpec as { decline?: boolean } | undefined)?.decline;
    // 「是否真的落定」以幂等闸为准，而不是无条件 true：资源不足这类没写盘的失败不算落定，
    // 选项要留着让玩家换个档再试（apply.ts 的幂等闸注释承诺了这条重试通道）。
    const executed = wasExecuted(isEventPacketSettled(packet), r, payload.requiresPlayerChoice);
    const nextPacket = carryOnApply(view.packet, injected);
    setCurrent(nextPacket);
    // 第 48 批：换屏（同包结算除外）时把新包回写窗口栈，外壳关闭钮锚点按最新阶段计算
    if (nextPacket !== packet) ctx.updatePayload?.(nextPacket);
    setResult(view.result);
    setApplied(view.settled && executed);
    setOkState(r.ok);
    setDeclined(isDecline);
    // 第 12 轮：战果卡只在「本屏真的落定且结算未抛错」时提交；中间步（换屏）清空。
    // 战斗档胜负都出卡（胜金印/败朱砂印，战利品仍只列正增量）；非战斗有正向入账才出「收获」卡。
    const lootItems = diffLootGains(lootBefore, takeLootSnapshot(ctx.data));
    const payoffView = (view.settled && executed && settled.error === undefined)
      ? payoffOf({ battle: isBattleOption(packet.type, pickedOpt), ok: r.ok, declined: isDecline, items: lootItems })
      : null;
    setPayoff(payoffView);
    // 引导动作收口（P3）：本包的动作选项（婚礼大宴档 / 祈求根基）确实结算了才通知宿主推进。
    // 判据用 executed（真的写盘/落定）而不是 view.settled：`child:refresh` 是多步事件，
    // 结算器返回 next=true 的下一屏，eventStepView 会给出 settled=false，用 settled 会漏推。
    // 窗口不自己改 yindao——必须经宿主统一 mutate + flush + bump。
    if (executed && guideOptionAnchorOf(packet, optionId) !== undefined) {
      ctx.guideAction?.({ windowId: "events.popup", eventType: packet.type, anchors: [...guideActionAnchorsOf(packet)] });
    }
    // P3-C：成功/失败/婉拒/未落定分档给 toast 与音效；多步中间步（未 settled）只给轻提示。
    if (!view.settled) {
      playSfx(highlightedGain ? "award" : "click");
      return;
    }
    feedbackFor({ ok: r.ok, text: view.result ?? "", declined: isDecline, executed, payload }, highlightedGain ? "award" : undefined);
  };
  /**
   * 点选项入口（手操战斗）：战斗档（6/16/22/30 的出手档）先切到内嵌战斗窗，逐手打完把战果回传
   * settlePick 再结算；婉拒 / 避战 / 缺名单的包直接走 settlePick（缺名单时由 applier 给失败文案）。
   * R18 战斗速战：偏好开启时，非关键战（非首猎 / 非高危除恶 / 非兽潮）直接走
   * settlePick（applier 内自动模拟），不再切战斗窗——结果屏、战果卡、音效与原路径一致；
   * 不额外发「速战」提示：结算成功/失败由 feedbackFor 统一给一条，提前宣告「已结算」会在
   * 结算失败时骗玩家。
   */
  const onPick = (optionId: string): void => {
    // 记住玩家手动选择的档位：自动选择以后按同一档位挑选项（资源不足时自动顺延下一档）。
    const tier = optionTierOf(packet, optionId);
    if (tier !== null && readUiPrefs().autoPickTier !== tier) updateUiPrefs({ autoPickTier: tier });
    const date = (ctx.data.base.year && ctx.data.base.month && ctx.data.base.day)
      ? { year: ctx.data.base.year, month: ctx.data.base.month, day: ctx.data.base.day }
      : { year: 1, month: 1, day: 1 };
    const plan = eventBattlePlanOf({ data: ctx.data, deps: coreDeps, date }, packet, optionId);
    if (plan) {
      playSfx("click");
      if (battleQuickDecision(packet, readUiPrefs()) === "quick") {
        settlePick(optionId);
        return;
      }
      setBattleStage({ plan, optionId });
      return;
    }
    settlePick(optionId);
  };
  /**
   * 自动选择开关：开启即按同一套规则选中本次（并记住偏好，此后同类事件不再弹窗）。
   * 引导要玩家亲手点的包（组2 缘分 / 组4 孕育 / 开局引导期）不渲染此开关——自动选会把引导要点的档位跳过去。
   */
  const onToggleAutoPick = (): void => {
    const next = !autoPickOn;
    setAutoPickOn(next);
    updateUiPrefs({ autoPickEvents: next });
    playSfx("click");
    if (!next) return;
    const id = autoChoiceId(packet, { preferredTier: readUiPrefs().autoPickTier });
    // 自动选择＝自动开打：直接走结算器内的自动模拟，不切战斗窗（否则「自动」还要玩家手点）。
    if (id) settlePick(id);
    else toast("本次事件没有可自动选择的选项。", "info");
  };
  backdropActionRef.current = () => {
    if (applied || battleStage) return false;
    const id = highestTierChoiceId(packet);
    if (id === null) return false;
    onPick(id);
    return true;
  };
  if (battleStage) {
    const stage = battleStage;
    const battlePayload = {
      kind: stage.plan.kind,
      title: stage.plan.title,
      subtitle: stage.plan.subtitle,
      roleIds: stage.plan.roleIds,
      enemies: stage.plan.enemies,
      onFinish: (finish: ZhandouFinish) => {
        // 一次性闸门（跳过 / 收起 / 弹窗被关卸载兜底）触发后回传战果：先收起战斗舞台再结算。
        setBattleStage(null);
        settlePick(stage.optionId, finish.result);
      },
    };
    return (
      <div data-testid="event-battle-stage" data-event-type={packet.type} className="wx-bat-event">
        <header className="wx-bat-event-head">
          <span className="wx-bat-event-seal" data-tone={seal.tone}>{seal.text}</span>
          <h2 className="wx-bat-event-title">{stage.plan.title}</h2>
        </header>
        <p className="wx-bat-event-body">
          {"手操战斗：在下方战斗窗调整阵位后点底部「开战」，逐手看完（可倍速或跳过），演出结束后再点底部「结束战斗，结算战果」；未开战收起则返回选项、不结算。"}
        </p>
        <ZhandouWindow
          ctx={{
            data: ctx.data,
            mutate: ctx.mutate,
            close: () => setBattleStage(null),
            open: ctx.open,
            payload: battlePayload,
            refresh: ctx.refresh,
          }}
          deps={coreDeps}
          embedded
          onEmbeddedFinish={() => setBattleStage(null)}
        />
      </div>
    );
  }
  const showAutoPick = !applied && payload.requiresPlayerChoice !== false
    && payload.options.length > 0 && !blockedByGuide(packet, ctx.data);
  /*
   * R18 战斗速战（展示层，与 onPick 的分流同一数据源）：
   * - 速战开启 + 非关键战：战斗档文案改写成「速战：自动模拟，直接出战果」，不承诺战斗窗；
   * - 速战开启 + 关键战（首猎 / 高危除恶 / 兽潮）：文案不动，挂「需手操」标签——有标签 = 速战也替你打不了；
   * - 速战关闭：文案、标签都不出现，与 R18 之前逐字一致（默认偏好下界面零变化）。
   */
  const quickOn = prefs.battleQuickResolve;
  const battleDecision = battleQuickDecision(packet, prefs);
  const battleKeyTag = quickOn ? battleKeyTagOf(packet) : "";
  return (
    <div data-testid="event-popup" data-event-type={packet.type} className="wx-bat-event">
      {img > 0 ? (
        <ArtImg
          art={eventArt(img)}
          alt={payload.title}
          className="wx-bat-event-banner"
        />
      ) : (
        /*
          无图事件：水墨题头（事件类型印章 + 事件名）。原来这里只有一行 h2，
          壳层标题栏再写一个「事件」，读起来像两个标题；现在把类型印章并进题头，
          与有图事件的「图 + 标题」视觉重量对齐。
        */
        <header className="wx-bat-event-head" data-testid="event-head">
          <span className="wx-bat-event-seal" data-tone={seal.tone}>{seal.text}</span>
          <h2 className="wx-bat-event-title">{payload.title}</h2>
          {kindTag ? <span className="wx-bat-event-kind"><Tag tone="gold">{kindTag}</Tag></span> : null}
        </header>
      )}
      {img > 0 ? (
        <h2 className="wx-bat-event-title">
          {payload.title}
          {kindTag ? <span className="wx-bat-event-kind"><Tag tone="gold">{kindTag}</Tag></span> : null}
        </h2>
      ) : null}
      <p className="wx-bat-event-body">{payload.body}</p>
      {spouseCard ? (
        <Card
          title="有缘人"
          tone="paper"
          padding="sm"
          className="wx-bat-spouse-card"
          testId="event-spouse-card"
          extra={spouseCard.zhuyan ? <Tag tone="gold" className="wx-bat-spouse-zhuyan">已驻颜</Tag> : undefined}
        >
          <div className="wx-bat-spouse-head">
            <Avatar role={spouseCard.avatar} size={56} alt={spouseCard.name} className="wx-bat-spouse-avatar" />
            <div className="wx-bat-spouse-id">
              <div className="wx-bat-spouse-name-row">
                <span className="wx-bat-spouse-name" data-testid="event-spouse-name">{spouseCard.name}</span>
              </div>
              <div className="wx-bat-spouse-tags">
                <Tag tone="ink">{spouseCard.sexText}</Tag>
                <Tag tone="muted">{spouseCard.ageText}</Tag>
              </div>
            </div>
          </div>
          <DescList
            dense
            className="wx-bat-spouse-desc"
            testId="event-spouse-desc"
            items={[
              { label: "境界", value: spouseCard.realmName },
              { label: "天资", value: spouseCard.tianzText, hint: spouseCard.tianzTierText || undefined },
              { label: "灵根", value: spouseCard.bodyText },
              { label: "印记", value: spouseCard.stampText },
            ]}
          />
        </Card>
      ) : null}
      {plates.length > 0 ? (
        <div className="wx-bat-event-roles" data-testid="event-roles" aria-label="涉事族人">
          {plates.map((p) => (
            <span key={p.id} className="wx-bat-event-role" data-testid={"event-role-" + p.id}>
              <Avatar role={p.role} size={32} alt={p.name} className="wx-bat-event-role-avatar" />
              <span className="wx-bat-event-role-name">{p.name}</span>
              {p.realm ? <Tag tone="ink" className="wx-bat-event-role-realm">{p.realm}</Tag> : null}
            </span>
          ))}
        </div>
      ) : null}
      {lines.length > 0 ? (
        <ul aria-label="事件明细" className="wx-bat-event-lines">
          {lines.map((line, i) => (<li key={i}>{eventTextLabel(line)}</li>))}
        </ul>
      ) : null}
      {showAutoPick ? (
        <div
          className="wx-bat-event-autopick"
          data-testid="event-auto-pick"
          title="开启后立即按规则结算本次，此后需要抉择的事件不再弹窗，只写一条主屏动态。"
        >
          <span className="wx-bat-event-autopick-title">自动选择</span>
          <span className="wx-bat-event-autopick-hint">开启即结算本次</span>
          <label className="wx-sys-switch" aria-label="事件自动选择">
            <input
              type="checkbox"
              data-testid="event-auto-pick-switch"
              checked={autoPickOn}
              onChange={onToggleAutoPick}
              aria-label="事件自动选择"
            />
            <span className="wx-sys-switch-track" aria-hidden="true" />
          </label>
        </div>
      ) : null}
      {(!applied) ? (
        <div aria-label="事件选项" className="wx-bat-event-options">
          {payload.options.map((opt, i) => {
            const meta = parseChoiceMeta(opt);
            // 战斗类选项（猎兽 / 切磋 / 除恶 / 访敌）给出预估胜率，便于玩家权衡是否出手；结果按同一签名缓存。
            const winRate = battleWinRateOf(ctx.data, defaultGameConfig, packet, opt.id);
            const hasTags = winRate !== null || meta.rate !== null || meta.costs.length > 0 || meta.gains.length > 0 || meta.notes.length > 0;
            const isFight = isBattleOption(packet.type, opt);
            return (
              <button
                key={opt.id}
                type="button"
                className="wx-bat-event-choice"
                data-tone={meta.tone}
                data-testid={"event-option-" + opt.id}
                data-guide-id={guideOptionAnchorOf(packet, opt.id)}
                data-battle-mode={quickOn && isFight ? battleDecision : undefined}
                disabled={!!opt.disabled}
                title={opt.disabled ? opt.disabledReason : undefined}
                aria-disabled={opt.disabled || undefined}
                onClick={() => onPick(opt.id)}
              >
                <span className="wx-bat-event-choice-main">
                  <span className="wx-bat-event-choice-seal" aria-hidden="true">{i + 1}</span>
                  <span className="wx-bat-event-choice-label">
                    {isFight ? battleChoiceLabel(opt.label, battleDecision) : opt.label}
                  </span>
                  {battleKeyTag && isFight ? (
                    <span
                      className="wx-tag wx-tag-warn wx-bat-event-choice-key"
                      data-testid={"event-key-battle-" + opt.id}
                    >
                      {battleKeyTag + " · 需手操"}
                    </span>
                  ) : null}
                  <Glyph name="chevron-right" size={16} className="wx-bat-event-choice-arrow" />
                </span>
                {hasTags ? (
                  <span className="wx-bat-event-choice-tags">
                    {winRate !== null ? (
                      <span data-testid={"event-win-rate-" + opt.id}>
                        <Tag tone={battleWinRateTone(winRate)}>{"胜率约 " + winRate + "%"}</Tag>
                      </span>
                    ) : meta.rate !== null ? (
                      <Tag tone={meta.rateTone}>成功率 {meta.rate}%</Tag>
                    ) : null}
                    {meta.costs.map((c) => (
                      <CostLabel
                        key={"cost-" + c.type}
                        icon={iconForResource(c.type)}
                        amount={c.amount}
                        unit={c.label}
                        className="wx-bat-event-choice-cost"
                      />
                    ))}
                    {meta.gains.map((g) => (
                      <Tag key={"gain-" + g} tone={g.includes("-") || g.includes("−") ? "warn" : "info"}>{g}</Tag>
                    ))}
                    {meta.notes.map((n) => (
                      <span key={"note-" + n} className="wx-bat-event-choice-note">{n}</span>
                    ))}
                  </span>
                ) : null}
                {opt.disabled && opt.disabledReason ? (
                  <span className="wx-bat-event-choice-reason">{opt.disabledReason}</span>
                ) : null}
              </button>
            );
          })}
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
      {texts.success ? (<p data-testid="event-success" className="wx-bat-event-result">{eventTextLabel(texts.success)}</p>) : null}
      {texts.failure ? (<p data-testid="event-failure" className="wx-bat-event-result wx-bat-event-result-fail">{eventTextLabel(texts.failure)}</p>) : null}
      {result ? (<p role="status" aria-live="polite" className="wx-bat-event-note">{eventTextLabel(result)}</p>) : null}
      {/*
        第 12 轮：战果卡。放在结果文案之后，作为结算的最后一拍——金印「胜·战果」配逐枚亮起的
        战利品 chips（兽尸 ×2、仙晶 +24、声势 +12）；败北为朱砂印「败·战报」；非战斗正向入账为
        「得·收获」。chips 只列正增量，由结算前后快照差分得出，不改任何事件文本与数值。
      */}
      {payoff ? (
        <section
          className="wx-bat-payoff"
          data-testid="event-payoff"
          data-outcome={payoff.outcome}
          aria-label={payoff.title}
        >
          <header className="wx-bat-payoff-head">
            <span className="wx-bat-payoff-seal" aria-hidden="true">{payoff.seal}</span>
            <span className="wx-bat-payoff-title">{payoff.title}</span>
          </header>
          {payoff.items.length > 0 ? (
            <ul className="wx-bat-payoff-loot" data-testid="event-payoff-loot" aria-label="战利品">
              {payoff.items.map((item, i) => (
                <li
                  key={item.key}
                  className="wx-bat-payoff-chip"
                  data-testid={"event-payoff-chip-" + item.key}
                  data-kind={item.kind}
                  style={{ "--wx-payoff-i": String(i) } as CSSProperties}
                >
                  <span className="wx-bat-payoff-chip-name">{item.name}</span>
                  <span className="wx-bat-payoff-chip-delta">{lootDeltaText(item)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="wx-bat-payoff-empty" data-testid="event-payoff-empty">{payoff.emptyText}</p>
          )}
        </section>
      ) : null}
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
