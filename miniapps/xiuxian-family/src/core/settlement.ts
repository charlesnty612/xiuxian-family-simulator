/**
 * 纯核心结算（对应原作 XXSJDog / XXSJUnclelFun / XXSJTimefhF / WZhandou 的可复刻数值面）。
 * 全部经 GameConfig 读真实生成表，不手抄表值；随机一律走注入 RandomSource，
 * 其中整区间抽取复刻原作 xxSjNumgt/xxSjNumLsitgt 的 Math.round 口径。
 * 本文件不依赖 DOM/网络/时钟循环，可单测；SaveStore 持久化由 GameSession 在钩子返回后统一 saveDirty。
 */
import type { GameConfig, ConfigRow } from "./configRuntime.js";
import { parseNeed } from "./configRuntime.js";
import type { RandomSource } from "./random.js";
import type { SaveData, RoleInfo1Row, RoleInfo3Row } from "./types.js";
import type { GameDate } from "./clock.js";
import { clearAnjiOnRealmUpEnabled, expGainScale, incomeScale, monthlyUseScale } from "./balance.js";
// 第 4 批 R20：家族志向倍率（叶模块，无循环依赖；未定志时返回 null → 原始表达式零改动）。
import { factionExpScale, factionIncomeScale, factionStatsScale } from "./factionRules.js";

export interface SettlementDeps { config: GameConfig; rng: RandomSource }

function num(v: unknown): number { return typeof v === "number" && Number.isFinite(v) ? v : 0; }

