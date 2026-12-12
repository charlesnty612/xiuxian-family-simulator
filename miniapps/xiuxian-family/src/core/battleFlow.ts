/**
 * 战斗流程编排（P2-B）：把 battle.ts 的纯数值面串成「一次可结算、可回放」的战斗。
 * battle.ts 保持零 diff：战前修正、站位映射、出手序、互斥链全部复用其导出，
 * 本文件只负责 站位归一 -> 逐次出手 -> 逐次记录 -> 终局判定，并补上 battle.simulateBattle
 * 没有的逐次出手记录（战斗窗要按出手回放，不能只拿最终结果）。
 *
 * 原文依据（只读反编译 modules/WZhandou.ts）：
 * - `WZhandou.init(t)`：t = { type, enemy[], role[], pos, fun }；type=3 为武比口径
 *   （敌方走 getShowRoleAttInfo + 丹药加成），其余 type 敌方走符箓削弱且每维下限 1；
 *   `this.rolePos = t.pos || {}`。
 * - `WZhandou.initAllData`：敌方站位 1..6 -> enemyAtk 直映射，我方默认 roleAtk 映射、
 *   pos 指定时改用 roleAtk[指定阵位]；出手序按速度降序合并（我方取 roleInfo2 原速，
 *   敌方取符箓/丹药修正后的速度），同速保持入列顺序（敌方先入列）。
 * - `WZhandou.startAtk`：curHuihe 每手 +1，出手队列耗尽后从存活者重填，死者不再出手。
 * - `WZhandou.checkisOver`：任一方全灭即终局；curHuihe > outHuihe(240) 判我方负，无平局；
 *   终局回调 `this.fun(isWin, {enemy, role})` 只给死亡列表，不写业务存档。
 *
 * 契约：本文件是纯函数（data/deps/rng 注入），不碰 DOM、不写存档、不用 Math.random。
 */
import {
  buildBattleOrder, pickTarget, resolveSingleAttack,
  type BattleSetup, type FighterStats,
} from "./battle.js";
import { getRole1, type SettlementDeps } from "./settlement.js";
import type { RandomSource } from "./random.js";
import type { SaveData } from "./types.js";

/** 战斗发起方（决定数值口径与上层落盘面，见 P2-接口与边界 §10 战斗窗契约）。 */
export type BattleKind = "duishou" | "wubi" | "hunt" | "duel" | "evil" | "visit";

/** 出手上限：原作 WZhandou.outHuihe = 240，第 241 次出手判负（无平局）。 */
export const MAX_BATTLE_ACTIONS = 240;

/** 单侧最多 6 个单位（原作 initAllData 只填 1..6 六个站位格）。 */
export const MAX_BATTLE_UNITS = 6;

/**
 * 原作 WZhandou.roleAtk：我方「阵位 seq」->「展示站位 pos」的固定映射。
 * battle.ts 未导出该常量（只导出了按站位选敌的 ATK_TABLE），本文件保留同一张表；
 * 单测用 battle.buildBattleOrder 的默认产出对齐这张表，防止两处漂移。
 */
export const ROLE_FORMATION: Record<number, number> = { 1: 4, 2: 5, 3: 6, 4: 1, 5: 2, 6: 3 };

/** 伤害段位标签：键取 battle.resolveSingleAttack 的 damageSegments 键（101..106）。 */
export const DAMAGE_SEGMENT_LABELS: Record<number, string> = {
  101: "普通", 102: "免疫", 103: "反弹", 104: "破防", 105: "暴击", 106: "吸血",
};

export interface BattleEnemySpec {
  /** 展示名（原作由各系统自己拼：家族成员名 / 凶兽名 / 陪练名） */
  name: string;
  stats: FighterStats;
}

export interface BattleSpec {
  kind: BattleKind;
  /** 我方参战成员 id（≤6；顺序即默认阵位序） */
  roleIds: number[];
  /** 敌方单位（≤6），顺序即敌方站位 1..6 */
  enemies: BattleEnemySpec[];
  /** 我方指定阵位：roleId -> 阵位 seq(1..6)；缺省用 roleAtk 默认映射 */
  rolePos?: Record<number, number>;
  /** 覆盖 battle.buildBattleOrder 的 type（3=武比）；缺省按 kind 推导 */
  type?: number;
}

