/**
 * 成就（P2-C）：lz_marvel 68 行 + cjInfo 存档面 + 四类计数器。
 *
 * 原文依据（APK分析中间产物/modules，只读）：
 * - WChengJiuxx.load：按 lz_marvel.objs 的 type 分组建类型节点与条目节点，组内 \`[...c].reverse()\`
 *   （即 id 逆序展示，最新条目在上）；组标题取首行 type_name。
 * - WChengJiuxx.init(t)：t 缺省时在 lockCj 里找「未在 stateCj 且 timeCj 最新」的成就 id 作定位。
 * - WChengJiuxx.initChengjiu：逐 type 1..4 取 cjInfo.lockCj[type]（已达标 id 列表），
 *   跳过 zhibo 中的项（它们只在广播窗 WChengJiuxx2 里出现，看完即出队），
 *   展示 name/des/奖励/达标时间；stateCj 含 id → 「已领」，否则「领取」；
 *   标题＝type_name＋已显示条数/该类型总条数；四组皆空时显示空态。
 * - WChengJiuxx1.init/getAward：奖励＝award[0] 资源类型、award[1] 数量，领取走 addConst(award)；
 *   YMButton2 是激励视频三倍档（原文 getAward(true) → award[1]*3）。
 * - WChengJiuxx2.initInfo：新成就广播窗（单条 name/des/时间 + 「查看」进主窗）。
 * - SJHomeh.checkChengjiuxx（本体）：计数器 base.playCount/timeCount/roleCount/fatimeCount 对应
 *   type 1..4；逐 type 遍历 lz_marvel.objs[type] 的行，已在 lockCj 的跳过，
 *   **首个未达标即 break**（即只补一段连续前缀，不是逐档补发、也不是只判当前值）；
 *   达标则 push 进 zhibo（广播队列）与 lockCj、写 timeCj = 当前时间。
 * - 计数器写入点：SJHomeh.updateData 每 60 秒 timeCount++ 并置 cache.cjType[2]=1；
 *   XXSJUnclelFun.sjTimeNumCd 活人数变化时写 base.roleCount 并置 cjType[3]=1；
 *   XXSJTimefhF.dayRefresh 在 12 月 30 日写 base.fatimeCount=年 并置 cjType[4]=1。
 *   **base.playCount 的累加点在已反编译模块里检索不到（全模块仅 checkChengjiuxx 读它、
 *   XXSJMotherm 给它默认 0）→ 静态未知**：按分析报告推断为「获得广告奖励次数」，
 *   无广告即永不可达，故本地改绑（见下）。
 *
 * 单机化改绑（不改表、不改阈值，只换计数来源）：
 * - type1 致谢：广告奖励次数 → **本地累计领取福利（签到）次数**（counters.welfare）。
 * - type2 陪伴：在线分钟 → **家族走过天数**（counters.day，由调用方给累计天数）。
 * - type3 人口：族人数量（原文活人数，不含胚胎）→ counters.members，语义不变。
 * - type4 传承：家族年数（原文 12 月 30 日落的当年）→ counters.years，语义不变。
 * 阈值仍逐行读 deps.config（lz_marvel.num），模块内不手抄任何表值。
 *
 * 计数器口径：原作 base 四计数器只增不减；本地把调用方给的值与存档内高水位取 max 后使用，
 * 并把高水位写回 cjInfo.counters（不新增存档分键），避免调用方传入回退值时漏解锁。
 * 原作的 cache.cjType 脏标记不落盘、只是性能优化，本地每次全量扫 68 行，结果等价。
 */
import { parseNeed, type GameConfig } from "./configRuntime.js";
import { addConst } from "./settlement.js";
import { resourceLabel } from "./resourceLabels.js";
import type { RandomSource } from "./random.js";
import type { SaveData } from "./types.js";

export const CHENGJIU_WINDOW_ID = "chengjiu.panel";
/** 成就表名（configRuntime 已登记，只读）。 */
export const CHENGJIU_TABLE = "lz_marvel";
/** 原作文 WChengJiuxx.initChengjiu 的 \`for(let t=1;t<=4;t++)\`：四类固定顺序。 */
export const CHENGJIU_TYPES = [1, 2, 3, 4] as const;

export interface ChengjiuDeps { config: GameConfig; rng: RandomSource }

