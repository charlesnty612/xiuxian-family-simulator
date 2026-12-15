import type { GameConfig } from "../../core/configRuntime.js";
import type { SaveData } from "../../core/types.js";
import type { FeedItemInput, FeedKind, FeedTone } from "./feedStore.js";

/**
 * 动态流派生（V2 §1.3）：存档里没有通用事件日志，动态靠**两次存档快照差分**只读推导。
 *
 * 口径（与 `src/core/**` 完全无关，只读字段）：
 * - 新生：`roleInfo1.objs` 出现新 id；
 * - 突破：`jinjie` 变大；
 * - 陨落：`death` 0 → 1；
 * - 成婚：`peiou` 0 → 非 0；
 * - 历练归来：`lilianInfo` 中 `days<=0 && finish===0` 的队伍键变多；
 * - 月结：年月推进（给出预计净入，口径见 income.ts）；
 * - 成就：`cjInfo.zhibo` 变长。
 *
 * 单次最多推 5 条，避免长时间挂机后一屏刷出几十条；事件明细（掷点、选项）存档不落盘，这里不还原。
 */

export interface FeedMemberSnap {
  id: number;
  name: string;
  jinjie: number;
  death: number;
  peiou: number;
}

export interface FeedSnapshot {
  members: Record<string, FeedMemberSnap>;
  lilianReturned: string[];
  year: number;
  month: number;
  zhibo: number;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function snapshotOf(data: SaveData): FeedSnapshot {
  const members: Record<string, FeedMemberSnap> = {};
  const r1 = data.roleInfo1?.objs ?? {};
  for (const key of Object.keys(r1)) {
    const row = r1[key];
    if (!row) continue;
    members[key] = {
      id: num(row.id),
      name: (String(row.xing ?? "") + String(row.ming ?? "")) || "成员 " + key,
      jinjie: num(row.jinjie),
      death: num(row.death),
      peiou: num(row.peiou),
    };
  }
  const lilianReturned: string[] = [];
  const ll = data.lilianInfo?.objs ?? {};
  for (const key of Object.keys(ll)) {
    const row = ll[key];
    if (!row) continue;
    if (num(row.days) <= 0 && num(row.finish) === 0) lilianReturned.push(key);
  }
  return {
    members,
    lilianReturned,
    year: num(data.base?.year),
    month: num(data.base?.month),
    zhibo: Array.isArray(data.cjInfo?.zhibo) ? data.cjInfo.zhibo.length : 0,
  };
}

export function realmNameOf(config: GameConfig, jinjie: number): string {
  try {
    const row = config.row("lz_realm", jinjie) as Record<string, unknown> | undefined;
    const name = row?.name;
    return typeof name === "string" && name !== "" ? name : "新境界";
  } catch {
    return "新境界";
  }
}

export interface DeriveOptions {
  /** 月结净入（由宿主用 income.ts 估算后传入）；不传则月结条只报年月。 */
  netGold?: number;
  /** 单次最多推几条（默认 5）。 */
  limit?: number;
}

const KIND_TONE: Record<FeedKind, FeedTone> = {
  birth: "jade",
  breakthrough: "gold",
  death: "ink",
  marry: "jade",
  child: "jade",
  lilian: "cinnabar",
  month: "ink",
  chengjiu: "gold",
  event: "ink",
  totem: "gold",
  duishou: "cinnabar",
};

/**
 * 比较前后快照，推导动态（最新在前）。`prev` 为 null（首帧）时不推任何条目。
 */
export function deriveFeedItems(
  prev: FeedSnapshot | null,
  next: FeedSnapshot,
  data: SaveData,
  config: GameConfig,
  options: DeriveOptions = {},
): FeedItemInput[] {
  if (!prev) return [];
  const day = num(data.base?.day);
  const chronological: FeedItemInput[] = [];
  const push = (kind: FeedKind, text: string, extra: Partial<FeedItemInput> = {}): void => {
    chronological.push({
      kind,
      text,
      tone: KIND_TONE[kind],
      year: next.year,
      month: next.month,
      day,
      ...extra,
    });
  };

  for (const key of Object.keys(next.members)) {
    const cur = next.members[key];
    const old = prev.members[key];
    if (!old) {
      push("birth", cur.name + " 降生，家族添丁", { roleId: cur.id, windowId: "roster.memberDetail" });
      continue;
    }
    if (cur.jinjie > old.jinjie) {
      push("breakthrough", cur.name + " 突破至 " + realmNameOf(config, cur.jinjie), { roleId: cur.id, windowId: "roster.memberDetail" });
    }
    if (old.death === 0 && cur.death !== 0) {
      push("death", cur.name + " 寿元耗尽，陨落", { roleId: cur.id, windowId: "roster.memberDetail" });
    }
    if (old.peiou === 0 && cur.peiou !== 0) {
      push("marry", cur.name + " 喜结连理", { roleId: cur.id, windowId: "roster.memberDetail" });
    }
  }

  const prevReturned = new Set(prev.lilianReturned);
  const newReturned = next.lilianReturned.filter((k) => !prevReturned.has(k));
  if (newReturned.length > 0) {
    push("lilian", "历练队伍归来，待结算 ×" + newReturned.length, { windowId: "lilian.panel" });
  }

  if (next.year !== prev.year || next.month !== prev.month) {
    const net = options.netGold;
    const text =
      typeof net === "number" && Number.isFinite(net)
        ? next.year + "年" + next.month + "月 月结：预计净入 " + (net >= 0 ? "+" : "−") + Math.abs(Math.round(net)) + " 灵石"
        : next.year + "年" + next.month + "月 月结完成";
    push("month", text, { windowId: "economy.estate" });
  }

  if (next.zhibo > prev.zhibo) {
    push("chengjiu", "达成新成就 ×" + (next.zhibo - prev.zhibo), { windowId: "chengjiu.panel" });
  }

  const limit = options.limit ?? 5;
  return chronological.slice(-limit).reverse();
}

/** 大境界突破（V2 §3.4 高光播报的数据源）：`lz_realm.grade`（1–6 品阶）跨档的那次突破。 */
export interface MajorBreakthrough {
  roleId: number;
  name: string;
  fromJinjie: number;
  toJinjie: number;
  toGrade: number;
  /** 突破后的境界名（取不到时为「新境界」）。 */
  realm: string;
}

function realmGradeOf(config: GameConfig, jinjie: number): number {
  try {
    const row = config.row("lz_realm", jinjie) as Record<string, unknown> | undefined;
    const v = Math.floor(Number(row?.grade));
    return Number.isFinite(v) && v >= 1 && v <= 6 ? v : 0;
  } catch {
    return 0;
  }
}

/**
 * 找出「跨大境界」的突破：同一成员 `jinjie` 变大，且新旧境界的 `grade` 不同。
 *
 * - 小境界（grade 不变）不进列表，避免把「淬体二层 → 三层」也当成高光；
 * - grade 取不到（表缺行）时返回 0，两边都是 0 视为无变化，同样不误报；
 * - 纯只读，不写存档；与 deriveFeedItems 的 5 条上限无关（高光不占动态流名额）。
 */
/** 小境界突破（R16 破境签的数据源）：`jinjie` 变大但 `lz_realm.grade` 未变。 */
export interface MinorBreakthrough {
  roleId: number;
  name: string;
  fromJinjie: number;
  toJinjie: number;
  toGrade: number;
  /** 突破后的境界名（取不到时为「新境界」）。 */
  realm: string;
}

/**
 * 找出「小境界」突破：同一成员 `jinjie` 变大，且新旧境界 `grade` 相同。
 * 与 deriveMajorBreakthroughs 按 grade 严格互斥：跨档归大境界高光，不进破境签；
 * 同一成员本次快照差分内连升多层只产 1 条（按 roleId 去重）。纯只读，不写存档。
 */
export function deriveMinorBreakthroughs(
  prev: FeedSnapshot | null,
  next: FeedSnapshot,
  config: GameConfig,
): MinorBreakthrough[] {
  if (!prev) return [];
  const out: MinorBreakthrough[] = [];
  const seen = new Set<number>();
  for (const key of Object.keys(next.members)) {
    const cur = next.members[key];
    const old = prev.members[key];
    if (!old || !(cur.jinjie > old.jinjie)) continue;
    const fromGrade = realmGradeOf(config, old.jinjie);
    const toGrade = realmGradeOf(config, cur.jinjie);
    if (toGrade !== fromGrade) continue;
    if (cur.id > 0 && seen.has(cur.id)) continue;
    if (cur.id > 0) seen.add(cur.id);
    out.push({
      roleId: cur.id,
      name: cur.name,
      fromJinjie: old.jinjie,
      toJinjie: cur.jinjie,
      toGrade,
      realm: realmNameOf(config, cur.jinjie),
    });
  }
  return out;
}

/** 破境签聚合文案：单人「王X 突破至 淬体二层」；同刻多人「王X 等 N 人突破」；空列表返回空串。 */
export function breakthroughSignText(items: readonly MinorBreakthrough[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0]!.name + " 突破至 " + items[0]!.realm;
  return items[0]!.name + " 等 " + items.length + " 人突破";
}

export function deriveMajorBreakthroughs(
  prev: FeedSnapshot | null,
  next: FeedSnapshot,
  config: GameConfig,
): MajorBreakthrough[] {
  if (!prev) return [];
  const out: MajorBreakthrough[] = [];
  for (const key of Object.keys(next.members)) {
    const cur = next.members[key];
    const old = prev.members[key];
    if (!old || !(cur.jinjie > old.jinjie)) continue;
    const fromGrade = realmGradeOf(config, old.jinjie);
    const toGrade = realmGradeOf(config, cur.jinjie);
    if (toGrade === fromGrade) continue;
    out.push({
      roleId: cur.id,
      name: cur.name,
      fromJinjie: old.jinjie,
      toJinjie: cur.jinjie,
      toGrade,
      realm: realmNameOf(config, cur.jinjie),
    });
  }
  return out;
}