export interface BattleActionLog {
  /** 第几次出手（从 1 起；原作 curHuihe） */
  action: number;
  attackerId: number;
  attackerSide: "role" | "enemy";
  attackerName: string;
  defenderId: number;
  defenderName: string;
  attackerPos: number;
  defenderPos: number;
  /** 伤害段（101 普通 / 102 免疫 / 103 反弹 / 104 破防 / 105 暴击 / 106 吸血） */
  segments: Record<number, number>;
  totalToDefender: number;
  healToAttacker: number;
  reflectToAttacker: number;
  attackerHp: number;
  attackerHpMax: number;
  defenderHp: number;
  defenderHpMax: number;
  /** 本次出手造成的死亡者 id（1~2 个） */
  died: number[];
}

export interface BattleUnitView {
  id: number;
  side: "role" | "enemy";
  name: string;
  pos: number;
  hp: number;
  hpMax: number;
  att: number;
  def: number;
  speed: number;
  dead: boolean;
}

export interface BattleRunResult {
  winner: "role" | "enemy";
  /** 出手次数（等于原作 curHuihe） */
  rounds: number;
  /** 死亡 id（角色为 roleId，敌方为 1000+index，与 battle.ts 一致） */
  dieList: number[];
  /** 死亡的敌方下标，对齐 BattleSpec.enemies（供发起方按自己的敌人清单落盘） */
  deadEnemyIndexes: number[];
  /** 死亡的我方成员 id */
  deadRoleIds: number[];
  log: BattleActionLog[];
  units: BattleUnitView[];
}

/** 战斗口径：武比（WWubi1）敌方也吃丹药、不吃符箓；其余系统敌方一律吃符箓削弱。 */
export function battleTypeOf(kind: BattleKind): number {
  return kind === "wubi" ? 3 : 0;
}

/** 成员展示名（姓+名）；缺行时退回 #id，避免战斗窗因脏数据抛错。 */
export function battleRoleName(data: SaveData, roleId: number): string {
  const r = getRole1(data, roleId);
  if (!r) return "#" + roleId;
  const full = String(r.xing ?? "") + String(r.ming ?? "");
  return full || "#" + roleId;
}

/**
 * 名单校验（防呆，不进入数值）：0 敌 / 0 我 / 超过 6 人 / 重复成员。
 * battle.buildBattleOrder 对空队直接抛错（PD-002 兜底），窗口必须事前给出可读原因。
 */
export function battleSpecError(spec: BattleSpec | null | undefined): string | null {
  if (!spec) return "缺少参战参数";
  if (!Array.isArray(spec.roleIds) || spec.roleIds.length === 0) return "我方无人出战";
  if (!Array.isArray(spec.enemies) || spec.enemies.length === 0) return "敌方无人出战";
  if (spec.roleIds.length > MAX_BATTLE_UNITS) return `我方出战人数超过 ${MAX_BATTLE_UNITS}`;
  if (spec.enemies.length > MAX_BATTLE_UNITS) return `敌方单位超过 ${MAX_BATTLE_UNITS}`;
  if (new Set(spec.roleIds).size !== spec.roleIds.length) return "我方出战名单有重复成员";
  return null;
}

/**
 * 我方阵位归一：roleId -> 阵位 seq(1..6)，缺省按名单顺序 1..6（对应默认站位 4/5/6/1/2/3）。
 * 非法值（<1 / >6 / 非数）回退到顺序位；撞位者顺延到下一个空位，保证 1..6 一一对应
 * （battle.buildBattleOrder 对撞位不做去重，会在 roleByPos 上互相覆盖，故在此处理）。
 */
export function normalizeRolePositions(roleIds: number[], rolePos?: Record<number, number>): Record<number, number> {
  const used = new Set<number>();
  const out: Record<number, number> = {};
  for (let i = 0; i < roleIds.length; i++) {
    const rid = roleIds[i];
    const raw = Math.floor(Number(rolePos?.[rid]));
    let seq = raw >= 1 && raw <= MAX_BATTLE_UNITS ? raw : i + 1;
    if (used.has(seq)) {
      seq = 0;
      for (let c = 1; c <= MAX_BATTLE_UNITS; c++) {
        if (!used.has(c)) { seq = c; break; }
      }
    }
    if (!seq) break; // 超过 6 人：交给 battleSpecError 拦，这里不造新站位
    used.add(seq);
    out[rid] = seq;
  }
  return out;
}