/** 原作 xxSjNumgt(t,e)=round(random*(e-t)+t) 闭区间整数抽取（注入随机源复刻）。 */
export function randInt(rng: RandomSource, lo: number, hi: number): number {
  return Math.round(rng.next() * (hi - lo) + lo);
}
/** 原作 xxSjNumLsitgt(t,e,1)[0]：单次闭区间抽取。 */
export function randInt1(rng: RandomSource, lo: number, hi: number): number {
  return randInt(rng, lo, hi);
}
/** 原作 xxSjNumLsitgt2：不重复抽 n 个闭区间值（去重重掷）。 */
export function randDistinct(rng: RandomSource, lo: number, hi: number, n: number): number[] {
  const out: number[] = [];
  let guard = 0;
  while (out.length < n && guard++ < 10000) {
    const v = randInt(rng, lo, hi);
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

export function findFlairByTianz(cfg: GameConfig, tianz: number): ConfigRow | undefined {
  const rows = cfg.rows("lz_flair") as unknown as Array<{ flair1: number; id: number }>;
  let best: { flair1: number; id: number } | undefined = rows[0];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (!(r.flair1 <= tianz)) break;
    best = rows[i];
  }
  return best as unknown as ConfigRow | undefined;
}

export function xxGtStage(age: number, zhuyan: boolean): number {
  if (zhuyan) return 4;
  const a = age;
  if (a >= 1 && a <= 3) return 1;
  if (a >= 4 && a <= 10) return 2;
  if (a >= 11 && a <= 18) return 3;
  if (a >= 19 && a <= 30) return 4;
  if (a >= 31 && a <= 50) return 5;
  if (a >= 51 && a <= 80) return 6;
  if (a >= 81) return 7;
  return 1;
}

export function getRole1(data: SaveData, id: number | string): RoleInfo1Row | undefined {
  return data.roleInfo1.objs[String(id)];
}
export function getRole3(data: SaveData, id: number | string): RoleInfo3Row | undefined {
  return data.roleInfo3.objs[String(id)];
}
export function isAliveRow(r: RoleInfo1Row | undefined): boolean {
  return !!r && !r.death;
}
export function findFamilyNoBaby(data: SaveData): RoleInfo1Row[] {
  return Object.values(data.roleInfo1.objs).filter((r) => !r.death && !r.embryonic);
}

/** setRoleInfoPage：四维/率值增量累加，减法钳 0（原作 XXSJDog.setRoleInfoPage）。 */
export function applyRolePage(data: SaveData, add: Record<string, unknown>, roleId: number, subtract = false): void {
  const row = data.roleInfo2.objs[String(roleId)] as unknown as Record<string, number> | undefined;
  if (!row) return;
  for (const k of Object.keys(add)) {
    if (k === "id") continue;
    const v = num(add[k]);
    if (subtract) {
      row[k] = (row[k] ?? 0) - v;
      if (row[k] <= 0) row[k] = 0;
    } else {
      row[k] = (row[k] ?? 0) + v;
    }
  }
}

/** addExp：exp += floor(expDay*mult*count)+fixed，jinjie>0 守卫；dry=true 时复制行试算不落盘。 */
export function addExp(data: SaveData, deps: SettlementDeps, roleId: number, opts: { count?: number; mult?: number; fixed?: number; dry?: boolean } = {}): number {
  void deps;
  const count = opts.count ?? 1;
  const mult = opts.mult ?? 1;
  const fixed = opts.fixed ?? 0;
  const r1 = getRole1(data, roleId);
  const r3 = getRole3(data, roleId);
  if (!r1 || !r3 || !(r1.jinjie > 0)) return 0;
  const gained = Math.floor((r3.expDay || 0) * mult * count) + fixed;
  if (!opts.dry) r1.exp = (r1.exp || 0) + gained;
  return gained;
}

/**
 * changeRoleExpGet：基础=gongfaAdd.exp+flair.exp；加成率逐项 add/100 一次 floor；
 * peak 经 xFInfo.lv-1 查 lz_peak 分组行；灵纹 lwid>0 且查不到时钳末行（values 末行）。
 * 缺行按 0。返回并写回 expDay。
 */
export function changeRoleExpGet(data: SaveData, deps: SettlementDeps, roleId: number): number {
  const cfg = deps.config;
  const r1 = getRole1(data, roleId);
  const r3 = getRole3(data, roleId);
  if (!r1 || !r3) return 0;
  let base = num((r3.gongfaAdd as Record<string, unknown>)?.exp);
  const flair = cfg.row("lz_flair", r1.flairId);
  if (flair) base += num(flair.exp);
  let rate = 0;
  const addOf = (table: string, id: number) => {
    const row = cfg.row(table, id);
    if (row) rate += num(row.add) / 100;
  };
  if (r1.peak) {
    const xf = data.xFInfo.objs[String(r1.peak)] as { id: number; lv: number } | undefined;
    if (xf) {
      const prow = cfg.groupRow("lz_peak", xf.id, "id", xf.lv - 1);
      if (prow) rate += num(prow.add) / 100;
    }
  }
  addOf("lz_body", r1.body);
  addOf("lz_stamp", r1.stamp);
  if (data.liandan.xlAdd) rate += data.liandan.xlAdd / 100;
  addOf("lz_gas", r3.gasId);
  addOf("lz_gather", r3.gatherId);
  addOf("lz_dougie", r3.dougieId);
  addOf("lz_dongtian", r3.dongtianId);
  addOf("lz_jiedan", r3.danX);
  addOf("lz_jiedan", r3.danW);
  addOf("lz_jiedan", r3.danG);
  addOf("lz_vein", data.diMaiInfo.id);
  const lw = cfg.row("lz_lingwen", data.diMaiInfo.lwid);
  if (lw) rate += num(lw.add) / 100;
  else if (data.diMaiInfo.lwid > 0) {
    const all = cfg.rows("lz_lingwen");
    const last = all[all.length - 1];
    if (last) rate += num(last.add) / 100;
  }
  const wb = cfg.row("lz_wbch", r3.wbch);
  if (wb) rate += num(wb.expadd) / 100;
  // 平衡层（默认倍率 1）：按境界归一化的修为曲线，见 core/balance.ts。
  const scaled = Math.floor(base * (1 + rate)) * expGainScale(cfg, num(r1.jinjie));
  // 第 4 批 R20：家族志向·修为倍率（未定志时 fs 为 null，结果与原表达式逐位一致）。
  const fs = factionExpScale(data);
  const expDay = fs ? Math.floor((scaled * fs.num) / fs.den) : Math.floor(scaled);
  r3.expDay = expDay;
  return expDay;
}

export function lingshiCostRole(data: SaveData, deps: SettlementDeps, roleId: number): number {
  const r1 = getRole1(data, roleId);
  const r3 = getRole3(data, roleId);
  if (!r1 || !r3) return 0;
  const row = deps.config.row("lz_realm", r1.jinjie);
  const use = row ? num(row.use) : 0;
  // 平衡层：月耗倍率（默认 1 = 原作）。
  r3.lsUse = Math.floor(use * monthlyUseScale());
  return use;
}

/**
 * upJingjie：循环进境。原作满级判定 a.id == lz_realm.values.length，
 * values 含 k0 共 89 行，故到 id 88 时 88 != 89 不置 -1（基线 CULT-005 记 88/isXl=-1，
 * 与原文存在口径差；此处按原文实现，测试中单独披露该差异，不迁就 fixtures）。
 * dry=true 在副本上试算：原作传 o.exp+=n 的副本，不写 jjInfo/roleInfo2/lsUse。
 */
export function upJingjie(data: SaveData, deps: SettlementDeps, roleId: number, opts: { dry?: boolean; bonusExp?: number } = {}): { curjj: number; nexjj: number; upNum: number; addExp: number } {
  const dry = !!opts.dry;
  const bonus = opts.bonusExp ?? 0;
  const src1 = getRole1(data, roleId);
  const src3 = getRole3(data, roleId);
  if (!src1 || !src3) return { curjj: 0, nexjj: 0, upNum: 0, addExp: bonus };
  const r1: RoleInfo1Row = dry ? { ...src1 } : src1;
  const r3: RoleInfo3Row = dry ? { ...src3 } : src3;
  if (dry) r1.exp = (r1.exp || 0) + bonus;
  let curjj = r1.jinjie;
  let nexjj = r1.jinjie;
  let leveled = false;
  for (;;) {
    const next = deps.config.row("lz_realm", r1.jinjie + 1) as { id: number; exp: number } | undefined;
    if (next && next.id > 1 && (r1.exp || 0) >= next.exp) {
      r1.exp = (r1.exp || 0) - next.exp;
      r1.jinjie = next.id;
      leveled = true;
      nexjj = r1.jinjie;
      if (!dry) {
        if (!data.pmdInfo.jjInfo.includes(r1.id)) data.pmdInfo.jjInfo.push(r1.id);
        applyRolePage(data, next as unknown as Record<string, unknown>, r1.id);
        lingshiCostRole(data, deps, r1.id);
      }
      const total = deps.config.rows("lz_realm").length;
      if (next.id === total) {
        if (!dry) r3.isXl = -1;
        break;
      }
    } else break;
  }
  if (leveled && !dry) {
    const cur = getRole1(data, roleId);
    if (cur) {
      addLifeRecord(data, cur.id, [1, cur.age, curjj, nexjj]);
      // 可玩平衡：境界每提升一级自动清空暗疾（默认关闭 = 原作仅图腾 6 级消除暗疾事件）。
      if (clearAnjiOnRealmUpEnabled() && num(cur.anji) > 0) cur.anji = 0;
    }
  }
  if (!dry) {
    // applyRolePage/lingshiCostRole 已直写 data 行；r1/r3 与之同引用时无额外动作。
    void r3;
  }
  return { curjj, nexjj, upNum: nexjj - curjj, addExp: bonus };
}

/** addNewRoleInfoSp 的数值面：sp 累加串（15/10 去重见原作；其余直接拼接）。 */
export function addLifeRecord(data: SaveData, roleId: number, rec: number[]): void {
  const key = String(roleId);
  let cur = data.roleInfo4.roleSp[key] ?? "";
  const kind = rec[0] || 0;
  if (kind > 0) {
    const tag = "|sp" + kind;
    if ((kind === 15 || kind === 10) && cur.includes(tag)) return;
    let s = tag;
    for (let i = 1; i < rec.length; i++) s += "-" + rec[i];
    cur += s;
  }
  data.roleInfo4.roleSp[key] = cur;
}

/** addRoleInfoOne：tianz 增加时重算 flairId 并刷新 expDay（原作 XXSJDog.addRoleInfoOne）。 */
export function addRoleInfoOne(data: SaveData, deps: SettlementDeps, add: Record<string, unknown>, roleId: number): void {
  const r1 = getRole1(data, roleId);
  if (!r1) return;
  for (const k of Object.keys(add)) {
    const cur = (r1 as unknown as Record<string, unknown>)[k];
    (r1 as unknown as Record<string, unknown>)[k] = (typeof cur === "number" ? cur : 0) + num(add[k]);
    if (k === "tianz") {
      const f = findFlairByTianz(deps.config, r1.tianz);
      if (f) r1.flairId = f.id;
      changeRoleExpGet(data, deps, roleId);
    }
  }
}

export function initRolePageInfo(data: SaveData, deps: SettlementDeps, roleId: number): void {
  const r1 = getRole1(data, roleId);
  if (!r1) return;
  const realm = deps.config.row("lz_realm", r1.jinjie);
  if (realm) applyRolePage(data, realm as unknown as Record<string, unknown>, roleId);
  changeRoleExpGet(data, deps, roleId);
  lingshiCostRole(data, deps, roleId);
}

export function checkUpExp(data: SaveData, deps: SettlementDeps, roleId: number, count = 0, dry = false): { gained: number; up: ReturnType<typeof upJingjie> } {
  const gained = addExp(data, deps, roleId, { count, dry });
  const up = upJingjie(data, deps, roleId, { dry, bonusExp: dry ? gained : 0 });
  return { gained, up };
}

/** getShowRoleAttInfo：大阵 addArr 与 wbch 四维百分比映射（att←[1]、hp←[0]、def←[2]、speed←[3]）。 */
export function getShowRoleAttInfo(data: SaveData, deps: SettlementDeps, roleId: number): Record<string, number> {
  const base = { id: roleId, att: 0, hp: 0, def: 0, speed: 0, bj_rate: 0, bj_value: 0, xx_rate: 0, xx_value: 0, ft_rate: 0, ft_value: 0, mm_rate: 0, mm_value: 0, pf_rate: 0 };
  const n = data.roleInfo2.objs[String(roleId)] as unknown as Record<string, number> | undefined;
  if (!n) return base;
  const oArr = data.dazhenInfo.addArr ?? [0, 0, 0, 0];
  const idx = [0, 0, 0, 0];
  const r3 = getRole3(data, roleId);
  const wb = r3 ? deps.config.row("lz_wbch", r3.wbch) : undefined;
  if (wb) {
    idx[1] = num(wb.attadd); idx[0] = num(wb.hpadd); idx[2] = num(wb.defadd); idx[3] = num(wb.speedadd);
  }
  // 第 4 批 R20：家族志向·四维倍率（未定志时 fs 为 null，结果与原表达式逐位一致）。
  const fs = factionStatsScale(data);
  const shown = (raw: number, add: number): number => {
    const v = num(raw) * ((add / 100) + 1);
    return fs ? Math.floor((v * fs.num) / fs.den) : Math.floor(v);
  };
  return {
    id: roleId,
    att: shown(n.att, (oArr[1] ?? 0) + idx[1]),
    hp: shown(n.hp, (oArr[0] ?? 0) + idx[0]),
    def: shown(n.def, (oArr[2] ?? 0) + idx[2]),
    speed: shown(n.speed, (oArr[3] ?? 0) + idx[3]),
    bj_rate: num(n.bj_rate), bj_value: num(n.bj_value), xx_rate: num(n.xx_rate), xx_value: num(n.xx_value),
    ft_rate: num(n.ft_rate), ft_value: num(n.ft_value), mm_rate: num(n.mm_rate), mm_value: num(n.mm_value), pf_rate: num(n.pf_rate),
  };
}

/** initGoldAdd：逐业 floor(output*count*(1+add/100)) 求和 + duishouAdd → goldAdd。 */
export function initGoldAdd(data: SaveData, deps: SettlementDeps): number {
  let total = 0;
  for (const row of Object.values(data.chanyInfo.objs)) {
    const est = deps.config.row("lz_estate", row.id);
    if (est && row.count > 0) total += Math.floor(num(est.output) * row.count * (1 + row.add / 100));
  }
  // 平衡层：产业月收倍率（默认 1 = 原作）。
  const scaled = (total + (data.base.duishouAdd || 0)) * incomeScale();
  // 第 4 批 R20：家族志向·月收倍率（未定志时 fs 为 null，结果与原表达式逐位一致）。
  const fs = factionIncomeScale(data);
  data.base.goldAdd = fs ? Math.floor((scaled * fs.num) / fs.den) : Math.floor(scaled);
  return data.base.goldAdd;
}

/**
 * 神源替代汇率：灵石（type 1）或仙晶（type 2）不足时，可用神源自动补足差额。
 * 1 神源 = 100 仙晶 = 1000 灵石；整枚神源兑开，用不完的部分留在原币种（按整数找零，不浪费价值）。
 */
export const SHENYUAN_SUBSTITUTE_RATE: Readonly<Record<1 | 2, number>> = { 1: 1000, 2: 100 };

function shenyuanNeedFor(balance: number, amount: number, rate: number): number {
  const deficit = amount - balance;
  if (deficit <= 0) return 0;
  return Math.ceil(deficit / rate - 1e-9);
}

/** 资源增减（addConst/useConst 数值面）：type 1金币 2仙晶(本地直加减) 3推演 4神源 5大阵宝玉。 */
export function checkConst(data: SaveData, t: [number, number]): boolean {
  if (t[0] === 1) {
    if (data.base.gold >= t[1]) return true;
    return data.base.shenyuan >= shenyuanNeedFor(data.base.gold, t[1], SHENYUAN_SUBSTITUTE_RATE[1]);
  }
  if (t[0] === 2) {
    if (data.base.diamond >= t[1]) return true;
    return data.base.shenyuan >= shenyuanNeedFor(data.base.diamond, t[1], SHENYUAN_SUBSTITUTE_RATE[2]);
  }
  if (t[0] === 3) return data.base.tuiyan >= t[1];
  if (t[0] === 4) return data.base.shenyuan >= t[1];
  if (t[0] === 5) return (data.dazhenInfo.num || 0) >= t[1];
  return true;
}
export function addConst(data: SaveData, t: [number, number]): void {
  if (t[0] === 1) data.base.gold += t[1];
  else if (t[0] === 2) data.base.diamond += t[1];
  else if (t[0] === 3) data.base.tuiyan += t[1];
  else if (t[0] === 4) data.base.shenyuan += t[1];
  else if (t[0] === 5) data.dazhenInfo.num = (data.dazhenInfo.num || 0) + t[1];
}
function spendWithShenyuan(data: SaveData, key: "gold" | "diamond", amount: number, rate: number): boolean {
  const balance = data.base[key];
  if (balance >= amount) {
    data.base[key] = balance - amount;
    if (key === "gold" && data.base.gold <= 0) data.base.gold = 0;
    return true;
  }
  const need = shenyuanNeedFor(balance, amount, rate);
  if (data.base.shenyuan < need) return false;
  data.base.shenyuan -= need;
  if (data.base.shenyuan <= 0) data.base.shenyuan = 0;
  const left = balance + need * rate - amount;
  data.base[key] = left > 0 ? left : 0;
  return true;
}

export function useConst(data: SaveData, t: [number, number]): boolean {
  if (t[0] === 1) return spendWithShenyuan(data, "gold", t[1], SHENYUAN_SUBSTITUTE_RATE[1]);
  if (t[0] === 2) return spendWithShenyuan(data, "diamond", t[1], SHENYUAN_SUBSTITUTE_RATE[2]);
  if (t[0] === 3) { if (data.base.tuiyan < t[1]) return false; data.base.tuiyan -= t[1]; if (data.base.tuiyan <= 0) data.base.tuiyan = 0; return true; }
  if (t[0] === 4) { if (data.base.shenyuan < t[1]) return false; data.base.shenyuan -= t[1]; if (data.base.shenyuan <= 0) data.base.shenyuan = 0; return true; }
  if (t[0] === 5) { if ((data.dazhenInfo.num || 0) < t[1]) return false; data.dazhenInfo.num -= t[1]; return true; }
  return true;
}

/**
 * 多笔费用合并预检（同一动作同时付多种资源/多笔费用时使用）：
 * 神源是灵石与仙晶的共同替补池，逐笔检查单看都够并不代表合计够；这里按扣费顺序完整模拟一遍。
 */
export function checkConstAll(data: SaveData, costs: ReadonlyArray<readonly [number, number]>): boolean {
  let gold = data.base.gold;
  let diamond = data.base.diamond;
  let tuiyan = data.base.tuiyan;
  let shenyuan = data.base.shenyuan;
  let dazhen = data.dazhenInfo.num || 0;
  for (const [type, amount] of costs) {
    if (type === 1) {
      if (gold >= amount) gold -= amount;
      else {
        const need = shenyuanNeedFor(gold, amount, SHENYUAN_SUBSTITUTE_RATE[1]);
        if (shenyuan < need) return false;
        shenyuan -= need;
        gold = gold + need * SHENYUAN_SUBSTITUTE_RATE[1] - amount;
      }
    } else if (type === 2) {
      if (diamond >= amount) diamond -= amount;
      else {
        const need = shenyuanNeedFor(diamond, amount, SHENYUAN_SUBSTITUTE_RATE[2]);
        if (shenyuan < need) return false;
        shenyuan -= need;
        diamond = diamond + need * SHENYUAN_SUBSTITUTE_RATE[2] - amount;
      }
    } else if (type === 3) {
      if (tuiyan < amount) return false;
      tuiyan -= amount;
    } else if (type === 4) {
      if (shenyuan < amount) return false;
      shenyuan -= amount;
    } else if (type === 5) {
      if (dazhen < amount) return false;
      dazhen -= amount;
    }
  }
  return true;
}

/** 多笔费用原子扣费：先用 checkConstAll 合计预检（含神源替代），通过后再逐笔扣，不会扣到一半失败。 */
export function useConstAll(data: SaveData, costs: ReadonlyArray<readonly [number, number]>): boolean {
  if (!checkConstAll(data, costs)) return false;
  for (const [type, amount] of costs) {
    if (!useConst(data, [type, amount])) return false;
  }
  return true;
}

/** 功法装卸（setGongfaStap）：pageType 五键增减钳 0；装后刷新 expDay（原作调 changeRoleExpGet）。 */
export const GONGFA_PAGE_KEYS = ["att", "hp", "def", "speed", "exp"] as const;
export function setGongfaStap(data: SaveData, deps: SettlementDeps, gongRow: Record<string, unknown>, roleId: number, equip = true): void {
  const r3 = getRole3(data, roleId);
  if (!r3) return;
  const bag = r3.gongfaAdd as Record<string, number>;
  for (const k of GONGFA_PAGE_KEYS) {
    if (!(k in gongRow)) continue;
    const v = num(gongRow[k]);
    bag[k] = bag[k] || 0;
    if (equip) bag[k] += v;
    else { bag[k] -= v; if (bag[k] <= 0) bag[k] = 0; }
  }
  if (num(gongRow.exp) > 0) changeRoleExpGet(data, deps, roleId);
}

/** 功法换位（原作流程）：先装新到新成员、再卸旧于原成员，gongfa 数组同步。返回是否成功换位。 */
export function swapGongfa(data: SaveData, deps: SettlementDeps, gongUpRow: Record<string, unknown>, gongId: number, fromId: number, toId: number): boolean {
  const from3 = getRole3(data, fromId);
  const to3 = getRole3(data, toId);
  if (!from3 || !to3) return false;
  setGongfaStap(data, deps, gongUpRow, toId, true);
  to3.gongfa.push(gongId);
  setGongfaStap(data, deps, gongUpRow, fromId, false);
  const ix = from3.gongfa.indexOf(gongId);
  if (ix >= 0) from3.gongfa.splice(ix, 1);
  return true;
}

function gongfaCapacityValue(row: Record<string, unknown>): number {
  if (num(row.exp) !== 0) return num(row.exp);
  if (num(row.att) !== 0) return num(row.att);
  if (num(row.hp) !== 0) return num(row.hp);
  if (num(row.def) !== 0) return num(row.def);
  return num(row.speed);
}

/**
 * 一键功法分配（gongfafenpei 数值面，原作 WB 槽一键）：
 * 先撤全部（onekeyCancel 等价：清 num 槽、gongfaPos 全 -1、卸加成、gongfa=[]），
 * 候选 = findFamilynoBaby 且 stamp 为真；按 kind 1..5 逐类、类内主增量降序，
 * 容量 = 当前行 num，填满该行槽位后停（候选游标 n 跨行续进，与原作一致）。
 * 排序键沿用游戏已有 xianfengfpSort/gongfa_Sort 的默认序（此处按输入序稳定；UI 排序由 P1 接）。
 */
export function gongfafenpei(data: SaveData, deps: SettlementDeps): void {
  const cfg = deps.config;
  // onekeyCancel
  for (const gf of Object.values(data.gfInfo.objs)) {
    for (let t = 0; t < (gf.num?.length ?? 0); t++) {
      const rid = gf.num[t];
      if (rid) {
        const r1 = getRole1(data, rid);
        if (r1) r1.gongfaPos = [-1, -1, -1, -1, -1, -1];
        gf.num[t] = 0;
        const grow = cfg.groupRow("lz_gong_up", gf.id, "gong_id", gf.lv - 1);
        if (grow) setGongfaStap(data, deps, grow as unknown as Record<string, unknown>, rid, false);
        const r3 = getRole3(data, rid);
        if (r3) r3.gongfa = [];
      }
    }
  }
  const candidates = findFamilyNoBaby(data).filter((r) => !!r.stamp);
  let cursor = 0;
  for (let kind = 1; kind <= 5; kind++) {
    const pool = Object.values(data.gfInfo.objs).filter((gf) => {
      const g = cfg.row("lz_gong", gf.id) as { kind?: number } | undefined;
      return g?.kind === kind;
    });
    const entries: Array<{ gfId: number; jiacheng: number; row: Record<string, unknown>; num: number }> = [];
    for (const gf of pool) {
      const grow = cfg.groupRow("lz_gong_up", gf.id, "gong_id", gf.lv - 1) as Record<string, unknown> | undefined;
      if (!grow) continue;
      entries.push({ gfId: gf.id, jiacheng: gongfaCapacityValue(grow), row: grow, num: num(grow.num) });
    }
    entries.sort((a, b) => b.jiacheng - a.jiacheng);
    for (const e of entries) {
      const gf = data.gfInfo.objs[String(e.gfId)];
      if (!gf) continue;
      if (!Array.isArray(gf.num)) gf.num = [];
      let slot = 0;
      for (let i = cursor; i < candidates.length; i++) {
        const c = candidates[i];
        c.gongfaPos[kind] = slot;
        gf.num[slot] = c.id;
        cursor += 1;
        slot += 1;
        setGongfaStap(data, deps, e.row, c.id, true);
        const r3 = getRole3(data, c.id);
        if (r3) r3.gongfa.push(e.gfId);
        if (slot >= e.num) break;
      }
    }
  }
}

/**
 * 仙峰占用检查与一键分配数值面：容量=当前 lv 行 num；加成率取当前行 add/100。
 * fenpeiXianfeng 先 onekeyCancel 全清（原作显式全清，与 peak 残留 pending 无关），
 * 候选=findFamilynoBaby 且 stamp，峰按 add 降序顺序填槽。
 */
export function peakCapacity(data: SaveData, deps: SettlementDeps, peakId: number): number {
  const xf = data.xFInfo.objs[String(peakId)] as { id: number; lv: number } | undefined;
  if (!xf) return 0;
  const row = deps.config.groupRow("lz_peak", xf.id, "id", xf.lv - 1);
  return row ? num(row.num) : 0;
}
export function peakOccupants(data: SaveData, peakId: number): number[] {
  const xf = data.xFInfo.objs[String(peakId)];
  return xf ? (xf.num ?? []).filter((v) => !!v) : [];
}
export function fenpeiXianfeng(data: SaveData, deps: SettlementDeps): void {
  for (const xf of Object.values(data.xFInfo.objs)) {
    for (let t = 0; t < (xf.num?.length ?? 0); t++) {
      const rid = xf.num[t];
      if (rid) {
        const r1 = getRole1(data, rid);
        if (r1) r1.peak = 0;
        xf.num[t] = 0;
        changeRoleExpGet(data, deps, rid);
      }
    }
  }
  const candidates = findFamilyNoBaby(data).filter((r) => !!r.stamp);
  const peaks = Object.values(data.xFInfo.objs).map((xf) => {
    const row = deps.config.groupRow("lz_peak", xf.id, "id", xf.lv - 1);
    return { xf, add: row ? num(row.add) : 0, num: row ? num(row.num) : 0 };
  }).sort((a, b) => b.add - a.add);
  let cursor = 0;
  for (const p of peaks) {
    if (!Array.isArray(p.xf.num)) p.xf.num = [];
    let slot = 0;
    for (let i = cursor; i < candidates.length; i++) {
      const c = candidates[i];
      c.peak = p.xf.id;
      p.xf.num[slot] = c.id;
      cursor += 1;
      slot += 1;
      changeRoleExpGet(data, deps, c.id);
      if (slot >= p.num) break;
    }
  }
}

/** 大阵单型升级（WDazhen）：扣 [5,need]、lvArr[type]++、addArr[type]=新行 add；满级无下行。 */
export function dazhenUpgrade(data: SaveData, deps: SettlementDeps, type: number): boolean {
  const idx = type - 1;
  if (idx < 0 || idx > 3) return false;
  const curLv = data.dazhenInfo.lvArr[idx] ?? 0;
  const next = deps.config.groupRow("lz_dz", type, "type", curLv + 1) as { need?: number; add?: number } | undefined;
  if (!next) return false;
  const need = num(next.need);
  if (!useConst(data, [5, need])) return false;
  data.dazhenInfo.lvArr[idx] = curLv + 1;
  data.dazhenInfo.addArr[idx] = num(next.add);
  return true;
}

/** 图腾增量连升（WJiazututen.endEven）：exp 累加后按当前 lv 行 guard_exp 递进扣减（增量门槛）。 */
export function tutenGainExp(data: SaveData, deps: SettlementDeps, gain: number): { ups: number } {
  const jz = data.jzttInfo;
  let total = (jz.exp || 0) + gain;
  let ups = 0;
  for (;;) {
    const row = deps.config.groupRow("lz_guard_lv", jz.id, "guard_id", jz.lv) as { guard_exp?: number } | undefined;
    if (row && total >= num(row.guard_exp)) {
      total -= num(row.guard_exp);
      jz.lv += 1;
      ups += 1;
    } else break;
  }
  jz.exp = total;
  return { ups };
}

/** 评价升阶（lz_clan_title）：impetus 达下一阶门槛则 titId+1（不扣声势）；奖励串 award 分段直发（type2仙晶本地直发、type3推演）。 */
export function pingjiaUp(data: SaveData, deps: SettlementDeps): { upped: boolean; awardText?: string } {
  const next = deps.config.row("lz_clan_title", data.shijiaInfo.titId + 1);
  if (!next) return { upped: false };
  if (data.shijiaInfo.impetus < 0) data.shijiaInfo.impetus = 0;
  if (data.shijiaInfo.impetus < num(next.impetus)) return { upped: false };
  data.shijiaInfo.titId += 1;
  const award = typeof next.award === "string" ? next.award : "";
  const parts = award.split("|").map((s) => parseInt(s, 10));
  // award 形如 "2|50|3|50"：成对 [type,count] 顺序发放（单机本地直发，不走广告分支）。
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const t = parts[i];
    const c = parts[i + 1];
    if (Number.isFinite(t) && Number.isFinite(c)) addConst(data, [t, c]);
  }
  return { upped: true, awardText: award };
}

