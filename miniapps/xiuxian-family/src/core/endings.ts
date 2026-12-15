/**
 * 家族结局（可玩性重做 · 第 3 阶段）：两支——传承结局（长线目标）与灭族结局（失败态）。
 *
 * 口径（本地新增，原作没有终局系统）：
 * - 传承：立族满 LEGACY_END_YEAR 年（base.year 计数）且族中仍有在世成员；
 * - 灭族：在世成员为 0（death=0 且 embryonic=0）且胚胎表为空，且族谱里曾有人（避免空档误判）；
 * - 一次性：达成时把年份写进 base.endingLegacy / base.endingExtinct（沿用既有 base 分键，不新增分键、
 *   不改 43 分键键名）；之后再判定不再重复触发；灭族优先于传承（互斥：一个要活人一个要无人）。
 * - 结局达成后可继续经营（传承）或重开新档（灭族）；本模块只判定，不碰 UI/时钟。
 */
import type { GameConfig } from "./configRuntime.js";
import { crisisEndingLine, crisisEndingNote, crisisStageOf } from "./crisis.js";
import { factionEndingLine, factionEndingNote, factionIdOf } from "./faction.js";
import type { SaveData } from "./types.js";

/** 传承结局门槛：立族满 100 年。 */
export const LEGACY_END_YEAR = 100;

/** base 分键内的结局标记字段（值为达成时的家族年数；0/缺省＝未达成）。 */
export const ENDING_LEGACY_FIELD = "endingLegacy";
export const ENDING_EXTINCT_FIELD = "endingExtinct";

export type EndingKind = "legacy" | "extinct";

export interface EndingInfo {
  kind: EndingKind;
  /** 达成时的家族年数 */
  year: number;
  title: string;
  body: string;
  /** 结局窗要点（标签 + 值） */
  lines: Array<{ label: string; value: string }>;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function aliveMembers(data: SaveData): Array<{ jinjie?: unknown }> {
  return Object.values(data.roleInfo1.objs).filter((r) => r && !num(r.death) && !num(r.embryonic));
}

function embryoCount(data: SaveData): number {
  return Object.keys(data.embryonicRole?.objs ?? {}).length;
}

function realmNameOf(config: GameConfig, jinjie: number): string {
  try {
    const row = config.row("lz_realm", jinjie) as { name?: unknown } | undefined;
    return typeof row?.name === "string" && row.name !== "" ? row.name : "境 " + jinjie;
  } catch {
    return "境 " + jinjie;
  }
}

function maxJinjieOf(list: ReadonlyArray<{ jinjie?: unknown }>): number {
  let max = 0;
  for (const r of list) {
    const v = num(r.jinjie);
    if (v > max) max = v;
  }
  return max;
}

/**
 * 当前存档的结局视图（已达成哪一支就返回哪一支；灭族优先）。无结局返回 null。
 * 只读存档，不写标记。
 */
export function endingInfoOf(data: SaveData, config: GameConfig): EndingInfo | null {
  const year = num(data.base.year);
  const extinctYear = num(data.base[ENDING_EXTINCT_FIELD]);
  if (extinctYear > 0) {
    const all = Object.values(data.roleInfo1.objs);
    const maxJ = maxJinjieOf(all);
    const realm = realmNameOf(config, maxJ);
    return {
      kind: "extinct",
      year: extinctYear,
      title: "灭族结局 · 香火断绝",
      body: "第 " + String(extinctYear) + " 年，族中最后一人也已故去，一脉香火就此断绝。族谱共录 "
        + String(all.length) + " 人，生前最高修至「" + realm + "」。",
      lines: [
        { label: "家族年数", value: String(extinctYear) + " 年" },
        { label: "入谱族人", value: String(all.length) + " 人" },
        { label: "曾达最高境界", value: realm },
        // 第 4 批 R19：只在族中确实应过劫时追加大劫一行（未应劫的灭族结局不写「未应劫」）。
        ...(crisisStageOf(data) !== 0 ? [crisisEndingLine(data)] : []),
        // 第 4 批 R20：定过志向的灭族结局追加「家族志向」一行；未定志不写。
        // 晚于灭族年份的脏数据不改写落款（按「未立志」）。
        ...(factionIdOf(data) !== null ? [factionEndingLine(data, extinctYear)] : []),
      ],
    };
  }
  const legacyYear = num(data.base[ENDING_LEGACY_FIELD]);
  if (legacyYear > 0) {
    const alive = aliveMembers(data);
    const maxJ = maxJinjieOf(alive);
    const realm = realmNameOf(config, maxJ);
    return {
      kind: "legacy",
      year: legacyYear,
      title: "传承结局 · 百年世家",
      // 第 4 批 R19：结局只追加「百年大劫」一行与一句正文（纯读 crisis 状态），
      // 不改 kind、不改触发条件——旧存档没有 crisis 字段时落款为「未应劫」。
      // 第 4 批 R20：追加家族志向（百年封卷后才补选的志向不改写落款，见 factionEndingLine 的 byYear）。
      body: "家族自第 1 年立族，至今已传承 " + String(legacyYear) + " 载。族中 " + String(alive.length)
        + " 人安居，最高修至「" + realm + "」。" + factionEndingNote(data, legacyYear) + crisisEndingNote(data) + "此后山高水长，家族仍可继续经营。",
      lines: [
        { label: "家族年数", value: String(legacyYear) + " 年" },
        { label: "在世族人", value: String(alive.length) + " 人" },
        { label: "最高境界", value: realm },
        { label: "当前年份", value: String(year) + " 年" },
        crisisEndingLine(data),
        // 第 4 批 R20：家族志向一行（纯读 faction 状态；未定志落款「未立志」）。
        factionEndingLine(data, legacyYear),
      ],
    };
  }
  return null;
}

/**
 * 每日结算后调用：命中新结局时写入 base 标记并返回该结局（供宿主弹结局窗）；
 * 无新结局或此前已记录过返回 null。纯判定 + 两个可选 base 字段写入，不新增分键。
 */
export function settleEnding(data: SaveData, config: GameConfig): EndingInfo | null {
  if (num(data.base[ENDING_EXTINCT_FIELD]) > 0) return null;
  const year = num(data.base.year);
  const alive = aliveMembers(data);
  const embryos = embryoCount(data);
  const hadAnyone = Object.keys(data.roleInfo1.objs).length > 0;
  if (alive.length === 0 && embryos === 0 && hadAnyone) {
    data.base[ENDING_EXTINCT_FIELD] = year;
    return endingInfoOf(data, config);
  }
  if (num(data.base[ENDING_LEGACY_FIELD]) > 0) return null;
  if (alive.length > 0 && year >= LEGACY_END_YEAR) {
    data.base[ENDING_LEGACY_FIELD] = year;
    return endingInfoOf(data, config);
  }
  return null;
}