/**
 * 改我方阵位（战斗窗下拉）：交换语义——目标阵位上已有同伴时两人互换，
 * 其余人不动，结果仍是 1..6 的一一对应。
 */
export function assignRolePosition(
  roleIds: number[], rolePos: Record<number, number> | undefined, roleId: number, seq: number,
): Record<number, number> {
  const next = normalizeRolePositions(roleIds, rolePos);
  if (!Number.isFinite(seq) || seq < 1 || seq > MAX_BATTLE_UNITS) return next;
  const from = next[roleId];
  if (from === undefined || from === seq) return next;
  const other = roleIds.find((id) => next[id] === seq);
  if (other !== undefined) next[other] = from;
  next[roleId] = seq;
  return next;
}

/** 段位标签：按 damageSegments 的键（而不是数值）判定，破防/免疫等段可能记 0 值也照样打标签。 */
export function segmentTags(segments: Record<number, number> | undefined): string[] {
  if (!segments) return [];
  return Object.keys(segments)
    .map(Number)
    .filter((k) => DAMAGE_SEGMENT_LABELS[k] !== undefined)
    .sort((a, b) => a - b)
    .map((k) => DAMAGE_SEGMENT_LABELS[k]);
}

/** 建场（站位/出手序/战前修正）：直接复用 battle.buildBattleOrder，站位先归一。 */
export function buildBattleSetupFor(data: SaveData, deps: SettlementDeps, spec: BattleSpec): BattleSetup {
  // 原作站位只有 1..6 六格（WZhandou.atk/enemyAtk 表），超过 6 人建场会拿到 undefined 站位，
  // 进而在结算循环里选不到目标。这里前置报错，由窗口显示「战斗数据不可用」而不是卡死。
  if (spec.roleIds.length > 6 || spec.enemies.length > 6) {
    throw new Error("battle supports at most 6 vs 6 (WZhandou 六格站位)");
  }
  return buildBattleOrder(data, deps, spec.enemies.map((e) => e.stats), spec.roleIds, {
    type: spec.type ?? battleTypeOf(spec.kind),
    rolePos: normalizeRolePositions(spec.roleIds, spec.rolePos),
  });
}

/**
 * 打一场并留下逐次出手记录。终局规则与 battle.simulateBattle 一致：
 * 一方全灭即终局；出手数 > 240 判我方负；无平局；死者立刻从出手队列摘除。
 * 随机数只为每次出手的 resolveSingleAttack 抽取，不额外消耗。
 */