/** 地脉付费升级（SAVE-007 数值面）：付下一行 need([1,10]) 后 id 到下一行，add 全员修为重算口径由调用方 changeRoleExpGet 生效。 */
export function dimaiUpgrade(data: SaveData, deps: SettlementDeps): boolean {
  const next = deps.config.row("lz_vein", data.diMaiInfo.id + 1);
  if (!next) return false;
  const need = parseNeed(next.need);
  if (need.length >= 2) {
    if (!useConst(data, [need[0], need[1]])) return false;
  }
  data.diMaiInfo.id = next.id;
  return true;
}

/** 历练归来结算（WLilian2 数值面）：每人 tianz+=add_flair（重算 flairId/expDay），宝数按 award_bao_num 区间掷；
 * 总数 0 时随机 1 人得 1 件。宝物品类抽取（lz_lilian_award/lz_bao）需掉落池，本层只定数量与天资，返回每人数。 */
export function lilianSettle(data: SaveData, deps: SettlementDeps, memberIds: number[], lilianRow: { add_flair?: number; award_bao_num1?: number; award_bao_num2?: number }): { perMember: Record<number, number>; total: number; flairGains: Record<number, number> } {
  const lo = num(lilianRow.award_bao_num1);
  const hi = num(lilianRow.award_bao_num2);
  const perMember: Record<number, number> = {};
  const flairGains: Record<number, number> = {};
  let total = 0;
  for (const id of memberIds) {
    const n = randInt1(deps.rng, lo, hi);
    perMember[id] = n;
    total += n;
    flairGains[id] = num(lilianRow.add_flair);
    addRoleInfoOne(data, deps, { tianz: num(lilianRow.add_flair) }, id);
  }
  if (total <= 0 && memberIds.length > 0) {
    const pick = memberIds[randInt(deps.rng, 0, memberIds.length - 1)] ?? memberIds[0];
    perMember[pick] = (perMember[pick] || 0) + 1;
    total = 1;
  }
  return { perMember, total, flairGains };
}

