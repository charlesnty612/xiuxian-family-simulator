/**
 * 功法核心（对应原作 WGongfa 数值面）：图腾限定功法池、五类六槽装配/撤装、按表升级、一键分配/取消。
 * 查表一律走 configRuntime；装卸数值复用 settlement.setGongfaStap（gongfaAdd 恒为已装功法行之和）；
 * 本模块只负责图腾门槛判定、槽位/成员互绑、升级扣费与一键分配的排序与填槽，不复制 settlement 的公式。
 */
import type { GameConfig, ConfigRow } from "./configRuntime.js";
import type { SaveData, RoleInfo1Row } from "./types.js";
import type { RandomSource } from "./random.js";
import {
  GONGFA_PAGE_KEYS,
  changeRoleExpGet,
  checkConst,
  findFamilyNoBaby,
  getRole1,
  getRole3,
  setGongfaStap,
  useConst,
} from "./settlement.js";

export interface GongfaDeps { config: GameConfig; rng: RandomSource }

export type GongfaKind = 1 | 2 | 3 | 4 | 5;
export const GONGFA_KINDS: GongfaKind[] = [1, 2, 3, 4, 5];

export function num(v: unknown): number { return typeof v === "number" && Number.isFinite(v) ? v : 0; }

export function gongfaRowFor(config: GameConfig, gongId: number): ConfigRow | undefined {
  return config.row("lz_gong", gongId);
}
export function gongfaUpRowFor(config: GameConfig, gongId: number, lv: number): ConfigRow | undefined {
  return config.groupRow("lz_gong_up", gongId, "gong_id", lv - 1);
}
export function gongfaUpRows(config: GameConfig, gongId: number): readonly ConfigRow[] {
  return config.group("lz_gong_up", gongId, "gong_id");
}

/**
 * 图腾等级对某功法的锁定判定（原作 WGongfa.bindTips / gongfafenpei）：
 * 锁图标与可点性取 `o = i.lv > jzttInfo.lv && 1 == i.kind`——**只有 kind==1（图腾专属池）**按图腾等级锁；
 * kind==2（lz_gong_buy 的 50 部通用池）不受图腾等级限制，换到低等级图腾后已购的通用功法仍可用。
 * 图腾未选（id=0）时 kind==1 一律锁定（原文此时 lv=0，绝大多数专属功法 lv>0 本就锁）。
 * 原实现不区分 kind，导致通用功法在低等级图腾下被误锁（购买后装不上、升级被拒）。
 */
export function isGongfaLocked(data: SaveData, deps: GongfaDeps, gongId: number): boolean {
  const g = gongfaRowFor(deps.config, gongId);
  if (!g) return true;
  if (num(g.kind) !== 1) return false;
  if (!data.jzttInfo.id) return true;
  return num(g.lv) > num(data.jzttInfo.lv);
}

/**
 * 功法归属图腾判定：guard_id=0 为通用功法池（购买功法事件的 50 部，kind=2，见 lz_gong_buy），
 * 任何图腾都可用；其余为图腾专属池，须与当前 jzttInfo.id 一致。
 * 原作 WGongfa 直接遍历 gfInfo 不筛图腾（池的限定体现在开局按图腾预建 gfInfo 行 + lv 门槛），
 * 此处把该语义显式化：通用池放行，专属池按图腾筛，lv 门槛仍由 isGongfaLocked 判定。
 */
export function isGongfaUsableForTotem(data: SaveData, deps: GongfaDeps, gongId: number): boolean {
  const g = gongfaRowFor(deps.config, gongId);
  if (!g) return false;
  const guard = num(g.guard_id);
  if (guard === 0) return true;
  return guard === num(data.jzttInfo.id);
}

/** 功法池：已建行（gfInfo）∩（图腾专属池 == 当前图腾，或通用池 guard_id=0）；未选图腾时仅通用池可见。 */
export function gongfaPool(data: SaveData, deps: GongfaDeps, type?: number): Array<{ id: number; lv: number; kind: number; gongType: number; locked: boolean; reqLv: number }> {
  const out: Array<{ id: number; lv: number; kind: number; gongType: number; locked: boolean; reqLv: number }> = [];
  for (const gf of Object.values(data.gfInfo.objs)) {
    const g = gongfaRowFor(deps.config, gf.id);
    if (!g || !isGongfaUsableForTotem(data, deps, gf.id)) continue;
    if (type !== undefined && num(g.type) !== type) continue;
    out.push({ id: gf.id, lv: gf.lv, kind: num(g.kind), gongType: num(g.type), locked: isGongfaLocked(data, deps, gf.id), reqLv: num(g.lv) });
  }
  return out;
}

