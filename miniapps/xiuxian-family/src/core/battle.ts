/**
 * 战斗纯数值面（复刻 WZhandou 的战修正 / 选序 / 选敌 / 互斥链 / 终局）。
 * 同速 tie-break 与空队终局属 PD-001/002 未定项：同速按入列顺序（JS sort 稳定性面）；
 * 空队入口直接抛错由调用方防呆，不进入结算（新实现决定，已标 pending）。
 */
import type { RandomSource } from "./random.js";
import type { SaveData } from "./types.js";
import type { SettlementDeps } from "./settlement.js";
import { getShowRoleAttInfo } from "./settlement.js";

export interface FighterStats {
  att: number; hp: number; def: number; speed: number;
  bj_rate: number; bj_value: number; xx_rate: number; xx_value: number;
  ft_rate: number; ft_value: number; mm_rate: number; mm_value: number; pf_rate: number;
  hpMax?: number;
}

export const DAMAGE_COLOR: Record<number, [number, number, number]> = {
  101: [226, 62, 30], 102: [0, 253, 152], 103: [48, 147, 255],
  104: [216, 59, 255], 105: [253, 132, 0], 106: [91, 253, 0],
};

export const ATK_TABLE: Record<number, number[]> = {
  1: [4, 1, 5, 2, 6, 3], 4: [4, 1, 5, 2, 6, 3],
  2: [5, 2, 4, 1, 6, 3], 5: [5, 2, 4, 1, 6, 3],
  3: [6, 3, 4, 1, 5, 2], 6: [6, 3, 4, 1, 5, 2],
};

function clampMin1(v: number): number { return v > 0 ? v : 1; }

/** 非武比(type!=3)敌方战修正：hp/def/att/speed 经 zhifu 折减 floor 后下限 1。 */
export function applyZhifuEnemy(data: SaveData, raw: FighterStats): FighterStats {
  const z = data.zhifu;
  const hp0 = Math.floor((1 - z.hpDes / 100) * (raw.hp || 100));
  const def0 = Math.floor((1 - z.defDes / 100) * raw.def);
  const att0 = Math.floor((1 - z.attDes / 100) * raw.att);
  const sp0 = Math.floor((1 - z.spDes / 100) * raw.speed);
  return {
    ...raw,
    hp: clampMin1(hp0), hpMax: clampMin1(hp0),
    def: clampMin1(def0), att: clampMin1(att0), speed: clampMin1(sp0),
  };
}

/** 丹药战修正（双方共用面）：hp 先定 hpMax/hp，再 att/def/speed floor 放大（无下限钳，原作仅敌 type!=3 钳）。 */
export function applyLiandan(data: SaveData, s: FighterStats): FighterStats {
  const d = data.liandan;
  const hp = Math.floor((s.hp || 100) * (1 + d.hpAdd / 100));
  return {
    ...s,
    hpMax: hp, hp,
    att: Math.floor(s.att * (1 + d.attAdd / 100)),
    def: Math.floor(s.def * (1 + d.defAdd / 100)),
    speed: Math.floor(s.speed * (1 + d.spAdd / 100)),
  };
}

export interface BattleUnit {
  id: number;
  side: "role" | "enemy";
  sortSpeed: number;
  stats: FighterStats;
}

export interface BattleSetup {
  units: BattleUnit[];
  /** 出手序 id 列表（已按 sortSpeed 降序；我方 sortSpeed=roleInfo2 原速、敌方=修正速）。 */
  order: number[];
  rolePos: Record<number, number>;
  enemyPos: Record<number, number>;
  roleByPos: Record<number, number>;
  enemyByPos: Record<number, number>;
}

/**
 * initAllData 数值面：敌方站位序 1..6→enemyAtk 直映射；我方默认 roleAtk 映射，
 * rolePos 指定站位时改用 roleAtk[指定站位]。排序键：敌方用修正 speed，我方用 roleInfo2 原 speed。
 */
