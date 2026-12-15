/**
 * 武比（P2-B）：配对 / 1v1 发起口径 / 积分 / 称号 / 族榜。
 *
 * 原文依据（只读反编译，模块文件名 + 函数名；路径均在 APK分析中间产物/modules/ 下）：
 * - `XXSJUnclelFun.checkWubiInfoAdd`：未解锁 `getNewOpen(100015)` 直接 return；
 *   `wubiInfo.wubirole.length>=3` return；候选 = `stamp>0 && embryonic!=1 && death!=1`
 *   且 `wubiInfo.role` 不含该 id；候选 <2 return；`e=xxSjNumgt(1,3)`，
 *   再与 `n=floor(候选/2)`、`o=3-wubirole.length` 逐级取小；候选洗牌后按
 *   `t[2i]/t[2i+1]` 两两配对，push 进 `wubiInfo.role` 与 `wubiInfo.wubirole`。
 * - `XXSJUncleFather.checkSJhpList`：Fisher–Yates 洗牌（`s=floor(random*(n+1))` 交换）。
 *   **不是按实力排序**；原文用 `Math.random`，本地按要求改为注入 `deps.rng`。
 * - `WWubi1.refreshRoleInfo` / `WWubi1.refreshRankInfo`：两页——配对页按 `wubiInfo.wubirole`
 *   逐对展示姓名/天资/年龄/境界/灵根/积分/族榜名次与 `btn_ok`(开战) / `btn_no`(解除)；
 *   族榜页按 `wubiInfo.rank` 顺序展示名次、姓名、年龄、积分与称号（`lz_wbch` 的 grade+name）。
 * - `WWubi1` 的 `btn_ok`：`xxOpenWsj(WZhandou,{enemy:[o[0]],role:[o[1]],type:3,fun})`
 *   —— **玩家不选人**：每对固定「第一位守擂为敌方、第二位出战为我方」，1v1；
 *   type=3 即敌方也吃丹药、不吃符箓（数值面见 `battle.buildBattleOrder`）。
 * - `WWubi1.endEven(isWin,pair)`：胜者 = `isWin?pair[1]:pair[0]`、败者反之；胜 +5、负 +1；
 *   称号按 `lz_wbch` 的 `points1<=wbjf<=points2` 落段（无命中取末行），写 `roleInfo3.wbch`；
 *   `rank` 不含该 id 时 push，再按 `wbjf` 降序、同分 id 升序重排；对两人各调 `changeRoleExpGet`
 *   （只重算月修 `expDay`；四维由 `getShowRoleAttInfo` 现算，故不重算四维、不调全族 refreshRoleXlian）。
 * - 结算前（`fun` 回调内）先 `wubirole.splice(index,1)` 并把两人从 `role` 移除——
 *   `role` 只是「已排定、尚未打完」的排除集，打完或解除即放开再次配对。
 * - `XXSJTimefhF.dayRefresh`：`12!=month && 6!=month || day!=1 || checkWubiInfoAdd()`
 *   —— 每年 6 月 1 日与 12 月 1 日尝试补配对（本文件只提供函数，接线由 timeSettlement 集成）。
 * - `SJHomeh` 新功能开放处：解锁 100015 的那一刻也会调一次 `checkWubiInfoAdd()`
 *   （集成建议，见回传「需集成的共享文件改动」）。
 *
 * 约定：纯函数（data/deps/rng 注入），不碰 DOM/存储；查表一律 deps.config；随机一律 deps.rng；
 * 不新增存档分键——只读写既有的 `wubiInfo{rank,role,wubirole}`。
 */
import type { ConfigRow, GameConfig } from "./configRuntime.js";
import { unlockMonthsFor } from "./balance.js";
import {
  changeRoleExpGet, getRole1, getRole3, getShowRoleAttInfo, randInt,
} from "./settlement.js";
import type { SettlementDeps } from "./settlement.js";
import type { FighterStats } from "./battle.js";
import type { RandomSource } from "./random.js";
import type { SaveData } from "./types.js";