/**
 * initGoldAdd 之外的月末账（monthRefresh 扣费尾段已在 settlement.time 中实现）：
 * 此处提供可复用的月耗顺序算子（lsUse 降序、isXl>=0 守卫、够付维持不够停修），
 * 供 monthRefresh 与单元测试共用同一公式。
 */
export function monthLsUseSettle(data: SaveData): { order: number[]; lsCZc: number; remainder: number } {
  let a = data.base.goldAdd;
  data.pmdInfo.lsCAdd = a;
  const t = data.base.gold;
  const ids = Object.keys(data.roleInfo3.objs);
  ids.sort((x, y) => (data.roleInfo3.objs[y].lsUse || 0) - (data.roleInfo3.objs[x].lsUse || 0));
  let sum = 0;
  for (const k of ids) {
    const o = data.roleInfo3.objs[k];
    if (o.isXl >= 0) {
      if (a + t >= o.lsUse) { a -= o.lsUse; sum += o.lsUse; o.isXl = 1; }
      else o.isXl = 0;
    }
  }
  data.pmdInfo.lsCZc = sum;
  if (a >= 0) addConst(data, [1, a]);
  else useConst(data, [1, -a]);
  data.pmdInfo.lsZc += data.pmdInfo.lsCZc;
  data.pmdInfo.lsAdd += data.pmdInfo.lsCAdd;
  return { order: ids.map(Number), lsCZc: sum, remainder: a };
}