export function runBattle(
  data: SaveData, deps: SettlementDeps, spec: BattleSpec, rng: RandomSource,
): BattleRunResult {
  const problem = battleSpecError(spec);
  if (problem) throw new Error("battle spec invalid: " + problem);
  const setup = buildBattleSetupFor(data, deps, spec);
  const byId = new Map<number, { id: number; side: "role" | "enemy"; stats: FighterStats; name: string }>();
  const enemyIndexById = new Map<number, number>();
  const enemyIds = new Set<number>();
  const roleIds = new Set<number>();
  setup.units.forEach((u) => {
    if (u.side === "enemy") {
      const ix = u.id - 1000;
      enemyIds.add(u.id);
      enemyIndexById.set(u.id, ix);
      byId.set(u.id, { id: u.id, side: "enemy", stats: { ...u.stats }, name: spec.enemies[ix]?.name ?? "敌方" + (ix + 1) });
    } else {
      roleIds.add(u.id);
      byId.set(u.id, { id: u.id, side: "role", stats: { ...u.stats }, name: battleRoleName(data, u.id) });
    }
  });
  const dead = new Set<number>();
  const dieList: number[] = [];
  const log: BattleActionLog[] = [];
  let queue = [...setup.order];
  let actions = 0;
  // skipped：站位或目标缺失的单位只跳过、不再回到队列。没有这层，queue 会在「全员无目标」时
  // 无限重填（for(;;) 永不退出）。正常数据下 skipped 恒为空。
  const skipped = new Set<number>();
  for (;;) {
    if (queue.length === 0) queue = setup.order.filter((id) => !dead.has(id) && !skipped.has(id));
    const atkId = queue.shift();
    if (atkId === undefined) break;
    const atk = byId.get(atkId);
    if (!atk || dead.has(atkId)) continue;
    const atkPos = atk.side === "role" ? setup.rolePos[atkId] : setup.enemyPos[atkId];
    if (atkPos === undefined) { skipped.add(atkId); continue; }
    const target = pickTarget(atkPos, setup.enemyByPos, setup.roleByPos, dead, atk.side);
    if (!target) { skipped.add(atkId); continue; }
    const def = byId.get(target.targetId);
    if (!def) continue;
    actions += 1;
    const res = resolveSingleAttack(atk.stats, def.stats, rng);
    atk.stats = res.attacker;
    def.stats = res.defender;
    const died: number[] = [];
    if (def.stats.hp <= 0 && !dead.has(def.id)) {
      def.stats.hp = 0;
      dead.add(def.id);
      dieList.push(def.id);
      died.push(def.id);
      const ix = queue.indexOf(def.id);
      if (ix >= 0) queue.splice(ix, 1);
    }
    if (atk.stats.hp <= 0 && !dead.has(atk.id)) {
      atk.stats.hp = 0;
      dead.add(atk.id);
      dieList.push(atk.id);
      died.push(atk.id);
      const ix = queue.indexOf(atk.id);
      if (ix >= 0) queue.splice(ix, 1);
    }
    log.push({
      action: actions,
      attackerId: atk.id,
      attackerSide: atk.side,
      attackerName: atk.name,
      defenderId: def.id,
      defenderName: def.name,
      attackerPos: atkPos,
      defenderPos: target.defPos,
      segments: res.damageSegments,
      totalToDefender: res.totalToDefender,
      healToAttacker: res.healToAttacker,
      reflectToAttacker: res.reflectToAttacker,
      attackerHp: atk.stats.hp,
      attackerHpMax: atk.stats.hpMax ?? atk.stats.hp,
      defenderHp: def.stats.hp,
      defenderHpMax: def.stats.hpMax ?? def.stats.hp,
      died,
    });
    const enemyAllDead = [...enemyIds].every((id) => dead.has(id));
    const roleAllDead = [...roleIds].every((id) => dead.has(id));
    let winner: "role" | "enemy" | undefined;
    if (enemyAllDead) winner = "role";
    else if (roleAllDead) winner = "enemy";
    else if (actions > MAX_BATTLE_ACTIONS) winner = "enemy";
    if (winner) return finish(winner, actions, dieList, log, byId, setup, enemyIndexById, dead);
  }
  return finish("enemy", actions, dieList, log, byId, setup, enemyIndexById, dead);
}

function finish(
  winner: "role" | "enemy",
  rounds: number,
  dieList: number[],
  log: BattleActionLog[],
  byId: Map<number, { id: number; side: "role" | "enemy"; stats: FighterStats; name: string }>,
  setup: BattleSetup,
  enemyIndexById: Map<number, number>,
  dead: Set<number>,
): BattleRunResult {
  const units: BattleUnitView[] = [];
  for (const u of setup.units) {
    const row = byId.get(u.id)!;
    const pos = u.side === "role" ? setup.rolePos[u.id] : setup.enemyPos[u.id];
    units.push({
      id: u.id,
      side: u.side,
      name: row.name,
      pos: pos ?? 0,
      hp: row.stats.hp,
      hpMax: row.stats.hpMax ?? row.stats.hp,
      att: row.stats.att,
      def: row.stats.def,
      speed: row.stats.speed,
      dead: dead.has(u.id),
    });
  }
  const deadEnemyIndexes = dieList
    .filter((id) => enemyIndexById.has(id))
    .map((id) => enemyIndexById.get(id)!)
    .sort((a, b) => a - b);
  const deadRoleIds = dieList.filter((id) => !enemyIndexById.has(id));
  return { winner, rounds, dieList: [...dieList], deadEnemyIndexes, deadRoleIds, log, units };
}
