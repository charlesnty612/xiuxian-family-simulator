/**
 * 排名（P2-C）：只排本族在世成员的五张榜，纯展示、不写存档。
 *
 * 原文依据（APK分析中间产物/modules/，模块.函数）：
 * - `Wranking.init` → `showWrank()`：一次算好 allType[1..5]；`refreshInfo()` 用
 *   `xxStrHelpgt(203)[infoIndex]` 取当前榜名，再把 `allType[infoIndex+1]` 交给 CurListView。
 * - `XXSJSonStr.xxStrHelpgt(203)` = `{0:"境界",1:"天资",2:"四维",3:"灵根",4:"印记"}`：
 *   原文正好 5 个 tab。分析报告 §7.10 的「六维排序」不成立——报告把成员排序菜单
 *   `xxStrSortgt(100..106)`（天资/境界/年龄/辈分/灵根/四维）当成了排名页，已登记台账。
 * - `XXSJUnclelFun.findFamilynoBaby`：成员池 = `roleInfo1.objs` 中 `!death && !embryonic` 的行
 *   （本地直接用 settlement.findFamilyNoBaby，口径逐字一致）。
 * - `Wranking.showWrank` 五榜的筛选、比较器与上限（均 `splice(0,100)`）：
 *   1) 境界：`jinjie>0`；`jinjie` 升序 → `exp` 升序 → `id` 升序；
 *   2) 天资：`tianz>0`；`tianz` 升序 → `id` 升序；
 *   3) 四维（战力）：全部成员；`num = floor(att*(addArr[1]/100+1)) + floor(hp*(addArr[0]/100+1))
 *      + floor(def*(addArr[2]/100+1)) + floor(speed*(addArr[3]/100+1))`，
 *      `num` 降序 → `id` 升序（注意 hp 用 addArr[0]、att 用 addArr[1]、def 用 [2]、speed 用 [3]）；
 *   4) 灵根：`body>0`；`body` 降序 → `id` 升序；
 *   5) 印记：`stamp>0`；`stamp` 降序 → `id` 升序。
 * - `Wranking.bindTips` 每行：`s+1` 名次、`xing+ming`、`age`、`tabId`（辈分，图标 108）、
 *   主数值列（境界 = `lz_realm` 的 grade+name；天资 = `xxNumShowgt(tianz)`；
 *   四维 = `xxNumShowgt(num)`；灵根 = `lz_body` 的 grade+name；印记 = `lz_stamp` 的 grade+name，
 *   缺行用 `xxNolStrgt(27)`=「无」）。点姓名：`0==embryonic && (death || xxOpenWsj(WChengyuan, id, !0))`
 *   —— 非胚胎且未亡才开成员详情；本地成员池已排除这两类。
 *
 * 展示口径差异（已登记）：
 * - 原文 1/2 榜是「升序后 splice(0,100)」＝保留**最低** 100 名。`CurListView.init` 只做
 *   `ListView.setAdapter(dataSet)`；`ListView._layoutVertical(item, index)` 把 index 0 放在
 *   content 顶部（`y = -margin.y - height*(anchorY + n) - spacing.y*n`，n = floor(index/column)），
 *   ScrollView 默认从顶部开始，故原文名次 1 = 全族最低者，**不是**「rank 1 在底部」。
 * - 本地五个榜统一按「从高到低取前 100 名」呈现：名次 1 = 最高。筛选条件、同值决胜键
 *   （id 升序）与上限 100 与原文一致，只有 1/2 榜的截取端与展示方向不同——避免榜单只显示
 *   族里最弱的 100 人。窗口内有同文说明。
 * - 战力榜只乘大阵 `dazhenInfo.addArr`，不含武比称号 `roleInfo3.wbch`、丹药池与符箓：原文
 *   Wranking 就是这么算的（`settlement.getShowRoleAttInfo` 含 wbch，是另一处口径，Wranking 未调用）。
 *
 * 纯函数：只读存档、查表走 deps.config、不用随机（deps.rng 仅为契约形状）；不新增分键、不写盘。
 */
import type { GameConfig } from "./configRuntime.js";
import type { RandomSource } from "./random.js";
import type { RoleInfo1Row, SaveData } from "./types.js";
import { findFamilyNoBaby } from "./settlement.js";

/** 窗口 id（契约 §3，点分命名）。 */
export const PAIMING_WINDOW_ID = "paiming.panel";
/** 解锁图标：原作 lz_open 行 100005「排名」（建族 50 月）。 */
export const PAIMING_OPEN_ID = 100005;
/** 每榜上限（原作 `splice(0,100)`）。 */
export const PAIMING_TAB_LIMIT = 100;
/** 单机化说明：窗口必须原样展示这句。 */
export const PAIMING_NOTE = "本机单机，仅族内成员：排名只统计本族在世成员（不含胚胎），不并入对手家族，也不是全服排名。";