/** 窗口 id（功能栏「对外」组，与 P2 契约一致）。 */
export const WUBI_WINDOW_ID = "wubi.panel";
/** 武比解锁图标（原作 `getNewOpen(100015)`，lz_open 行 id 100015）。 */
export const WUBI_OPEN_ID = 100015;
/** 同时存在的对阵上限（原作 `wubiInfo.wubirole.length>=3` return）。 */
export const WUBI_MAX_PAIRS = 3;
/** 胜者积分（原作 `WWubi1.endEven`：`o.wbjf+=5`）。 */
export const WUBI_WIN_POINTS = 5;
/** 败者积分（原作 `WWubi1.endEven`：`b.wbjf+=1`）。 */
export const WUBI_LOSE_POINTS = 1;
/** 配对月份（原作 `XXSJTimefhF.dayRefresh`：月份为 6 或 12 且 day==1）。 */
export const WUBI_PAIR_MONTHS: readonly number[] = [6, 12];
/** 配对日（同上）。 */
export const WUBI_PAIR_DAY = 1;
/** 配对节奏文案（窗口空态用；不吃表值，仅展示原文节奏）。 */
export const WUBI_PAIR_SCHEDULE_TEXT = "每年 6 月 1 日、12 月 1 日自动补充配对";

/** 一组对阵 = [守擂(敌方), 出战(我方)]，与 `wubiInfo.wubirole` 的行结构一致。 */
export type WubiPair = [number, number];