/**
 * 原作 createNewObj2("gfInfo", id) 的幂等补建：行已存在不覆盖（返回 false），否则按默认模板建 {id, lv:1, num:[]}（返回 true）。
 * 由购买功法事件（type 29）调用，购买成功后功法即进入 gongfaPool / 一键分配候选。
 */
export function ensureGongfaOwned(data: SaveData, gongId: number): boolean {
  if (!gongId) return false;
  if (data.gfInfo.objs[String(gongId)]) return false;
  data.gfInfo.objs[String(gongId)] = { id: gongId, lv: 1, num: [] };
  return true;
}

/** 该功法是否已在功法池（gfInfo 有行）。 */
export function isGongfaOwned(data: SaveData, gongId: number): boolean {
  return !!data.gfInfo.objs[String(gongId)];
}

export function gongfaCapacity(config: GameConfig, gongId: number, lv: number): number {
  const row = gongfaUpRowFor(config, gongId, lv);
  return row ? num(row.num) : 0;
}

/** 功法主增量：exp→att→hp→def→speed 首非落零值（原作 fill 口径）。 */
export function gongfaMainDelta(row: ConfigRow | undefined): number {
  if (!row) return 0;
  for (const k of GONGFA_PAGE_KEYS) {
    const v = num(row[k]);
    if (v !== 0) return v;
  }
  return 0;
}

function ensureGongfaPos(r1: RoleInfo1Row): number[] {
  if (!Array.isArray(r1.gongfaPos) || r1.gongfaPos.length < 6) {
    const cur = Array.isArray(r1.gongfaPos) ? r1.gongfaPos : [];
    r1.gongfaPos = [...cur, ...Array(6 - cur.length).fill(-1)];
  }
  return r1.gongfaPos;
}

export function gongfaOccupants(data: SaveData, gongId: number): number[] {
  const gf = data.gfInfo.objs[String(gongId)];
  return gf ? (gf.num ?? []).filter((v) => !!v) : [];
}

export type EquipGongfaResult = "ok" | "locked" | "no-gongfa" | "no-role" | "bad-slot" | "full" | "occupied";

function detachFromGongfa(data: SaveData, deps: GongfaDeps, gongId: number, roleId: number): void {
  const gf = data.gfInfo.objs[String(gongId)];
  const r1 = getRole1(data, roleId);
  const r3 = getRole3(data, roleId);
  if (!r1 || !r3) return;
  if (!gf) {
    const g0 = gongfaRowFor(deps.config, gongId);
    if (g0) { const p0 = ensureGongfaPos(r1); const t0 = num(g0.type); if (p0[t0] === gongId) p0[t0] = -1; }
    const gi0 = r3.gongfa.indexOf(gongId); if (gi0 >= 0) r3.gongfa.splice(gi0, 1);
    return;
  }
  const row = gongfaUpRowFor(deps.config, gongId, gf.lv);
  if (row) setGongfaStap(data, deps, row as unknown as Record<string, unknown>, roleId, false);
  const ix = gf.num.indexOf(roleId);
  if (ix >= 0) gf.num[ix] = 0;
  const g = gongfaRowFor(deps.config, gongId);
  if (g) {
    const pos = ensureGongfaPos(r1);
    const t = num(g.type);
    if (pos[t] === gongId) pos[t] = -1;
  }
  const gi = r3.gongfa.indexOf(gongId);
  if (gi >= 0) r3.gongfa.splice(gi, 1);
}

/**
 * 装配：目标槽已有他人则等价换位（先卸旧人再装新人，gongfaAdd 对称）；满槽且目标成员在别槽已装同一功法时幂等返回 ok。
 * 图腾等级不足则锁定拒绝，不改任何状态。装备不设人数上限，容量只受当前功法行 num 约束。
 */
export function equipGongfa(data: SaveData, deps: GongfaDeps, gongId: number, roleId: number, slot: number): EquipGongfaResult {
  const gf = data.gfInfo.objs[String(gongId)];
  if (!gf) return "no-gongfa";
  const r1 = getRole1(data, roleId);
  const r3 = getRole3(data, roleId);
  if (!r1 || !r3) return "no-role";
  if (!Number.isInteger(slot) || slot < 0) return "bad-slot";
  if (isGongfaLocked(data, deps, gongId)) return "locked";
  const cap = gongfaCapacity(deps.config, gongId, gf.lv);
  if (slot >= cap) return "full";
  if (!Array.isArray(gf.num)) gf.num = [];
  while (gf.num.length < cap) gf.num.push(0);
  const pos = ensureGongfaPos(r1);
  const g = gongfaRowFor(deps.config, gongId);
  if (!g) return "no-gongfa";
  const type = num(g.type);
  if (pos[type] === gongId) {
    const cur = gf.num.indexOf(roleId);
    return cur === slot ? "ok" : "occupied";
  }
  const occupant = gf.num[slot];
  if (occupant && occupant !== roleId) detachFromGongfa(data, deps, gongId, occupant);
  if (pos[type] > 0 && pos[type] !== gongId) detachFromGongfa(data, deps, pos[type], roleId);
  const row = gongfaUpRowFor(deps.config, gongId, gf.lv);
  pos[type] = gongId;
  gf.num[slot] = roleId;
  if (row) setGongfaStap(data, deps, row as unknown as Record<string, unknown>, roleId, true);
  if (!r3.gongfa.includes(gongId)) r3.gongfa.push(gongId);
  return "ok";
}

