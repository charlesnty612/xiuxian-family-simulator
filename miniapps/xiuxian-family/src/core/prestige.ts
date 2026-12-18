/**
 * 家族评价与声势：登记接口（婚礼/事件/对手等来源只调 addImpetus，本轮不接具体来源）、
 * 升阶判定与领奖复用 settlement.pingjiaUp（lz_clan_title 30 阶按 impetus 门槛升 titId，
 * award 对表发放：type2 仙晶、type3 推演点；升阶不扣声势，单机本地直发不做广告三倍）。
 */
import type { GameConfig } from "./configRuntime.js";
import { pingjiaUp } from "./settlement.js";
import type { SaveData } from "./types.js";

export interface PrestigeDeps { config: GameConfig; rng: unknown }

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/**
 * 声势登记：delta 可正可负（来源：婚礼、事件、对手胜负等由各业务线调用），
 * impetus 下限钳 0（与 pingjiaUp 原文钳制一致）。
 */
export function addImpetus(data: SaveData, delta: number): number {
  if (!Number.isFinite(delta)) return numOf(data.shijiaInfo.impetus);
  data.shijiaInfo.impetus = Math.max(0, numOf(data.shijiaInfo.impetus) + delta);
  return data.shijiaInfo.impetus;
}

export function currentTitleRow(data: SaveData, deps: PrestigeDeps) {
  return deps.config.row("lz_clan_title", numOf(data.shijiaInfo.titId));
}

/** 下一阶行；已满 30 阶返回 undefined。 */
export function nextTitleRow(data: SaveData, deps: PrestigeDeps) {
  return deps.config.row("lz_clan_title", numOf(data.shijiaInfo.titId) + 1);
}

/** 是否可升阶（impetus >= 下一阶门槛）。 */
export function canPromotePrestige(data: SaveData, deps: PrestigeDeps): boolean {
  const next = nextTitleRow(data, deps);
  if (!next) return false;
  return numOf(data.shijiaInfo.impetus) >= numOf(next.impetus);
}

/** 阶内星数 1–5（直取当前行 star）。 */
export function prestigeStars(data: SaveData, deps: PrestigeDeps): number {
  const row = currentTitleRow(data, deps);
  return row ? numOf(row.star) : 0;
}

/** 把 award 串（"2|50|3|50"）解析为 [资源类型, 数量] 对数组（仅供展示）。 */
export function parseTitleAward(v: unknown): Array<[number, number]> {
  if (typeof v !== "string" || v.length === 0) return [];
  const parts = v.split("|").map((s) => parseInt(s, 10));
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const t = parts[i] as number;
    const c = parts[i + 1] as number;
    if (Number.isFinite(t) && Number.isFinite(c)) out.push([t, c]);
  }
  return out;
}

export interface PromoteResult {
  upped: boolean;
  reason?: string;
  /** 本次实际到账（按新阶 award 对表）。 */
  gained?: Array<[number, number]>;
  awardText?: string;
}

/**
 * 评价升阶领奖（复用 settlement.pingjiaUp）：impetus 达门槛才升一阶并按新阶 award 直发
 * （仙晶/推演点本地直发，不做广告三倍）；未达/已满阶返回失败不改档。
 */
export function promotePrestige(data: SaveData, deps: PrestigeDeps): PromoteResult {
  const before = { diamond: numOf(data.base.diamond), tuiyan: numOf(data.base.tuiyan), gold: numOf(data.base.gold), shenyuan: numOf(data.base.shenyuan) };
  const next = nextTitleRow(data, deps);
  if (!next) return { upped: false, reason: "评价已至最高阶" };
  const r = pingjiaUp(data, deps as never);
  if (!r.upped) return { upped: false, reason: "声势未达下一阶门槛" };
  const gained: Array<[number, number]> = [];
  const after = { diamond: numOf(data.base.diamond), tuiyan: numOf(data.base.tuiyan), gold: numOf(data.base.gold), shenyuan: numOf(data.base.shenyuan) };
  const diffs: Array<[number, number, keyof typeof before]> = [
    [2, after.diamond - before.diamond, "diamond"],
    [3, after.tuiyan - before.tuiyan, "tuiyan"],
    [1, after.gold - before.gold, "gold"],
    [4, after.shenyuan - before.shenyuan, "shenyuan"],
  ];
  for (const [t, d] of diffs) if (d !== 0) gained.push([t, d]);
  return { upped: true, gained, awardText: r.awardText };
}

export interface AutoPromoteResult {
  /** 本次自动升阶的次数（0 = 声势未达下一阶门槛或已满阶）。 */
  ups: number;
  /** 升阶后的评价阶。 */
  titId: number;
  /** 各阶奖励合并后的资源增量。 */
  gained: Array<[number, number]>;
}

/**
 * 声势达标自动连升并领奖（PLAYABLE_BALANCE.autoPrestige 开启时由每日结算调用）：
 * 反复复用 promotePrestige，直到声势不足下一阶门槛或已至最高阶；不扣声势、奖励按阶直发。
 * 上限 60 次防止任何异常数据导致死循环（表内共 30 阶）。
 */
export function autoPromotePrestige(data: SaveData, deps: PrestigeDeps): AutoPromoteResult {
  let ups = 0;
  const gained: Array<[number, number]> = [];
  for (let i = 0; i < 60; i++) {
    const r = promotePrestige(data, deps);
    if (!r.upped) break;
    ups += 1;
    if (r.gained) for (const [t, c] of r.gained) gained.push([t, c]);
  }
  return { ups, titId: numOf(data.shijiaInfo.titId), gained };
}