export interface WubiState {
  rank: number[];
  role: number[];
  wubirole: WubiPair[];
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** 正整数 id 数组归一：丢掉非正/非法值并保序去重（旧档脏数据自愈）。 */
function idArray(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  for (const raw of v) {
    const n = Math.floor(num(raw));
    if (n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}

/**
 * 缺字段补默认：把 `wubiInfo` 三个字段就地规范化成可用形状（不改 `defaultSave`、不新增分键）。
 * - `wubirole` 只保留长度>=2 的两人组，最多 3 组，跨组不重复成员；
 * - `role` 由对阵重建（原文二者总是同步增删，重建可修掉旧档里残留的排除项）；
 * - `rank` 保序去重。
 */
export function ensureWubiState(data: SaveData): WubiState {
  const w = data.wubiInfo;
  const rank = idArray(w.rank);
  const rawPairs = Array.isArray(w.wubirole) ? w.wubirole : [];
  const pairs: WubiPair[] = [];
  const seen = new Set<number>();
  for (const raw of rawPairs) {
    if (pairs.length >= WUBI_MAX_PAIRS) break;
    if (!Array.isArray(raw)) continue;
    const tuple = raw as unknown[];
    const a = Math.floor(num(tuple[0]));
    const b = Math.floor(num(tuple[1]));
    if (a <= 0 || b <= 0 || a === b) continue;
    if (seen.has(a) || seen.has(b)) continue;
    seen.add(a);
    seen.add(b);
    pairs.push([a, b]);
  }
  const role = pairs.flatMap((p): number[] => [p[0], p[1]]);
  w.rank = rank;
  w.role = role;
  w.wubirole = pairs;
  return { rank, role, wubirole: pairs };
}

/** 武比是否已解锁：`base.openIcon` 含 100015（原作 `getNewOpen` 的口径）。 */
export function isWubiUnlocked(data: SaveData): boolean {
  const open = (data.base.openIcon ?? []) as unknown[];
  return open.some((v) => Number(v) === WUBI_OPEN_ID);
}

/** 解锁所需总月数（lz_open 行 100015 的 num；缺行返回 0；平衡层可覆盖）。 */
export function wubiUnlockMonths(config: GameConfig): number {
  const row = config.row("lz_open", WUBI_OPEN_ID);
  return unlockMonthsFor(WUBI_OPEN_ID, num(row?.num));
}

/** 解锁门槛文案（总月数 → 年/月，与 clock 的 `12*(year-1)+month` 口径一致）。 */
export function wubiUnlockText(config: GameConfig): string {
  const months = wubiUnlockMonths(config);
  if (months <= 0) return "需先在功能栏解锁";
  const year = Math.floor((months - 1) / 12) + 1;
  const month = ((months - 1) % 12) + 1;
  return `武比需家族第 ${months} 个月（第 ${year} 年 ${month} 月）解锁`;
}

/**
 * 候选成员：`stamp>0 && embryonic!=1 && death!=1` 且未被现有对阵占用。
 * 复刻 `XXSJUnclelFun.checkWubiInfoAdd` 的筛选式（原文顺序为 roleInfo1.objs 插入序）。
 */
export function wubiCandidates(data: SaveData, state?: WubiState): number[] {
  const st = state ?? ensureWubiState(data);
  const out: number[] = [];
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (num(r.stamp) <= 0) continue;
    if (num(r.embryonic) === 1) continue;
    if (num(r.death) === 1) continue;
    if (st.role.includes(r.id)) continue;
    out.push(r.id);
  }
  return out;
}

/** 原作 `XXSJUncleFather.checkSJhpList`：Fisher–Yates 洗牌（Math.random → 注入 rng）。 */
export function shuffleCandidates(ids: readonly number[], rng: RandomSource): number[] {
  const t = [...ids];
  for (let n = 0; n < t.length; n++) {
    const s = Math.floor(rng.next() * (n + 1));
    const tmp = t[n];
    t[n] = t[s];
    t[s] = tmp;
  }
  return t;
}

/**
 * 每次调用尝试补配对，返回本次新增进 `wubiInfo.role` 的成员 id（无配对返回 []）。
 * 主控会把它接进 timeSettlement.dayRefresh 的 6 月 1 日与 12 月 1 日。
 * 随机消耗与原文同序：先一次 `randInt(1,3)`，再洗牌 len 次。
 */
export function checkWubiInfoAdd(data: SaveData, deps: SettlementDeps): number[] {
  const st = ensureWubiState(data);
  if (!isWubiUnlocked(data)) return [];
  if (st.wubirole.length >= WUBI_MAX_PAIRS) return [];
  const cands = wubiCandidates(data, st);
  if (cands.length < 2) return [];
  let count = randInt(deps.rng, 1, 3);
  const half = Math.floor(cands.length / 2);
  if (count >= half) count = half;
  const room = WUBI_MAX_PAIRS - st.wubirole.length;
  if (count >= room) count = room;
  const shuffled = shuffleCandidates(cands, deps.rng);
  const added: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = shuffled[2 * i];
    const b = shuffled[2 * i + 1];
    if (!(a > 0) || !(b > 0)) continue;
    st.role.push(a, b);
    st.wubirole.push([a, b]);
    added.push(a, b);
  }
  return added;
}

/** 积分段 → 称号行：`points1<=points<=points2`，无命中取末行（原作 `endEven` 的 find + 兜底）。 */
export function wubiTitleRow(config: GameConfig, points: number): ConfigRow | undefined {
  const rows = config.rows("lz_wbch");
  if (rows.length === 0) return undefined;
  const p = Math.floor(num(points));
  const hit = rows.find((r) => num(r.points1) <= p && num(r.points2) >= p);
  return hit ?? rows[rows.length - 1];
}

/** 族榜排序：`wbjf` 降序、同分 id 升序（原作 `endEven` 的 sort 比较器）。 */
export function sortWubiRank(data: SaveData): void {
  const ids = idArray(data.wubiInfo.rank);
  ids.sort((a, b) => {
    const x = num(getRole3(data, a)?.wbjf);
    const y = num(getRole3(data, b)?.wbjf);
    return x === y ? a - b : y - x;
  });
  data.wubiInfo.rank = ids;
}

/** 族榜展示序（按积分重排一份副本；落盘 rank 已由 finishWubiBattle 排序，这里只做展示安全网）。 */
export function wubiRankOrder(data: SaveData): number[] {
  const ids = idArray(data.wubiInfo.rank);
  ids.sort((a, b) => {
    const x = num(getRole3(data, a)?.wbjf);
    const y = num(getRole3(data, b)?.wbjf);
    return x === y ? a - b : y - x;
  });
  return ids;
}

/** 族榜名次（1 起；未上榜 0），与族榜展示序一致。 */
export function wubiRankPosition(data: SaveData, roleId: number): number {
  const at = wubiRankOrder(data).indexOf(roleId);
  return at >= 0 ? at + 1 : 0;
}

export interface WubiMemberView {
  roleId: number;
  name: string;
  /** roleInfo1/roleInfo3 缺行时为 true（无法出战） */
  rowMissing: boolean;
  alive: boolean;
  jinjie: number;
  realmName: string;
  realmGrade: number;
  age: number;
  tianz: number;
  att: number;
  hp: number;
  def: number;
  speed: number;
  wbjf: number;
  titleId: number;
  titleName: string;
  titleGrade: number;
  /** 族榜名次（0 = 未上榜） */
  rank: number;
}

/** 单个成员的武比展示面（境界 / 四维 / 积分 / 称号 / 名次）。四维走 `getShowRoleAttInfo` 现算。 */
export function wubiMemberView(data: SaveData, deps: SettlementDeps, roleId: number): WubiMemberView {
  const r1 = getRole1(data, roleId);
  const r3 = getRole3(data, roleId);
  const realm = r1 ? deps.config.row("lz_realm", num(r1.jinjie)) : undefined;
  const att = r1 ? getShowRoleAttInfo(data, deps, roleId) : undefined;
  const titleId = num(r3?.wbch);
  const title = titleId > 0 ? deps.config.row("lz_wbch", titleId) : undefined;
  const full = r1 ? str(r1.xing) + str(r1.ming) : "";
  return {
    roleId,
    name: full || "#" + roleId,
    rowMissing: !r1 || !r3,
    alive: !!r1 && num(r1.death) !== 1,
    jinjie: num(r1?.jinjie),
    realmName: realm ? str(realm.name) : "未入品",
    realmGrade: realm ? num(realm.grade) : 0,
    age: num(r1?.age),
    tianz: num(r1?.tianz),
    att: num(att?.att),
    hp: num(att?.hp),
    def: num(att?.def),
    speed: num(att?.speed),
    wbjf: num(r3?.wbjf),
    titleId,
    titleName: title ? str(title.name) : "",
    titleGrade: title ? num(title.grade) : 0,
    rank: wubiRankPosition(data, roleId),
  };
}

export interface WubiPairView {
  index: number;
  pair: WubiPair;
  /** 出战者 = pair[1]（原作 role:[o[1]]，我方，乘丹药池） */
  fighter: WubiMemberView;
  /** 守擂者 = pair[0]（原作 enemy:[o[0]]，敌方，type=3 也乘丹药池、不吃符箓） */
  opponent: WubiMemberView;
  canFight: boolean;
  disabledReason: string;
}

/** 当前对阵列表（≤3 组）与每组可否开战的原因。 */
export function listWubiPairs(data: SaveData, deps: SettlementDeps): WubiPairView[] {
  const st = ensureWubiState(data);
  const unlocked = isWubiUnlocked(data);
  const unlockHint = wubiUnlockText(deps.config);
  return st.wubirole.map((pair, index) => {
    const fighter = wubiMemberView(data, deps, pair[1]);
    const opponent = wubiMemberView(data, deps, pair[0]);
    let reason = "";
    if (!unlocked) reason = unlockHint;
    else if (fighter.rowMissing) reason = "出战成员数据缺失，无法比武";
    else if (opponent.rowMissing) reason = "守擂成员数据缺失，无法比武";
    return { index, pair, fighter, opponent, canFight: reason === "", disabledReason: reason };
  });
}

export interface WubiRankRow {
  position: number;
  roleId: number;
  name: string;
  age: number;
  wbjf: number;
  titleId: number;
  titleName: string;
  titleGrade: number;
  alive: boolean;
}

/** 族榜：按积分降序展示已上榜成员（原作 `refreshRankInfo` 读 `wubiInfo.rank`）。 */
export function listWubiRank(data: SaveData, deps: SettlementDeps): WubiRankRow[] {
  return wubiRankOrder(data).map((roleId, i) => {
    const v = wubiMemberView(data, deps, roleId);
    return {
      position: i + 1,
      roleId,
      name: v.name,
      age: v.age,
      wbjf: v.wbjf,
      titleId: v.titleId,
      titleName: v.titleName,
      titleGrade: v.titleGrade,
      alive: v.alive,
    };
  });
}

export interface WubiTitleSegment {
  id: number;
  name: string;
  grade: number;
  points1: number;
  points2: number;
  attadd: number;
  hpadd: number;
  defadd: number;
  speedadd: number;
  expadd: number;
  /** 族榜中是否有人正持有该段位（窗口高亮用） */
  held: boolean;
}

/** 称号段位表（lz_wbch 全 20 行）+ 当前族中持有标记。 */
export function listWubiTitles(data: SaveData, deps: SettlementDeps): WubiTitleSegment[] {
  const held = new Set<number>();
  for (const roleId of wubiRankOrder(data)) {
    const t = num(getRole3(data, roleId)?.wbch);
    if (t > 0) held.add(t);
  }
  return deps.config.rows("lz_wbch").map((r) => ({
    id: r.id,
    name: str(r.name),
    grade: num(r.grade),
    points1: num(r.points1),
    points2: num(r.points2),
    attadd: num(r.attadd),
    hpadd: num(r.hpadd),
    defadd: num(r.defadd),
    speedadd: num(r.speedadd),
    expadd: num(r.expadd),
    held: held.has(r.id),
  }));
}

export interface WubiBattlePlan {
  pair: WubiPair;
  /** 我方出战成员（1 人） */
  roleIds: number[];
  /** 敌方单位（1 人），stats 取守擂者的 `getShowRoleAttInfo` 四维（丹药修正在战斗窗内叠加） */
  enemies: Array<{ name: string; stats: FighterStats }>;
  title: string;
  subtitle: string;
  /** 战斗窗口径：true = 武比（敌方也吃丹药、不吃符箓） */
  wubi: true;
}

export type WubiPlanResult =
  | { ok: true; plan: WubiBattlePlan }
  | { ok: false; reason: string };

/**
 * 构造战斗窗 payload 的业务面（窗口再补 `onFinish` 闭包后交给 `openZhandou`）。
 * 敌方四维用 `getShowRoleAttInfo`（与 `WZhandou` type=3 同口径），这里不叠丹药——
 * 战斗窗经 `battleFlow.buildBattleSetupFor` 统一叠加，避免重复放大。
 */
export function wubiBattlePlan(data: SaveData, deps: SettlementDeps, pair: WubiPair): WubiPlanResult {
  const st = ensureWubiState(data);
  const found = st.wubirole.some((p) => p[0] === pair[0] && p[1] === pair[1]);
  if (!found) return { ok: false, reason: "该对阵已结束或已变更" };
  if (!isWubiUnlocked(data)) return { ok: false, reason: wubiUnlockText(deps.config) };
  const fighter = wubiMemberView(data, deps, pair[1]);
  const opponent = wubiMemberView(data, deps, pair[0]);
  if (fighter.rowMissing) return { ok: false, reason: "出战成员数据缺失，无法比武" };
  if (opponent.rowMissing) return { ok: false, reason: "守擂成员数据缺失，无法比武" };
  const enemyStats = getShowRoleAttInfo(data, deps, pair[0]) as unknown as FighterStats;
  return {
    ok: true,
    plan: {
      pair: [pair[0], pair[1]],
      roleIds: [pair[1]],
      enemies: [{ name: opponent.name, stats: enemyStats }],
      title: `武比 · ${fighter.name} 对 ${opponent.name}`,
      subtitle: `胜者 +${WUBI_WIN_POINTS} 积分、败者 +${WUBI_LOSE_POINTS} 积分；双方同食丹药、不吃符箓。`,
      wubi: true,
    },
  };
}

export interface WubiFightSide {
  roleId: number;
  name: string;
  pointsBefore: number;
  pointsAfter: number;
  titleBefore: number;
  titleBeforeName: string;
  titleAfter: number;
  titleAfterName: string;
  rankBefore: number;
  rankAfter: number;
}

export type WubiFinishResult =
  | { ok: false; reason: string; text: string }
  | { ok: true; win: boolean; text: string; winner: WubiFightSide; loser: WubiFightSide };

/**
 * 单侧积分与称号落盘（复刻 `WWubi1.endEven` 的单人分支）：
 * `wbjf += add` → 按段位写 `wbch` → 未上榜则 push → 重算月修 `changeRoleExpGet`。
 */
function applyWubiScore(
  data: SaveData, deps: SettlementDeps, roleId: number, add: number,
): { pointsBefore: number; pointsAfter: number; titleBefore: number; titleAfter: number } {
  const r3 = getRole3(data, roleId);
  const before = num(r3?.wbjf);
  const titleBefore = num(r3?.wbch);
  const after = before + add;
  const row = wubiTitleRow(deps.config, after);
  if (r3) {
    r3.wbjf = after;
    if (row) r3.wbch = row.id;
  }
  const rank = idArray(data.wubiInfo.rank);
  if (!rank.includes(roleId)) {
    rank.push(roleId);
    data.wubiInfo.rank = rank;
  }
  // 原作 endEven 对胜者、败者各调一次 changeRoleExpGet（只重算 expDay）。
  changeRoleExpGet(data, deps, roleId);
  return { pointsBefore: before, pointsAfter: after, titleBefore, titleAfter: num(r3?.wbch) };
}

function sideView(
  data: SaveData, deps: SettlementDeps, roleId: number,
  points: { pointsBefore: number; pointsAfter: number; titleBefore: number; titleAfter: number },
  rankBefore: number,
): WubiFightSide {
  const beforeRow = points.titleBefore > 0 ? deps.config.row("lz_wbch", points.titleBefore) : undefined;
  const afterRow = points.titleAfter > 0 ? deps.config.row("lz_wbch", points.titleAfter) : undefined;
  const r1 = getRole1(data, roleId);
  const full = r1 ? str(r1.xing) + str(r1.ming) : "";
  return {
    roleId,
    name: full || "#" + roleId,
    pointsBefore: points.pointsBefore,
    pointsAfter: points.pointsAfter,
    titleBefore: points.titleBefore,
    titleBeforeName: beforeRow ? str(beforeRow.name) : "",
    titleAfter: points.titleAfter,
    titleAfterName: afterRow ? str(afterRow.name) : "",
    rankBefore,
    rankAfter: wubiRankPosition(data, roleId),
  };
}

/**
 * 落一次武比结果（由战斗窗 `onFinish` 的发起方闭包调用）：
 * 移除该对阵与排除集 → 胜者 +5 / 败者 +1 → 写称号 → rank push+排序 → 双方重算月修。
 * `win` 语义与 `ZhandouFinish.win` 一致（true = 我方胜 = pair[1] 胜）。
 */
export function finishWubiBattle(
  data: SaveData, deps: SettlementDeps, pair: WubiPair, win: boolean,
): WubiFinishResult {
  const st = ensureWubiState(data);
  const index = st.wubirole.findIndex((p) => p[0] === pair[0] && p[1] === pair[1]);
  if (index < 0) return { ok: false, reason: "该对阵已结束或已变更", text: "这场武比已经结算过，未重复计分。" };
  // 原文 fun 回调：先移除对阵与排除集，再 endEven。
  st.wubirole.splice(index, 1);
  for (const id of [pair[0], pair[1]]) {
    const at = st.role.indexOf(id);
    if (at >= 0) st.role.splice(at, 1);
  }
  const winnerId = win ? pair[1] : pair[0];
  const loserId = win ? pair[0] : pair[1];
  const rankBeforeWinner = wubiRankPosition(data, winnerId);
  const rankBeforeLoser = wubiRankPosition(data, loserId);
  const w = applyWubiScore(data, deps, winnerId, WUBI_WIN_POINTS);
  const l = applyWubiScore(data, deps, loserId, WUBI_LOSE_POINTS);
  sortWubiRank(data);
  const winner = sideView(data, deps, winnerId, w, rankBeforeWinner);
  const loser = sideView(data, deps, loserId, l, rankBeforeLoser);
  const fmtRank = (n: number): string => (n > 0 ? `第 ${n} 名` : "未上榜");
  const text =
    `${winner.name} 胜：积分 ${winner.pointsBefore}→${winner.pointsAfter}，称号「${winner.titleAfterName}」，族榜 ${fmtRank(winner.rankAfter)}；` +
    `${loser.name} 负：积分 ${loser.pointsBefore}→${loser.pointsAfter}，称号「${loser.titleAfterName}」，族榜 ${fmtRank(loser.rankAfter)}。`;
  return { ok: true, win, text, winner, loser };
}

/** 解除一组配对（原作 `WWubi1` 配对卡上的 `btn_no`）：只移出对阵与排除集，不改积分。 */
export function cancelWubiPair(data: SaveData, pair: WubiPair): { ok: boolean; text: string } {
  const st = ensureWubiState(data);
  const index = st.wubirole.findIndex((p) => p[0] === pair[0] && p[1] === pair[1]);
  if (index < 0) return { ok: false, text: "该对阵已结束或已变更。" };
  st.wubirole.splice(index, 1);
  for (const id of [pair[0], pair[1]]) {
    const at = st.role.indexOf(id);
    if (at >= 0) st.role.splice(at, 1);
  }
  return { ok: true, text: "已解除这组配对，下次配对日可重新编排。" };
}