/** 缘分候选五条件合取（findYuanfenRen 原文：push 在 jinjie&&stamp&&!peiou 门内，age>=18 且存活）。 */
export function findYuanfenRen(data: SaveData): Array<{ id: number }> {
  const out: RoleInfo1Row[] = [];
  for (const id of Object.keys(data.bloodFamily.objs)) {
    const r = getRole1(data, id);
    if (!r) continue;
    if (r.death) continue;
    if (r.age < 18 || !r.jinjie || !r.stamp || r.peiou) continue;
    out.push(r);
  }
  return out;
}

/** 婚礼三档价目（WTufashijian2）：普通=(和)^2*ratio 金币(type1)；不办=0；盛大=(和)*ratio 仙晶(type2) 下限10。 */
export function weddingQuote(deps: SettlementDeps, sumJinjie: number, tier: 1 | 2 | 3): { costType: number; cost: number; impetus: number } {
  const row = deps.config.row("lz_nuptial", tier);
  const ratio = row ? num(row.ratio) : 0;
  const impetus = row ? num(row.impetus) : 0;
  if (tier === 1) return { costType: 1, cost: Math.pow(sumJinjie, 2) * ratio, impetus };
  if (tier === 2) return { costType: 0, cost: 0, impetus };
  let cost = sumJinjie * ratio;
  if (cost < 10) cost = 10;
  return { costType: 2, cost, impetus };
}