/** 榜键：与原文 allType[1..5]、xxStrHelpgt(203)[0..4] 一一对应。 */
export type PaimingTabKey = "realm" | "tianz" | "power" | "body" | "stamp";

/** 五个 tab：标签逐字取 `xxStrHelpgt(203)`（0 境界 / 1 天资 / 2 四维 / 3 灵根 / 4 印记）。 */
export const PAIMING_TABS: Array<{ key: PaimingTabKey; label: string }> = [
  { key: "realm", label: "境界" },
  { key: "tianz", label: "天资" },
  { key: "power", label: "四维" },
  { key: "body", label: "灵根" },
  { key: "stamp", label: "印记" },
];

/** 窗口/核心共用的 deps 形状（契约 §4）。 */
export interface PaimingDeps {
  config: GameConfig;
  rng: RandomSource;
}

/** 一行榜（名次/姓名/年龄/辈分/主数值）。grade 只出现在表驱动的境界/灵根/印记榜。 */
export interface PaimingRankRow {
  rank: number;
  id: number;
  name: string;
  age: number;
  tabId: number;
  value: number;
  valueText: string;
  grade?: number;
}

export type PaimingRanks = Record<PaimingTabKey, PaimingRankRow[]>;

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 原文 `xing+ming`；空名字兜底「无名氏」（不写盘，纯展示）。 */
function memberName(row: RoleInfo1Row): string {
  const name = (String(row.xing ?? "") + String(row.ming ?? "")).trim();
  return name.length > 0 ? name : "无名氏";
}

const NUM_UNITS: ReadonlyArray<readonly [number, number, string]> = [
  [1e20, 1e20, "垓"],
  [1e16, 1e16, "京"],
  [1e12, 1e12, "兆"],
  [1e8, 1e8, "亿"],
  [1e5, 1e4, "万"],
];

/**
 * 原作 `XXSJUncleFather.xxNumShowgt` 的等价面：整数原样；≥1e5 起按 万/亿/兆/京/垓 缩放，
 * 最多保留两位小数且只显示非零位（12.3456万 → 12.34万，10万 → 10万）。
 */
export function numText(value: number): string {
  const t = num(value);
  let scaled = t;
  let unit = "";
  for (const [threshold, divisor, suffix] of NUM_UNITS) {
    if (Math.abs(t) >= threshold) {
      scaled = t / divisor;
      unit = suffix;
      break;
    }
  }
  if (unit === "" && Number.isInteger(t)) return String(t);
  const parts = String(scaled).split(".");
  const decimals = parts.length > 1 ? parts[1] : "";
  if (decimals.length > 1 && num(Number(decimals[1])) > 0) return `${parts[0]}.${decimals[0]}${decimals[1]}${unit}`;
  if (decimals.length > 0 && num(Number(decimals[0])) > 0) return `${parts[0]}.${decimals[0]}${unit}`;
  return `${parts[0]}${unit}`;
}

/**
 * 战力（原作 `Wranking.showWrank` 的四维口径）：
 * `floor(att*(addArr[1]/100+1)) + floor(hp*(addArr[0]/100+1))
 *  + floor(def*(addArr[2]/100+1)) + floor(speed*(addArr[3]/100+1))`。
 * 大阵加成数组缺省按 [0,0,0,0]；roleInfo2 缺行按 0（原文会抛错，本地兜底）。
 */
export function battlePower(data: SaveData, deps: PaimingDeps, roleId: number): number {
  void deps;
  const r2 = data.roleInfo2?.objs?.[String(roleId)];
  if (!r2) return 0;
  const add = Array.isArray(data.dazhenInfo?.addArr) ? data.dazhenInfo.addArr : [0, 0, 0, 0];
  const factor = (idx: number): number => num(add[idx]) / 100 + 1;
  return Math.floor(num(r2.att) * factor(1))
    + Math.floor(num(r2.hp) * factor(0))
    + Math.floor(num(r2.def) * factor(2))
    + Math.floor(num(r2.speed) * factor(3));
}

interface Candidate {
  row: RoleInfo1Row;
  value: number;
}

interface TabCandidates {
  realm: Candidate[];
  tianz: Candidate[];
  power: Candidate[];
  body: Candidate[];
  stamp: Candidate[];
}