/** 撤装：对称扣减并钳 0（复用 setGongfaStap 撤装口径），槽位/pos/已装列表同步清理。未装则幂等。 */
export function unequipGongfa(data: SaveData, deps: GongfaDeps, gongId: number, roleId: number): boolean {
  const r1 = getRole1(data, roleId);
  const r3 = getRole3(data, roleId);
  if (!r1 || !r3) return false;
  ensureGongfaPos(r1);
  if (!r3.gongfa.includes(gongId) && !data.gfInfo.objs[String(gongId)]?.num?.includes(roleId)) return false;
  detachFromGongfa(data, deps, gongId, roleId);
  return true;
}

/** 一键取消：全员卸功法、gongfaPos 复位、gongfaAdd 逐项钳 0、已装列表清空；已锁定行同样清干净。 */
export function onekeyCancelGongfa(data: SaveData, deps: GongfaDeps): void {
  for (const gf of Object.values(data.gfInfo.objs)) {
    if (!Array.isArray(gf.num)) gf.num = [];
    for (let t = 0; t < gf.num.length; t++) {
      const rid = gf.num[t];
      if (!rid) continue;
      const r1 = getRole1(data, rid);
      if (r1) ensureGongfaPos(r1).fill(-1);
      gf.num[t] = 0;
      const row = gongfaUpRowFor(deps.config, gf.id, gf.lv);
      if (row) setGongfaStap(data, deps, row as unknown as Record<string, unknown>, rid, false);
      const r3 = getRole3(data, rid);
      if (r3) r3.gongfa = [];
    }
  }
  for (const r1 of Object.values(data.roleInfo1.objs)) ensureGongfaPos(r1).fill(-1);
  for (const r3 of Object.values(data.roleInfo3.objs)) {
    const bag = r3.gongfaAdd as Record<string, number>;
    for (const k of GONGFA_PAGE_KEYS) bag[k] = 0;
    r3.gongfa = [];
  }
}

export type GongfaSortDim = 1 | 2 | 3 | 4;

/** gongfa_Sort 维度比较器（原作 gongfafenpei_g 口径）：1 天资降/2 境界降/3 年岁轻/4 四维和降（roleInfo2），
 *  并列时 id 升序确定化（原作无并列键，单机要求结果确定）。未知维度回退天资口径。任一侧缺 roleInfo2 时四维按 0。 */
export function gongfaSortComparator(data: SaveData, dim: number): (a: RoleInfo1Row, b: RoleInfo1Row) => number {
  const tie = (a: RoleInfo1Row, b: RoleInfo1Row) => a.id - b.id;
  if (dim === 2) return (a, b) => (b.jinjie - a.jinjie) || tie(a, b);
  if (dim === 3) return (a, b) => (a.age - b.age) || tie(a, b);
  if (dim === 4) {
    const sum = (r: RoleInfo1Row) => {
      const n = data.roleInfo2.objs[String(r.id)] as unknown as Record<string, number> | undefined;
      return n ? num(n.att) + num(n.hp) + num(n.def) + num(n.speed) : 0;
    };
    return (a, b) => (sum(b) - sum(a)) || tie(a, b);
  }
  return (a, b) => (b.tianz - a.tianz) || tie(a, b);
}

export function gongfaCandidates(data: SaveData): RoleInfo1Row[] {
  return findFamilyNoBaby(data).filter((r) => !!r.stamp);
}

export type UpgradeGongfaResult = "ok" | "locked" | "maxed" | "no-gongfa" | "no-next" | "cannot-afford";

/**
 * 按 lz_gong_up 下一行 need 对表扣费并推进 lv（clamp 至该功法行数）；
 * 升级后对槽内成员按新旧行差量即时调整 gongfaAdd 并重算 expDay（原作 afterLvUp 口径）。
 * 图腾等级不足时锁定拒绝升级。
 */