export function buildBattleOrder(
  data: SaveData,
  deps: SettlementDeps,
  enemyRaw: FighterStats[],
  roleIds: number[],
  opts: { type?: number; rolePos?: Record<number, number> } = {},
): BattleSetup {
  const type = opts.type ?? 0;
  const rolePosOpt = opts.rolePos ?? {};
  const enemyAtk: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 };
  const roleAtk: Record<number, number> = { 1: 4, 2: 5, 3: 6, 4: 1, 5: 2, 6: 3 };
  if (enemyRaw.length === 0 || roleIds.length === 0) {
    throw new Error("battle requires non-empty enemy and role teams (PD-002 fallback)");
  }
  const units: BattleUnit[] = [];
  const entries: Array<{ id: number; speed: number }> = [];
  const rolePosMap: Record<number, number> = {};
  const enemyPosMap: Record<number, number> = {};
  const roleByPos: Record<number, number> = {};
  const enemyByPos: Record<number, number> = {};
  // 敌方：原始 id 用 1000+ 编号（原作 enemy.push(1000++)），展示面以站位区分。
  enemyRaw.forEach((raw, i) => {
    const id = 1000 + i;
    const posSeq = i + 1;
    const pos = enemyAtk[posSeq];
    let stats: FighterStats;
    if (type === 3) {
      // 武比敌 = 敌方成员显示面 + 丹药修正（getShowRoleAttInfo 后四维丹放大）。
      const shown = raw;
      const hp = Math.floor((shown.hp || 100) * (1 + data.liandan.hpAdd / 100));
      stats = {
        ...shown,
        hpMax: hp, hp,
        att: Math.floor(shown.att * (1 + data.liandan.attAdd / 100)),
        def: Math.floor(shown.def * (1 + data.liandan.defAdd / 100)),
        speed: Math.floor(shown.speed * (1 + data.liandan.spAdd / 100)),
      };
    } else {
      stats = applyZhifuEnemy(data, raw);
    }
    enemyPosMap[id] = pos;
    enemyByPos[pos] = id;
    units.push({ id, side: "enemy", sortSpeed: stats.speed, stats });
    entries.push({ id, speed: stats.speed });
  });
  for (let i = 0; i < roleIds.length; i++) {
    const rid = roleIds[i];
    const seq = i + 1;
    let pos = roleAtk[seq];
    if (rolePosOpt[rid]) pos = roleAtk[rolePosOpt[rid]];
    rolePosMap[rid] = pos;
    roleByPos[pos] = rid;
    const raw2 = data.roleInfo2.objs[String(rid)] as unknown as FighterStats | undefined;
    const shown = getShowRoleAttInfo(data, deps, rid) as unknown as FighterStats;
    const stats = applyLiandan(data, shown);
    units.push({ id: rid, side: "role", sortSpeed: raw2?.speed ?? 0, stats });
    entries.push({ id: rid, speed: raw2?.speed ?? 0 });
  }
  const sorted = [...entries].sort((a, b) => b.speed - a.speed);
  return { units, order: sorted.map((e) => e.id), rolePos: rolePosMap, enemyPos: enemyPosMap, roleByPos, enemyByPos };
}

/** 站位固定序选敌：按攻击者站位查 ATK_TABLE，首个存活者为目标（无随机）。 */
export function pickTarget(atkPos: number, enemyByPos: Record<number, number>, roleByPos: Record<number, number>, dead: Set<number>, attackerSide: "role" | "enemy"): { targetId: number; defPos: number } | undefined {
  const table = ATK_TABLE[atkPos];
  if (!table) return undefined;
  const byPos = attackerSide === "role" ? enemyByPos : roleByPos;
  for (const p of table) {
    const id = byPos[p];
    if (id !== undefined && !dead.has(id)) return { targetId: id, defPos: p };
  }
  return undefined;
}

export interface SingleAttackResult {
  damageSegments: Record<number, number>;
  totalToDefender: number;
  healToAttacker: number;
  reflectToAttacker: number;
  attacker: FighterStats;
  defender: FighterStats;
}

