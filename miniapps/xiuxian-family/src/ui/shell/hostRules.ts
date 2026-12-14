/**
 * 壳层宿主规则（B）：开局向导打开条件、加速剩余时间格式化、ctx.activateAcceleration 接线。
 *
 * 全部是纯函数/纯适配，方便在 Node 下断言，也避免把业务判断散落在 App.tsx 的渲染里。
 * 口径出处：P3-内部接口约定 §4「B 壳层接线」。
 */
import { familyGoals } from "../../core/goals.js";
import type { SaveData } from "../../core/types.js";

/**
 * 开局判定所需的最小存档视图（结构化，测试可传真实 SaveData 或裁剪对象）。
 * 只看三处：族长指针 shijiaInfo.jzId、成员表 roleInfo1.objs、开局引导进度 config.guideId。
 */
export interface OpeningDataView {
  shijiaInfo?: { jzId?: unknown } | null;
  roleInfo1?: { objs?: Record<string, unknown> | null } | null;
  config?: { guideId?: unknown } | null;
}

function finiteNum(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/**
 * 存档里是否真的「有老祖」：jzId 必须指向 roleInfo1.objs 里一条真实的成员行。
 *
 * 为什么不能只看 jzId>0：默认新档 shijiaInfo.jzId 是模板占位值 1（对齐原作 XXSJMotherm 静态默认对象），
 * 而 roleInfo1.objs 是空的，没有任何 id 为 1 的成员。只判 jzId>0 会把「全新档」误判成「已建族」，
 * 于是首次进入直接落到空族谱的主界面，开局三页永不出现（P3 首轮实测即此现象）。
 * 这一口径与 core/roster.createAncestor 的幂等守卫同源（它也是「jzId 对应行存在」才复用）。
 */
export function hasAncestorRole(data: OpeningDataView | null | undefined): boolean {
  const jzId = finiteNum(data?.shijiaInfo?.jzId);
  if (!(jzId > 0)) return false;
  const objs = data?.roleInfo1?.objs;
  if (!objs || typeof objs !== "object") return false;
  return objs[String(jzId)] !== undefined && objs[String(jzId)] !== null;
}

/**
 * 开局是否已走完：既要真有老祖，也要三页流程已收口（completeOpening 置 config.guideId=1）。
 *
 * 只认「有老祖」会漏掉半途存档——页一落盘后刷新，jzId 已是真实成员、roleInfo1 也非空，
 * 但字辈与图腾都没落盘（guideId 仍为 0，jzttInfo.id 仍为 0）。那种档若判为「已开局」，
 * 玩家回到主界面却没有任何入口补完图腾，等于卡死。故 guideId>=1（含 1000 完成档）才算完成。
 */
export function isOpeningCompleted(data: OpeningDataView | null | undefined): boolean {
  if (!hasAncestorRole(data)) return false;
  return finiteNum(data?.config?.guideId) >= 1;
}

/**
 * 开局向导只在「开局未完成」且没有其它窗口时打开。
 * - 全新默认档（jzId 占位但无成员、guideId=0）→ 打开，第一次进入即角色创建；
 * - 页一已建人、页二字辈已写、页三图腾已选（guideId>=1）→ 不打开，刷新不重弹；
 * - 半途档（有成员但 guideId=0）→ 打开，向导从页二续做，createAncestor 幂等复用已有老祖，不重复建人；
 * - 设置重置（SaveStore.clear 恢复默认快照）→ 重新打开。
 * 未提供存档（null）视作「尚未开局」，与本函数旧行为一致，且只在会话未就绪时发生。
 */
export function shouldOpenStartWizard(
  data: OpeningDataView | null | undefined,
  stackEmpty: boolean,
): boolean {
  if (!stackEmpty) return false;
  return !isOpeningCompleted(data);
}

/** 加速剩余时间显示：mm:ss（向下取整到秒，负数/非法值按 0）。 */
export function formatAccelRemaining(ms: number): string {
  const safe = typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? ms : 0;
  const totalSeconds = Math.floor(safe / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const pad = (v: number): string => (v < 10 ? "0" + v : String(v));
  return pad(minutes) + ":" + pad(seconds);
}

/** 加速是否处于进行中（qTime 剩余 > 0）。 */
export function accelActive(remainingMs: number): boolean {
  return typeof remainingMs === "number" && Number.isFinite(remainingMs) && remainingMs > 0;
}

/**
 * 开局引导第 1 组收口时是否应自动让时间开始流动（V2.3 体验打磨）：
 * - 只在第 1 组收口（跳过或走完第 13 步）时触发；组 2..6 跳过不触发（此时玩家可能自己停过表）；
 * - 第 1 组确实已收口（guideGroup1Done）才算；
 * - 存档还停在默认停表态（base.stopGame 为 true/1）才恢复——玩家自己点过继续/暂停的不覆盖。
 */
export interface GuideEndTimeView {
  base?: { stopGame?: unknown } | null;
  config?: { guideId?: unknown } | null;
}

export function shouldAutoStartTimeAfterGuideEnd(
  data: GuideEndTimeView | null | undefined,
  endedGroup: number,
  guideGroup1Done: boolean,
): boolean {
  if (endedGroup !== 1) return false;
  if (!guideGroup1Done) return false;
  const stop = data?.base?.stopGame;
  return stop === true || stop === 1;
}

/**
 * 主屏「家族初立」提示是否显示（V2.3 体验打磨）：
 * 开局已完成、当前没有引导层、族谱里恰好 1 位在世且非胚胎成员（刚建族、还没添丁）时给一句方向提示；
 * 一旦添丁（成员行 > 1）或成员身故/被引导占用即消失，不写任何存档。
 */
export function shouldShowStartHint(
  data: { roleInfo1?: { objs?: Record<string, unknown> } } | null | undefined,
  guideActive: boolean,
): boolean {
  if (guideActive) return false;
  const rows = Object.values(data?.roleInfo1?.objs ?? {});
  if (rows.length !== 1) return false;
  const only = rows[0] as { death?: unknown; embryonic?: unknown } | undefined;
  return !!only && !Number(only.death) && !Number(only.embryonic);
}

/** 主屏「下一目标」条的只读视图（App 渲染用，不写存档）。 */
export interface MainGoalChip {
  stageId: string;
  title: string;
  /** 当前阶段未达成的要求摘要，如「在世族人 5 / 10 · 最高境界 8 / 10」。 */
  detail: string;
}

/**
 * 主屏「下一目标」条（体验打磨第 19 批）：
 * 开局完成后常驻展示当前阶段与未达成要求的 cur / need，点开即看家族目标面板。
 * 引导中、家族初立提示占位、灭族或五阶段全达成时返回 null（不占主屏）。
 */
export function mainGoalChip(
  data: SaveData | null | undefined,
  guideActive: boolean,
  startHintVisible: boolean,
): MainGoalChip | null {
  if (!data || guideActive || startHintVisible) return null;
  const goals = familyGoals(data);
  if (goals.extinct || !goals.current) return null;
  const unmet = goals.current.requirements.filter((r) => !r.done);
  if (unmet.length === 0) return null;
  return {
    stageId: goals.current.id,
    title: goals.current.title,
    detail: unmet.map((r) => r.label + " " + r.cur + " / " + r.need).join(" · "),
  };
}

/** 主屏「族谱题签」的只读视图（体验打磨第 22 批，二轮 P2-1：少人时主屏大片留白无内容）。 */
export interface FamilySummaryChip {
  /** 氏族名（「王氏」；取不到姓时回退「家族」）。 */
  clan: string;
  /** 传承代数（≥1）。 */
  generation: number;
  /** 在世人数（不含胚胎）。 */
  alive: number;
  /** 家族声势（shijiaInfo.impetus；与家族评价窗「声势」同口径）。 */
  impetus: number;
}

/**
 * 主屏「族谱题签」：只读摘要，叠在左上角目标条下方（非按钮，不拦家谱拖拽与点选）。
 * - 无存档、引导中、初立提示占位、成员表为空时返回 null；
 * - 族长指针指不到真实成员行时退回最早入谱的成员（id 最小），仍无则 null；
 * - 口径与「家族编年史」一致：代数取成员 tabId 最大值，在世＝未故且非胚胎。
 */
export function familySummary(
  data: SaveData | null | undefined,
  guideActive: boolean,
  startHintVisible: boolean,
): FamilySummaryChip | null {
  if (!data || guideActive || startHintVisible) return null;
  const objs = data.roleInfo1?.objs ?? {};
  const jzId = finiteNum(data.shijiaInfo?.jzId);
  const rows = Object.values(objs);
  // 族长指针可能指向已被移出成员表的旧 id：指不到实体时退回最早入谱的成员（id 最小）。
  // 注意不能退回 shijiaInfo.firstId——那是 lz_frist 模板行 id，不是成员 id。
  const founder =
    (jzId > 0 ? objs[String(jzId)] : undefined) ??
    rows.reduce<(typeof rows)[number] | undefined>((min, r) => (min === undefined || r.id < min.id ? r : min), undefined);
  if (!founder) return null;
  const xing = typeof founder.xing === "string" ? founder.xing.trim() : "";
  const generation = Math.max(1, rows.reduce((max, r) => Math.max(max, finiteNum(r?.tabId)), 0));
  const alive = rows.filter((r) => !Number(r?.death) && Number(r?.embryonic) !== 1).length;
  return {
    clan: xing ? xing + "氏" : "家族",
    generation,
    alive,
    impetus: finiteNum(data.shijiaInfo?.impetus),
  };
}

/** App 注入 ctx.activateAcceleration 所需的最小宿主形状（GameSession 满足它）。 */
export interface AccelerationHost {
  tryActivateAcceleration(): boolean;
  flush?: () => void;
}

/**
 * ctxFor 的 activateAcceleration 实现：成功后 bump（并 flush 落盘），失败返回 false 不刷新。
 * 与 P3-内部接口约定 §4「成功后 bump+flush」一致。
 */
export function activateAccelerationVia(
  host: () => AccelerationHost | null,
  onBump: () => void,
): boolean {
  const current = host();
  const ok = current?.tryActivateAcceleration() ?? false;
  if (!ok) return false;
  current?.flush?.();
  onBump();
  return true;
}