/** 子嗣预算（getAfrerNum）：tabId=1 恒 3；否则掷 1..10000，>5000→3、>1500→2、否则 1（严格大于）。 */
export function getAfrerNum(deps: SettlementDeps, tabId: number): number {
  if (tabId === 1) return 3;
  const t = randInt1(deps.rng, 1, 10000);
  if (t > 5000) return 3;
  return t > 1500 ? 2 : 1;
}

/**
 * 生育排除链（inoculationMan 人选面）：女方(roleInfo1) 与配偶存活、子女<3、末胎非胚胎、
 * 下代人数<10、本代 tabId<20、年龄和<=300、hou>child.length 才入选。
 * 唯一首胎有效率 ×10 的概率面由 fertilityRate 表达（rate 取 lz_event_rate 509，基线 222）。
 */
export function fertilityCandidates(data: SaveData): RoleInfo1Row[] {
  const genCount: Record<number, number> = {};
  for (const id of Object.keys(data.bloodFamily.objs)) {
    const r = getRole1(data, id);
    if (r) genCount[r.tabId] = (genCount[r.tabId] || 0) + 1;
  }
  const out: RoleInfo1Row[] = [];
  for (const id of Object.keys(data.femaleRole.objs)) {
    const e = getRole1(data, id);
    if (!e || e.death) continue;
    const mate = e.peiou ? getRole1(data, e.peiou) : undefined;
    if (!mate || mate.death) continue;
    if (e.child.length >= 3) continue;
    if (e.child.length > 0) {
      const last = getRole1(data, e.child[e.child.length - 1]);
      if (last && last.embryonic) continue;
    }
    if ((genCount[e.tabId + 1] || 0) >= 10) continue;
    if (e.tabId >= 20) continue;
    if (mate.age + e.age > 300) continue;
    if (e.hou <= e.child.length) continue;
    out.push(e);
  }
  return out;
}