/** 四类计数器的当前值；now 仅用于写 timeCj（缺省取当前墙钟，测试固定传入）。 */
export interface ChengjiuCounters {
  /** 家族走过天数 → type2 陪伴。 */
  day: number;
  /** 族人数量（活人，不含胚胎）→ type3 人口。 */
  members: number;
  /** 家族传承年数 → type4 传承。 */
  years: number;
  /** 累计领取福利（签到）次数 → type1 致谢。 */
  welfare: number;
  now?: number;
}

export interface ChengjiuItem {
  id: number;
  name: string;
  des: string;
  /** 奖励资源类型（原作 award[0]；解析不出为 0）。 */
  awardType: number;
  awardAmount: number;
  /** 达标时间戳（timeCj[id]，缺为 0）。 */
  time: number;
  claimed: boolean;
  /** 已在广播队列（zhibo）＝新达成未领取，本地列表里标「新」。 */
  pending: boolean;
}

export interface ChengjiuGroup {
  type: number;
  typeName: string;
  /** 该类型在 lz_marvel 的总条数。 */
  total: number;
  /** 已达标条数（lockCj 里能在表中命中的 id 数）。 */
  unlocked: number;
  /** 已达标条目，按 id 逆序（WChengJiuxx.load 的 reverse 口径）。 */
  items: ChengjiuItem[];
}

type MarvelRow = Record<string, unknown> & {
  id: number; type: number; type_name: string; name: string; des: string; num: number; award: string;
};