/** 本地展示口径：数值降序，同值按成员 id 升序（原作决胜键）。 */
function byValueDesc(a: Candidate, b: Candidate): number {
  if (b.value !== a.value) return b.value - a.value;
  return a.row.id - b.row.id;
}

/**
 * 按原文筛选条件收集五榜候选并排序。
 * 境界榜多一层修为决胜：jinjie 降序 → exp 降序 → id 升序。
 */
function collectCandidates(data: SaveData, deps: PaimingDeps): TabCandidates {
  const out: TabCandidates = { realm: [], tianz: [], power: [], body: [], stamp: [] };
  for (const row of findFamilyNoBaby(data)) {
    const jinjie = num(row.jinjie);
    const tianz = num(row.tianz);
    const body = num(row.body);
    const stamp = num(row.stamp);
    if (jinjie > 0) out.realm.push({ row, value: jinjie });
    if (tianz > 0) out.tianz.push({ row, value: tianz });
    // 四维榜不过滤：原文对 findFamilynoBaby 的每个成员都 push，四维缺行按 0。
    out.power.push({ row, value: battlePower(data, deps, num(row.id)) });
    if (body > 0) out.body.push({ row, value: body });
    if (stamp > 0) out.stamp.push({ row, value: stamp });
  }
  out.realm.sort((a, b) => b.value - a.value || num(b.row.exp) - num(a.row.exp) || a.row.id - b.row.id);
  out.tianz.sort(byValueDesc);
  out.power.sort(byValueDesc);
  out.body.sort(byValueDesc);
  out.stamp.sort(byValueDesc);
  return out;
}

interface ValueText {
  text: string;
  grade?: number;
}

/** 表驱动的数值文案：境界/灵根/印记查真实生成表，缺行给兜底文案（印记兜底为「无」）。 */
function tableText(deps: PaimingDeps, table: string, id: number, fallback: string): ValueText {
  const row = deps.config.row(table, id);
  if (!row) return { text: fallback, grade: 1 };
  return { text: String(row.name ?? fallback), grade: num(row.grade) };
}

function toRows(cands: Candidate[], limit: number, textOf: (value: number) => ValueText): PaimingRankRow[] {
  const rows: PaimingRankRow[] = [];
  const take = Math.min(cands.length, Math.max(0, limit));
  for (let i = 0; i < take; i += 1) {
    const cand = cands[i];
    const vt = textOf(cand.value);
    const row: PaimingRankRow = {
      rank: i + 1,
      id: num(cand.row.id),
      name: memberName(cand.row),
      age: num(cand.row.age),
      tabId: num(cand.row.tabId),
      value: cand.value,
      valueText: vt.text,
    };
    if (vt.grade !== undefined) row.grade = vt.grade;
    rows.push(row);
  }
  return rows;
}

/**
 * 逐 tab 产出已排序、已截断、已编号的榜单。
 * 筛选与决胜键同原文；1/2 榜按「从高到低取前 100 名」呈现（见文件头「展示口径差异」）。
 */
export function rankMembers(data: SaveData, deps: PaimingDeps): PaimingRanks {
  const cands = collectCandidates(data, deps);
  return {
    realm: toRows(cands.realm, PAIMING_TAB_LIMIT, (v) => tableText(deps, "lz_realm", v, "境界未知")),
    tianz: toRows(cands.tianz, PAIMING_TAB_LIMIT, (v) => ({ text: numText(v) })),
    power: toRows(cands.power, PAIMING_TAB_LIMIT, (v) => ({ text: numText(v) })),
    body: toRows(cands.body, PAIMING_TAB_LIMIT, (v) => tableText(deps, "lz_body", v, "灵根未知")),
    stamp: toRows(cands.stamp, PAIMING_TAB_LIMIT, (v) => tableText(deps, "lz_stamp", v, "无")),
  };
}

/**
 * 概览：total = 族内成员数（战力榜不过滤，故其候选数即池大小）；
 * byTab = 各榜上榜人数（已按 100 上限封顶，与 rankMembers 的列表长度一致）。
 */
export function rankSummary(data: SaveData, deps: PaimingDeps): { total: number; byTab: Record<PaimingTabKey, number> } {
  const cands = collectCandidates(data, deps);
  const cap = (n: number): number => Math.min(n, PAIMING_TAB_LIMIT);
  return {
    total: cands.power.length,
    byTab: {
      realm: cap(cands.realm.length),
      tianz: cap(cands.tianz.length),
      power: cap(cands.power.length),
      body: cap(cands.body.length),
      stamp: cap(cands.stamp.length),
    },
  };
}