/**
 * 存活夫妇数（原作 inoculationMan 的 x）：遍历 femaleRole，女方存活且配偶行存活即 +1。
 * 与候选排除链无关——被 child>=3 / 末胎胚胎 / 下代满员 / 年龄和 / hou 等条件排除的夫妇仍然计数。
 */
export function fertilityCoupleCount(data: SaveData): number {
  let count = 0;
  for (const id of Object.keys(data.femaleRole.objs)) {
    const e = getRole1(data, id);
    if (!e || e.death) continue;
    const mate = e.peiou ? getRole1(data, e.peiou) : undefined;
    if (!mate || mate.death) continue;
    count += 1;
  }
  return count;
}

/**
 * 生育概率（原作 inoculationMan）：
 * `1==x && f.length>0 && 0==f[0].child.length && (h*=10)`，其中 x 是**存活夫妇总数**、f 是候选列表。
 * 即「全族只有一对存活夫妇、且这一对还没有孩子」才进入唯一首胎十倍窗；
 * 若有第二对存活夫妇（哪怕该对被排除在候选之外），原作不放大。
 * 旧实现用「排除后的候选数 ===1」判定，2 对存活、1 对被排除时会错误放大（222→2220）。
 */
export function fertilityRate(data: SaveData, deps: SettlementDeps): number {
  const row = deps.config.row("lz_event_rate", 509);
  let rate = row ? num(row.rate) : 0;
  const cands = fertilityCandidates(data);
  if (fertilityCoupleCount(data) === 1 && cands.length > 0 && num(cands[0].child.length) === 0) rate *= 10;
  return rate;
}

/** 孕育刷新前区间查表（WTufashijian6 show 面）：天资和查 type1、灵根等级和查 type2，返 [num1,num2]。 */
export function childInterval(deps: SettlementDeps, tianzSum: number, bodyLvSum: number): { tianz: [number, number]; body: [number, number] } {
  const t1 = deps.config.where<ConfigRow & { type: number; all1: number; all2: number; num1: number; num2: number }>("lz_child", (r) => r.type === 1 && r.all1 <= tianzSum && tianzSum <= r.all2);
  const t2 = deps.config.where<ConfigRow & { type: number; all1: number; all2: number; num1: number; num2: number }>("lz_child", (r) => r.type === 2 && r.all1 <= bodyLvSum && bodyLvSum <= r.all2);
  const a = t1[0];
  const b = t2[0];
  return { tianz: [a ? num(a.num1) : 0, a ? num(a.num2) : 0], body: [b ? num(b.num1) : 0, b ? num(b.num2) : 0] };
}

/** 孕育刷新（付神源 10 后）：天资区间两端 floor(*1.05) 钳 9999999、灵根区间两端 +2 钳 12（WTufashijian6 原文）。 */
export function childIntervalRefreshed(iv: { tianz: [number, number]; body: [number, number] }): { tianz: [number, number]; body: [number, number] } {
  const f = (v: number) => Math.min(Math.floor(v * 1.05), 9999999);
  const g = (v: number) => Math.min(v + 2, 12);
  return { tianz: [f(iv.tianz[0]), f(iv.tianz[1])], body: [g(iv.body[0]), g(iv.body[1])] };
}

/** 胚胎建行与命名（dealBaby 数值面）：名含字辈时 ming=zibei[tabId]+name3，否则 name1+name2 抽取面由调用方按表行传入。 */
export function embryonicName(zibei: readonly unknown[], tabId: number, nameRow: { name1?: string; name2?: string; name3?: string }): string {
  // 非字符串元素（旧档 number）视为缺字，与 roster.readZibei 的读兼容口径一致
  if (zibei.length > 0) return (typeof zibei[tabId] === "string" ? (zibei[tabId] as string) : "") + (nameRow.name3 ?? "");
  return (nameRow.name1 ?? "") + (nameRow.name2 ?? "");
}

/** 驻颜结算（WZuyan）：选是 zhuyan=1 且 stage 重算为 4（无费用）；选否仅出队不回队（队首 shift 语义）。 */
export function zhuyanChoose(data: SaveData, accept: boolean): { id?: number; zhuyan?: number; stage?: number } {
  const id = data.infoOt.zyArr.shift();
  if (id === undefined) return {};
  if (!accept) return { id };
  const r = getRole1(data, id);
  if (!r) return { id };
  r.zhuyan = 1;
  r.stage = xxGtStage(r.age, true);
  return { id, zhuyan: r.zhuyan, stage: r.stage };
}

/** 祖地候选与抽取（findSuitArr）：jinjie>=34 全收；超 30 随机抽 30 不重复；探针 t=2 首合格即停。 */
export function findSuitArr(data: SaveData, deps: SettlementDeps, t: number): number[] {
  const ids: number[] = [];
  for (const r of findFamilyNoBaby(data)) {
    if (r.jinjie >= 34) ids.push(r.id);
    if (t === 2 && ids.length > 0) break;
  }
  if (ids.length <= 30) return ids;
  const picks = randDistinct(deps.rng, 0, ids.length - 1, 30);
  return picks.map((ix) => ids[ix]);
}

/** 祖地产玉（WZudi2）：按人数 n 查 lz_smzd_award 行 [award1,award2]=[3n,5n]，掷区间整数增 num。 */
export function zudiAward(deps: SettlementDeps, n: number): { lo: number; hi: number } {
  const row = deps.config.row("lz_smzd_award", n) as { award1?: number; award2?: number } | undefined;
  if (row) return { lo: num(row.award1), hi: num(row.award2) };
  return { lo: 3 * n, hi: 5 * n };
}
export function zudiGain(data: SaveData, deps: SettlementDeps, n: number): number {
  const { lo, hi } = zudiAward(deps, n);
  const gain = randInt1(deps.rng, lo, hi);
  data.dazhenInfo.num = (data.dazhenInfo.num || 0) + gain;
  return gain;
}