/** cjInfo 的收窄视图（types.ts 里 lockCj/timeCj/stateCj/zhibo 是宽类型）。 */
interface ChengjiuStore {
  lockCj: Record<string, number[]>;
  timeCj: Record<string, number>;
  stateCj: number[];
  zhibo: number[];
  counters: { day: number; members: number; years: number; welfare: number };
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function normalizeIds(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  for (const x of v) {
    const n = typeof x === "number" ? x : Number(x);
    if (Number.isInteger(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

function normalizeTimeMap(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, raw] of Object.entries(v as Record<string, unknown>)) {
    const n = typeof raw === "number" ? raw : Number(raw);
    const id = Number(k);
    if (!Number.isInteger(id)) continue;
    out[String(id)] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  return out;
}

function store(data: SaveData): ChengjiuStore {
  return data.cjInfo as unknown as ChengjiuStore;
}

/** 五个已知字段是否已与归一结果一致（避免每次渲染都替换 cjInfo；未识别的额外键原样保留）。 */
function sameStore(current: ChengjiuStore, next: ChengjiuStore): boolean {
  const a = [current.lockCj, current.timeCj, current.stateCj, current.zhibo, current.counters];
  const b = [next.lockCj, next.timeCj, next.stateCj, next.zhibo, next.counters];
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * 归一成一份结构完整的 cjInfo 视图（纯函数，不写回）：lockCj 四类、timeCj、stateCj、zhibo、counters。
 * 顺手去重/丢弃非数字项（原作 push 前有 indexOf 判定，正常档不会重复；这里做防御性归一）。
 */
function normalizeStore(data: SaveData): ChengjiuStore {
  const current = (data.cjInfo ?? {}) as unknown as Partial<ChengjiuStore>;
  const lockCj: Record<string, number[]> = {};
  const rawLock = current.lockCj && typeof current.lockCj === "object" ? current.lockCj : {};
  for (const [k, v] of Object.entries(rawLock as Record<string, unknown>)) {
    const type = Number(k);
    if (!Number.isInteger(type)) continue;
    lockCj[String(type)] = normalizeIds(v);
  }
  for (const type of CHENGJIU_TYPES) {
    if (!lockCj[String(type)]) lockCj[String(type)] = [];
  }
  const rawCounters = current.counters && typeof current.counters === "object" ? current.counters : {};
  const counters = {
    day: Math.max(0, Math.floor(num((rawCounters as Record<string, unknown>).day))),
    members: Math.max(0, Math.floor(num((rawCounters as Record<string, unknown>).members))),
    years: Math.max(0, Math.floor(num((rawCounters as Record<string, unknown>).years))),
    welfare: Math.max(0, Math.floor(num((rawCounters as Record<string, unknown>).welfare))),
  };
  return {
    lockCj,
    timeCj: normalizeTimeMap(current.timeCj),
    stateCj: normalizeIds(current.stateCj),
    zhibo: normalizeIds(current.zhibo),
    counters,
  };
}

/**
 * 读档缺字段补默认（不新增存档分键）：lockCj 四类、timeCj、stateCj、zhibo、counters。
 * 仅在确实需要修/缺字段时写回，已归一则原地返回——渲染期（chengjiuGroups）只读归一副本，
 * 不产生写盘副作用。
 */
export function ensureChengjiu(data: SaveData): void {
  const next = normalizeStore(data);
  const current = data.cjInfo as unknown as ChengjiuStore | undefined;
  if (current && sameStore(current, next)) return;
  data.cjInfo = next as unknown as SaveData["cjInfo"];
}

/** 某类型的表行：按 num 升序（同 num 再按 id），对应原作 objs[type] 的表内顺序。 */
function rowsOfType(deps: ChengjiuDeps, type: number): MarvelRow[] {
  const rows = deps.config.group<MarvelRow>(CHENGJIU_TABLE, type, "type");
  return [...rows].sort((a, b) => (num(a.num) - num(b.num)) || (num(a.id) - num(b.id)));
}

function parseAward(v: unknown): [number, number] | null {
  const parts = parseNeed(v);
  if (parts.length < 2) return null;
  const [type, amount] = parts;
  if (!Number.isFinite(type) || !Number.isFinite(amount)) return null;
  return [type, amount];
}

/**
 * 自定义描述（文案自撰）：原文 des 写的是「第 N 次获得广告奖励」「累计游戏满 N 分钟」，
 * 改绑后语义已变，故按新计数器重写；name 仍取表值。type3/4 的原文描述与新计数器一致，
 * 但为四类口径统一，这里一并给出同构文案（见回传台账）。
 */
function desFor(type: number, threshold: number): string {
  if (type === 1) return `累计领取福利 ${threshold} 次`;
  if (type === 2) return `家族走过 ${threshold} 天`;
  if (type === 3) return `家族人数达到 ${threshold} 人`;
  return `家族传承满 ${threshold} 年`;
}

function awardLabel(awardType: number, awardAmount: number): string {
  if (awardType <= 0 || awardAmount <= 0) return "无奖励";
  return `${resourceLabel(awardType)} ${awardAmount}`;
}

/**
 * 视图：四类型分组 + 已达标条目（id 逆序）。
 * 对应 WChengJiuxx.initChengjiu（只展示 lockCj 内的 id、组标题 type_name＋已解锁/总数）。
 */
export function chengjiuGroups(data: SaveData, deps: ChengjiuDeps): ChengjiuGroup[] {
  const cj = normalizeStore(data);
  const stateCj = new Set(cj.stateCj);
  const zhibo = new Set(cj.zhibo);
  const groups: ChengjiuGroup[] = [];
  for (const type of CHENGJIU_TYPES) {
    const rows = rowsOfType(deps, type);
    const unlockedIds = new Set(cj.lockCj[String(type)] ?? []);
    const items: ChengjiuItem[] = [];
    for (const row of rows) {
      if (!unlockedIds.has(row.id)) continue;
      const award = parseAward(row.award);
      items.push({
        id: row.id,
        name: String(row.name ?? ""),
        des: desFor(type, num(row.num)),
        awardType: award ? award[0] : 0,
        awardAmount: award ? award[1] : 0,
        time: num(cj.timeCj[String(row.id)]),
        claimed: stateCj.has(row.id),
        pending: zhibo.has(row.id),
      });
    }
    items.sort((a, b) => b.id - a.id);
    const firstName = rows[0]?.type_name;
    groups.push({
      type,
      typeName: typeof firstName === "string" && firstName ? firstName : `类型${type}`,
      total: rows.length,
      unlocked: items.length,
      items,
    });
  }
  return groups;
}

/** 奖励文案（窗口用；与 claimChengjiu 的发放口径同源）。 */
export function chengjiuAwardLabel(item: Pick<ChengjiuItem, "awardType" | "awardAmount">): string {
  return awardLabel(item.awardType, item.awardAmount);
}

/**
 * 检测新达标（SJHomeh.checkChengjiuxx）：把 counter 达到 num 的连续前缀写进 lockCj/timeCj/zhibo，
 * 同一成就只写一次；返回本次新达标 id（无新达标返回空数组）。
 * 注意 break 语义：遇到第一个未达标行即停，与原作一致（不跳档补发）。
 */
export function checkChengjiu(data: SaveData, deps: ChengjiuDeps, counters: ChengjiuCounters): number[] {
  ensureChengjiu(data);
  const cj = store(data);
  const now = typeof counters.now === "number" && Number.isFinite(counters.now) ? Math.floor(counters.now) : Date.now();
  const values: Record<number, number> = {
    1: Math.max(cj.counters.welfare, Math.floor(num(counters.welfare))),
    2: Math.max(cj.counters.day, Math.floor(num(counters.day))),
    3: Math.max(cj.counters.members, Math.floor(num(counters.members))),
    4: Math.max(cj.counters.years, Math.floor(num(counters.years))),
  };
  cj.counters.welfare = values[1];
  cj.counters.day = values[2];
  cj.counters.members = values[3];
  cj.counters.years = values[4];

  const newly: number[] = [];
  for (const type of CHENGJIU_TYPES) {
    const rows = rowsOfType(deps, type);
    const bucket = cj.lockCj[String(type)];
    const unlocked = new Set(bucket ?? []);
    const value = values[type];
    for (const row of rows) {
      if (unlocked.has(row.id)) continue;
      const threshold = num(row.num);
      if (!(value >= threshold)) break;
      unlocked.add(row.id);
      bucket.push(row.id);
      if (!cj.zhibo.includes(row.id)) cj.zhibo.push(row.id);
      cj.timeCj[String(row.id)] = now;
      newly.push(row.id);
    }
  }
  return newly;
}

/**
 * 领取（WChengJiuxx1.getAward 的单机化）：校验已达标且未领，addConst(award) 后写 stateCj、
 * 从 zhibo 出队。幂等：重复领取返回失败文案且不重复发奖。
 * 原文 YMButton1 领一份、YMButton2 看视频领三倍；本地只保留单份，不给三倍档（广告分支剔除）。
 */
export function claimChengjiu(data: SaveData, deps: ChengjiuDeps, id: number): { ok: boolean; text: string } {
  ensureChengjiu(data);
  const row = deps.config.row<MarvelRow>(CHENGJIU_TABLE, id);
  if (!row) return { ok: false, text: "成就表中没有该条目" };
  const cj = store(data);
  const type = num(row.type);
  const bucket = cj.lockCj[String(type)] ?? [];
  if (!bucket.includes(id)) return { ok: false, text: "该成就尚未达成，无法领取" };
  if (cj.stateCj.includes(id)) return { ok: false, text: "该成就奖励已领取" };
  const award = parseAward(row.award);
  if (!award) return { ok: false, text: "该成就奖励配置缺失，暂无法领取" };

  addConst(data, [award[0], award[1]]);
  cj.stateCj.push(id);
  const at = cj.zhibo.indexOf(id);
  if (at >= 0) cj.zhibo.splice(at, 1);
  return {
    ok: true,
    text: `已领取「${String(row.name ?? "")}」：${awardLabel(award[0], award[1])}`,
  };
}

/** 已达标未领取条数（窗口汇总行用；＝zhibo 里能在表中命中的 id 数）。 */
export function chengjiuPendingCount(data: SaveData): number {
  const cj = normalizeStore(data);
  return new Set(cj.zhibo).size;
}

/**
 * 累计游戏天数：原作 base 每年 12 月、每月 30 天（XXSJTimefhF.timeCount 的 day>30 → month++），
 * 故累计天数 = 360*(year-1) + 30*(month-1) + (day-1)。供调用方直接喂 counters.day。
 */
export function gameDaysOf(data: Pick<SaveData, "base">): number {
  const year = Math.max(1, Math.floor(num(data.base.year) || 1));
  const month = Math.min(12, Math.max(1, Math.floor(num(data.base.month) || 1)));
  const day = Math.min(30, Math.max(1, Math.floor(num(data.base.day) || 1)));
  return 360 * (year - 1) + 30 * (month - 1) + (day - 1);
}

/** 活人数（原作口径：未亡且非胚胎，XXSJUnclelFun.sjTimeNumCd / findFamilynoBaby）。 */
export function aliveMembersOf(data: Pick<SaveData, "roleInfo1">): number {
  let n = 0;
  for (const row of Object.values(data.roleInfo1.objs)) {
    if (!row || row.death || row.embryonic) continue;
    n += 1;
  }
  return n;
}

/** 存档内四类计数器高水位（窗口展示当前进度用；由 checkChengjiu 写入）。 */
export function chengjiuCounters(data: SaveData): Omit<ChengjiuCounters, "now"> {
  const cj = normalizeStore(data);
  return {
    day: cj.counters.day,
    members: cj.counters.members,
    years: cj.counters.years,
    welfare: cj.counters.welfare,
  };
}