export function upgradeGongfa(data: SaveData, deps: GongfaDeps, gongId: number): UpgradeGongfaResult {
  const gf = data.gfInfo.objs[String(gongId)];
  if (!gf) return "no-gongfa";
  if (isGongfaLocked(data, deps, gongId)) return "locked";
  const rows = gongfaUpRows(deps.config, gongId);
  if (rows.length === 0) return "no-next";
  const nextLv = gf.lv + 1;
  if (nextLv > rows.length) return "maxed";
  const next = rows[nextLv - 1];
  if (!next) return "no-next";
  const needRaw = next.need;
  let need: [number, number] | null = null;
  if (typeof needRaw === "string" && needRaw.includes("|")) {
    const p = needRaw.split("|").map((s) => parseInt(s, 10));
    if (p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) need = [p[0], p[1]];
  } else if (typeof needRaw === "number" && needRaw > 0) {
    need = null;
  }
  if (need) {
    if (!checkConst(data, need)) return "cannot-afford";
    if (!useConst(data, need)) return "cannot-afford";
  }
  const oldRow = gongfaUpRowFor(deps.config, gongId, gf.lv);
  const occupants = (gf.num ?? []).filter((v) => !!v);
  gf.lv = nextLv;
  for (const rid of occupants) {
    if (oldRow) setGongfaStap(data, deps, oldRow as unknown as Record<string, unknown>, rid, false);
    setGongfaStap(data, deps, next as unknown as Record<string, unknown>, rid, true);
    changeRoleExpGet(data, deps, rid);
  }
  return "ok";
}

/**
 * 一键分配：先全清；候选＝存活、非胚胎、已觉醒印记者（findFamilyNoBaby∩stamp）；
 * 按 sortType.gongfa_Sort 维度排序；每类功法按主增量 exp→att→hp→def→speed 首非零降序（并列 id 升序），依次填进容量槽 num（当前行容量，游标跨行续进）。
 * 图腾等级不足的功法不参与填充：与原文 WGongfa.gongfafenpei 的
 * `if(n.lv>l.jzttInfo.lv&&1==n.kind)continue;` 同口径（已核原文，不是本地取舍），此处以任务锁定约束为准并在回传披露。
 */
export interface GongfaFenpeiResult {
  /** 实际分配到功法的人数。 */
  assigned: number;
  /** 实际被分配出去的功法部数。 */
  gongfaCount: number;
}

export function gongfaFenpei(data: SaveData, deps: GongfaDeps, sortDim?: number): GongfaFenpeiResult {
  onekeyCancelGongfa(data, deps);
  const dim = sortDim ?? (num(data.sortType.gongfa_Sort) || 1);
  const candidates = [...gongfaCandidates(data)].sort(gongfaSortComparator(data, dim));
  let assigned = 0;
  const usedGongfa = new Set<number>();
  for (const kind of GONGFA_KINDS) {
    // 每人每类功法可各装备一部（gongfaPos 按功法类型分槽）：候选取用游标按类别独立，
    // 不能跨类别共享——否则第一类把候选用完后，其余四类一部也分不出去。
    let cursor = 0;
    const entries: Array<{ gfId: number; jiacheng: number; cap: number; row: ConfigRow }> = [];
    for (const gf of Object.values(data.gfInfo.objs)) {
      const g = gongfaRowFor(deps.config, gf.id);
      if (!g || num(g.type) !== kind) continue;
      if (!isGongfaUsableForTotem(data, deps, gf.id)) continue;
      if (isGongfaLocked(data, deps, gf.id)) continue;
      const row = gongfaUpRowFor(deps.config, gf.id, gf.lv);
      if (!row) continue;
      entries.push({ gfId: gf.id, jiacheng: gongfaMainDelta(row), cap: num(row.num), row });
    }
    entries.sort((a, b) => (b.jiacheng - a.jiacheng) || (a.gfId - b.gfId));
    for (const e of entries) {
      if (!(e.cap > 0)) continue;
      const gf = data.gfInfo.objs[String(e.gfId)];
      if (!gf) continue;
      if (!Array.isArray(gf.num)) gf.num = [];
      let slot = 0;
      for (let i = cursor; i < candidates.length; i++) {
        const c = candidates[i];
        const pos = ensureGongfaPos(c);
        pos[kind] = e.gfId;
        gf.num[slot] = c.id;
        cursor += 1;
        slot += 1;
        assigned += 1;
        usedGongfa.add(e.gfId);
        setGongfaStap(data, deps, e.row as unknown as Record<string, unknown>, c.id, true);
        const r3 = getRole3(data, c.id);
        if (r3 && !r3.gongfa.includes(e.gfId)) r3.gongfa.push(e.gfId);
        if (slot >= e.cap) break;
      }
    }
  }
  return { assigned, gongfaCount: usedGongfa.size };
}

export { changeRoleExpGet };