/** 单次攻击互斥链（破防104 > 暴击105 > 吸血106 > 普通101）+ 防御段（免疫102 与 反弹103 互斥）。 */
export function resolveSingleAttack(attacker: FighterStats, defender: FighterStats, rng: RandomSource): SingleAttackResult {
  const atk: FighterStats = { ...attacker };
  const def: FighterStats = { ...defender };
  const seg: Record<number, number> = {};
  let total = 0;
  const l1 = 100 * rng.next();
  if (atk.pf_rate && atk.pf_rate >= l1) {
    seg[104] = 0;
    seg[101] = -atk.att;
    total = -atk.att;
  } else {
    const l2 = 100 * rng.next();
    if (atk.bj_rate && atk.bj_rate >= l2) {
      let base = atk.att - def.def;
      if (base <= 0) base = 1;
      const dmg = Math.floor(base * (1 + atk.bj_value / 100));
      seg[105] = -dmg;
      total = -dmg;
    } else {
      const l3 = 100 * rng.next();
      let base = atk.att - def.def;
      if (base <= 0) base = 1;
      if (atk.xx_rate && atk.xx_rate >= l3) {
        const heal = Math.floor(base * (atk.xx_value / 100));
        seg[101] = -base;
        seg[106] = heal;
        total = -base;
        atk.hp = Math.min((atk.hpMax ?? atk.hp) >= 0 ? (atk.hpMax ?? Number.POSITIVE_INFINITY) : atk.hp, atk.hp + heal);
        // 原作结算钳顶在回合尾统一做；此处即时钳到 hpMax（与 BATT-007 钳顶期望一致）。
        if (atk.hpMax !== undefined && atk.hp > atk.hpMax) atk.hp = atk.hpMax;
      } else {
        seg[101] = -base;
        total = -base;
      }
    }
  }
  let reflect = 0;
  const l4 = 100 * rng.next();
  if (def.mm_rate && def.mm_rate >= l4) {
    let t = def.mm_value / 100;
    if (t <= 0) t = 0;
    const incoming = -total;
    const reduce = Math.floor(incoming * t);
    for (const k of Object.keys(seg)) {
      seg[Number(k)] += reduce;
      if (seg[Number(k)] >= 0) seg[Number(k)] = 0;
    }
    total += reduce;
    seg[102] = def.mm_value > 100 ? 100 : def.mm_value;
    if (total >= 0) total = 0;
  } else {
    const l5 = 100 * rng.next();
    if (def.ft_rate && def.ft_rate >= l5) {
      const incoming = -total;
      const ref = Math.floor(incoming * (1 + def.ft_value / 100));
      seg[103] = -ref;
      reflect = ref;
    }
  }
  def.hp = Math.max(0, def.hp + total);
  if (reflect > 0) {
    atk.hp = Math.max(0, atk.hp - reflect);
  }
  const healApplied = seg[106] ? Math.max(0, Math.min(seg[106], (atk.hpMax ?? atk.hp) - (atk.hp - (seg[106] ?? 0)))) : 0;
  void healApplied;
  return { damageSegments: seg, totalToDefender: total, healToAttacker: seg[106] ?? 0, reflectToAttacker: reflect, attacker: atk, defender: def };
}

export interface BattleOutcome {
  winner: "role" | "enemy";
  rounds: number;
  dieList: number[];
  units: BattleUnit[];
}

/** 整场自动结算（checkisOver 面）：每回合一击，241 回合判负（curHuihe>240），死者摘除续打。
 * attacker/defender 的 hp 在副本上推进，原始存档行不改（原作 roleInfo 为展示副本面）。 */
export function simulateBattle(_data: SaveData, _deps: SettlementDeps, setup: BattleSetup, rng: RandomSource): BattleOutcome {
  const byId = new Map<number, BattleUnit>();
  for (const u of setup.units) byId.set(u.id, { ...u, stats: { ...u.stats } });
  const enemyIds = new Set(setup.units.filter((u) => u.side === "enemy").map((u) => u.id));
  const roleIds = new Set(setup.units.filter((u) => u.side === "role").map((u) => u.id));
  const dead = new Set<number>();
  const dieList: number[] = [];
  let queue = [...setup.order];
  let rounds = 0;
  for (;;) {
    rounds += 1;
    if (queue.length === 0) {
      queue = setup.order.filter((id) => !dead.has(id));
    }
    const atkId = queue.shift();
    if (atkId === undefined) break;
    const atkUnit = byId.get(atkId);
    if (!atkUnit || dead.has(atkId)) continue;
    const atkPos = atkUnit.side === "role" ? setup.rolePos[atkId] : setup.enemyPos[atkId];
    if (atkPos === undefined) continue;
    const target = pickTarget(atkPos, setup.enemyByPos, setup.roleByPos, dead, atkUnit.side);
    if (!target) continue;
    const defUnit = byId.get(target.targetId);
    if (!defUnit) continue;
    const res = resolveSingleAttack(atkUnit.stats, defUnit.stats, rng);
    atkUnit.stats = res.attacker;
    defUnit.stats = res.defender;
    if (defUnit.stats.hp <= 0 && !dead.has(defUnit.id)) {
      defUnit.stats.hp = 0;
      dead.add(defUnit.id);
      dieList.push(defUnit.id);
      const ix = queue.indexOf(defUnit.id);
      if (ix >= 0) queue.splice(ix, 1);
    }
    if (atkUnit.stats.hp <= 0 && !dead.has(atkUnit.id)) {
      atkUnit.stats.hp = 0;
      dead.add(atkUnit.id);
      dieList.push(atkUnit.id);
      const ix = queue.indexOf(atkUnit.id);
      if (ix >= 0) queue.splice(ix, 1);
    }
    const enemyDead = [...enemyIds].every((id) => dead.has(id));
    const roleDead = [...roleIds].every((id) => dead.has(id));
    let verdict: "role" | "enemy" | undefined;
    if (enemyDead) verdict = "role";
    else if (roleDead) verdict = "enemy";
    else if (rounds > 240) verdict = "enemy";
    if (verdict) {
      return { winner: verdict, rounds, dieList, units: [...byId.values()] };
    }
  }
  return { winner: "enemy", rounds, dieList, units: [...byId.values()] };
}

export function roleDisplayName(data: SaveData, roleId: number): string {
  void data;
  return String(roleId);
}