/** 子线抽取面（checkRoleXian）：门槛与必得口径；均匀必得档返回全表 id 候选，概率档按 rate 区间命中。
 * 判定消耗顺序复刻原文：>=12 掷 50%（>=17 必得）→ rate 抽取；>=23 掷 50%（>=28 必得均匀）；>=34 同理；>=45 三子项必得均匀；>=56 同理。 */
export function pickFromRate(rng: RandomSource, rows: Array<{ id: number; rate1?: number; rate2?: number }>): number | undefined {
  const t = randInt1(rng, 1, 10000);
  const hit = rows.find((r) => num(r.rate1) <= t && t <= num(r.rate2));
  return hit?.id;
}
export function checkRoleXian(data: SaveData, deps: SettlementDeps, roleId: number): void {
  const r1 = getRole1(data, roleId);
  const r3 = getRole3(data, roleId);
  if (!r1 || !r3) return;
  const j = r1.jinjie;
  if (j >= 12) {
    let t = 100 * deps.rng.next() <= 50;
    if (j >= 17) t = true;
    if (t) {
      const rows = deps.config.rows("lz_gas") as Array<{ id: number; rate1?: number; rate2?: number }>;
      const id = pickFromRate(deps.rng, rows);
      if (id !== undefined) r3.gasId = id;
    }
  }
  if (j >= 23) {
    let t = 100 * deps.rng.next() <= 50;
    let certain = false;
    if (j >= 28) { t = true; certain = true; }
    if (t) {
      const rows = deps.config.rows("lz_gather") as Array<{ id: number; rate1?: number; rate2?: number }>;
      if (certain) {
        const ix = randInt(deps.rng, 0, rows.length - 1);
        if (rows[ix]) r3.gatherId = rows[ix].id;
      } else {
        const id = pickFromRate(deps.rng, rows);
        if (id !== undefined) r3.gatherId = id;
      }
    }
  }
  if (j >= 34) {
    let t = 100 * deps.rng.next() <= 50;
    if (j >= 39) t = true;
    if (t) {
      const rows = deps.config.rows("lz_dougie") as Array<{ id: number; rate1?: number; rate2?: number }>;
      const id = pickFromRate(deps.rng, rows);
      if (id !== undefined) r3.dougieId = id;
    }
  }
  if (j >= 45) {
    let t = 100 * deps.rng.next() <= 50;
    let certain = false;
    if (j >= 50) { t = true; certain = true; }
    if (t) {
      const keys: Array<keyof RoleInfo3Row> = ["danX", "danW", "danG"];
      for (let o = 1; o <= 3; o++) {
        const rows = deps.config.group("lz_jiedan", o, "type") as Array<{ id: number; rate1?: number; rate2?: number }>;
        if (certain) {
          const ix = randInt(deps.rng, 0, rows.length - 1);
          if (rows[ix]) (r3 as unknown as Record<string, unknown>)[keys[o - 1]] = rows[ix].id;
        } else {
          const id = pickFromRate(deps.rng, rows);
          if (id !== undefined) (r3 as unknown as Record<string, unknown>)[keys[o - 1]] = id;
        }
      }
    }
  }
  if (j >= 56) {
    let t = 100 * deps.rng.next() <= 50;
    let certain = false;
    if (j >= 61) { t = true; certain = true; }
    if (t) {
      const rows = deps.config.rows("lz_dongtian") as Array<{ id: number; rate1?: number; rate2?: number }>;
      if (certain) {
        const ix = randInt(deps.rng, 0, rows.length - 1);
        if (rows[ix]) r3.dongtianId = rows[ix].id;
      } else {
        const id = pickFromRate(deps.rng, rows);
        if (id !== undefined) r3.dongtianId = id;
      }
    }
  }
}

/** 突发链纯判定（timeCount 内 day%10==1）：1月1日先 dealTufa6（已解锁100012 清天降三聚合），成功返回 false 短路；
 * dealTufa6 返回 true（非1月1日或未解锁）才续 dealTufa1。返回动作序供上层执行窗面。 */
export function tufaChainDay(date: GameDate, openIcon: number[]): { tryChain: boolean; dealTufa6First: boolean; dealTufa1: boolean } {
  if (date.day % 10 !== 1) return { tryChain: false, dealTufa6First: false, dealTufa1: false };
  const isJan1 = date.month === 1 && date.day === 1;
  const unlocked = openIcon.includes(100012);
  if (isJan1 && unlocked) return { tryChain: true, dealTufa6First: true, dealTufa1: false };
  return { tryChain: true, dealTufa6First: isJan1, dealTufa1: true };
}

/** 天降三聚合领取（lz_shenwu 数值面）：type1:number→[1]倍率累加；type2:number→[2]定额累加；type3:随机3-5人 tianz+1 且 [3]累加。 */
export function tianjiangReceive(data: SaveData, deps: SettlementDeps, shenwuRow: { type?: number; number?: number }, rng: RandomSource): { tianzIds: number[] } {
  const type = num(shenwuRow.type);
  const n = num(shenwuRow.number);
  const bag = data.tjshenwuInfo as unknown as Record<string, number>;
  if (type === 1) {
    bag[1] = (bag[1] || 0) + n;
    return { tianzIds: [] };
  }
  if (type === 2) {
    bag[2] = (bag[2] || 0) + n;
    return { tianzIds: [] };
  }
  if (type === 3) {
    bag[3] = (bag[3] || 0) + n;
    const pool = findFamilyNoBaby(data).filter((r) => !!r.stamp).map((r) => r.id);
    const k = Math.max(0, Math.min(randInt1(rng, 3, 5), pool.length));
    const picks = randDistinct(rng, 0, Math.max(0, pool.length - 1), k).map((ix) => pool[ix]).filter((v): v is number => v !== undefined);
    for (const id of picks) addRoleInfoOne(data, deps, { tianz: 1 }, id);
    return { tianzIds: picks };
  }
  return { tianzIds: [] };
}

/** 离线结算（WLixian 数值面，单机普通 1x）：分钟封顶 60 神源/120 仙晶，下限各 1。 */
export function offlineAward(elapsedMinutes: number): { shenyuan: number; diamond: number } {
  let s = Math.floor((elapsedMinutes / 60) * 15);
  if (s > 60) s = 60;
  if (s === 0) s = 1;
  let g = Math.floor((elapsedMinutes / 60) * 30);
  if (g > 120) g = 120;
  if (g === 0) g = 1;
  return { shenyuan: s, diamond: g };
}
