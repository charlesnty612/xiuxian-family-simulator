import type { GameConfig } from "../../core/configRuntime.js";
import type { RandomSource } from "../../core/random.js";
import type { RoleInfo1Row, SaveData } from "../../core/types.js";
import { chengjiuGroups } from "../../core/chengjiu.js";
import { LIFE_RECORD_KINDS, formatLifeRecordCells, parseLifeRecords } from "../../core/roster.js";
import { getRole1 } from "../../core/settlement.js";
import { getTotemView } from "./resources.js";

/**
 * 家族编年史（族史碑，V2.1 §4）：**只读**，不新增任何存档字段。
 *
 * 数据来源全部是「已有的东西」：
 * - 建族与规模：存档成员行（老祖、世代、在世/已故）；
 * - 节点：各成员的生平记录 `roleInfo4.roleSp`（`parseLifeRecords`）——
 *   sp1 境界突破、sp7 收服战、sp8 剿灭战；这些记录 core 本来就在写；
 * - 现状：图腾 / 家族评价 / 成就进度（只读视图）。
 *
 * 口径说明：生平记录只带「年龄」不带家族纪年，所以这里不编造「某年某月」的时间轴，
 * 只按「历代达到过哪些境界、谁达成的」如实列出；本次会话的动态另有主屏动态流。
 */

export interface ChronicleDeps {
  config: GameConfig;
  rng: RandomSource;
}

export interface ChronicleMilestone {
  key: string;
  label: string;
  value: string;
}

export interface ChronicleRealm {
  realmId: number;
  name: string;
  /** 记录中达成过该境界的族人（按建档序，最多留 3 个名字）。 */
  by: string[];
}

export interface ChronicleConquest {
  kind: "收服" | "剿灭";
  clan: string;
  by: string;
}

/** 族人名录的一行：只读展示用的已出生成员快照。 */
export interface ChroniclePerson {
  id: number;
  name: string;
  generation: number;
  realm: string;
  jinjie: number;
  alive: boolean;
  age: number;
}

export interface ChronicleView {
  founderName: string;
  year: number;
  generations: number;
  alive: number;
  dead: number;
  milestones: ChronicleMilestone[];
  realms: ChronicleRealm[];
  conquests: ChronicleConquest[];
  people: ChroniclePerson[];
  deeds: ChronicleDeedView;
  firsts: ChronicleFirst[];
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function nameOf(data: SaveData, id: number): string {
  const row = getRole1(data, id);
  return row ? (str(row.xing) + str(row.ming)) || "#" + id : "#" + id;
}

function rowName(config: GameConfig, table: string, id: unknown): string {
  const key = Number(id);
  if (!Number.isFinite(key) || key <= 0) return "";
  try {
    const row = config.row(table, key) as Record<string, unknown> | undefined;
    return row ? str(row.name) : "";
  } catch {
    return "";
  }
}

/** 成员 id 升序（稳定序，保证同一存档每次渲染结果一致）。 */
function memberIds(data: SaveData): number[] {
  return Object.keys(data.roleInfo1.objs)
    .map((k) => Number(k))
    .filter((id) => Number.isFinite(id) && id > 0)
    .sort((a, b) => a - b);
}

/** 历代达到过的境界（按境界 id 升序）与达成者。 */
export function chronicleRealms(data: SaveData, config: GameConfig): ChronicleRealm[] {
  const byRealm = new Map<number, string[]>();
  const add = (realmId: number, who: string): void => {
    if (!Number.isFinite(realmId) || realmId <= 0 || who === "") return;
    const list = byRealm.get(realmId) ?? [];
    if (!list.includes(who) && list.length < 3) list.push(who);
    byRealm.set(realmId, list);
  };
  const ids = memberIds(data);
  // 第一遍：生平里的突破记录（sp1：sp1-年龄-原境界-新境界）。
  for (const id of ids) {
    const who = nameOf(data, id);
    for (const cells of parseLifeRecords(data, id)) {
      const kind = Number(String(cells[0] ?? "").replace(/^sp/, ""));
      if (kind !== 1) continue;
      add(Number(cells[3]), who);
    }
  }
  // 第二遍：当前境界兜底（没有突破记录但确实在该境界的族人，如开局老祖）。
  for (const id of ids) {
    const row = getRole1(data, id);
    if (!row) continue;
    add(num(row.jinjie), nameOf(data, id));
  }
  return [...byRealm.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([realmId, by]) => ({
      realmId,
      name: rowName(config, "lz_realm", realmId) || "境界#" + realmId,
      by,
    }));
}

/** 收服 / 剿灭对手家族的节点（sp7 / sp8）。 */
export function chronicleConquests(data: SaveData, config: GameConfig): ChronicleConquest[] {
  const out: ChronicleConquest[] = [];
  for (const id of memberIds(data)) {
    const who = nameOf(data, id);
    for (const cells of parseLifeRecords(data, id)) {
      const kind = Number(String(cells[0] ?? "").replace(/^sp/, ""));
      if (kind !== 7 && kind !== 8) continue;
      const clan = rowName(config, "lz_enmity_clan", cells[2]) || "对手家族";
      out.push({ kind: kind === 7 ? "收服" : "剿灭", clan, by: who });
    }
  }
  return out;
}

function realmNameOf(config: GameConfig, realmId: number): string {
  try {
    const row = config.row("lz_realm", realmId) as Record<string, unknown> | undefined;
    const name = row ? str(row.name) : "";
    return name || "境界#" + realmId;
  } catch {
    return "境界#" + realmId;
  }
}

/** 族人名录：已出生成员（在世 + 已故，排除胚胎行），按世代升序、同辈 id 升序。 */
export function chroniclePeople(data: SaveData, config: GameConfig): ChroniclePerson[] {
  const out: ChroniclePerson[] = [];
  for (const [key, row] of Object.entries(data.roleInfo1.objs)) {
    if (!row || Number(row.embryonic) >= 1) continue;
    const rawId = row.id as unknown;
    const idFromRow = rawId === undefined || rawId === null || rawId === "" ? NaN : Number(rawId);
    const idFromKey = Number(key);
    const id = Number.isFinite(idFromRow) && idFromRow > 0 ? idFromRow : Number.isFinite(idFromKey) ? idFromKey : 0;
    const generation = Number.isFinite(Number(row.tabId)) ? Number(row.tabId) : 0;
    const jinjie = Number.isFinite(Number(row.jinjie)) ? Number(row.jinjie) : 0;
    const age = Number.isFinite(Number(row.age)) ? Number(row.age) : 0;
    out.push({
      id,
      name: (str(row.xing) + str(row.ming)) || "#" + id,
      generation,
      realm: realmNameOf(config, jinjie),
      jinjie,
      alive: !Number(row.death),
      age,
    });
  }
  return out.sort((a, b) => a.generation - b.generation || a.id - b.id);
}

// ===================== 家族纪事与人物之最（只读派生） =====================

export const CHRONICLE_DEED_LIMIT = 24;

export type ChronicleDeedCategory = "bond" | "dao" | "fortune";

export const CHRONICLE_DEED_CATEGORIES: ReadonlyArray<{ id: ChronicleDeedCategory; label: string }> = [
  { id: "bond", label: "姻缘传承" },
  { id: "dao", label: "道途精进" },
  { id: "fortune", label: "奇遇基业" },
];

/** 生平类别 → 纪事分区；sp1 已在「历代达到过的境界」，sp7/sp8 已在「对外征伐」。 */
const DEED_CATEGORY_OF: Record<number, ChronicleDeedCategory> = {
  9: "bond", 10: "bond",
  3: "dao", 6: "dao", 11: "dao", 12: "dao", 13: "dao", 14: "dao", 15: "dao", 17: "dao",
  2: "fortune", 4: "fortune", 5: "fortune", 16: "fortune", 18: "fortune", 19: "fortune", 20: "fortune", 21: "fortune",
};

function deedCategoryLabel(cat: ChronicleDeedCategory): string {
  return CHRONICLE_DEED_CATEGORIES.find((c) => c.id === cat)?.label ?? cat;
}

export interface ChronicleDeed {
  key: string;
  memberId: number;
  name: string;
  generation: number;
  alive: boolean;
  /** 生平记录里的年龄（非家族纪年）。 */
  age: number;
  kind: number;
  label: string;
  category: ChronicleDeedCategory;
  categoryLabel: string;
  /** 与 formatLifeRecords 同口径的完整句子（不含姓名）。 */
  text: string;
}

export interface ChronicleDeedsOptions {
  limit?: number;
  category?: ChronicleDeedCategory | "all";
}

export interface ChronicleDeedView {
  items: ChronicleDeed[];
  /** 当前筛选下的去重纪事总数（截断前）。 */
  total: number;
  limit: number;
  category: ChronicleDeedCategory | "all";
  /** 各分区在全部纪事中的条数（不受筛选影响）。 */
  counts: Record<ChronicleDeedCategory, number>;
}

export type ChronicleFirstKey =
  | "firstJiedan"
  | "firstStamp"
  | "highestRealm"
  | "mostChildren"
  | "firstConquer"
  | "firstDestroy"
  | "longestLife";

export interface ChronicleFirst {
  key: ChronicleFirstKey;
  label: string;
  memberId: number;
  name: string;
  alive: boolean;
  detail: string;
}

interface ChronicleMember {
  id: number;
  name: string;
  generation: number;
  alive: boolean;
  row: RoleInfo1Row;
}

/** 纪事/人物之最共用的成员池：排除胚胎、保留已故，按世代升序、同辈 id 升序。 */
function deedMembers(data: SaveData): ChronicleMember[] {
  const out: ChronicleMember[] = [];
  const objs = data.roleInfo1?.objs ?? {};
  for (const [key, row] of Object.entries(objs)) {
    if (!row || Number(row.embryonic) >= 1) continue;
    const rawId = row.id as unknown;
    const idFromRow = rawId === undefined || rawId === null || rawId === "" ? NaN : Number(rawId);
    const idFromKey = Number(key);
    const id = Number.isFinite(idFromRow) && idFromRow > 0 ? idFromRow : Number.isFinite(idFromKey) && idFromKey > 0 ? idFromKey : 0;
    if (id <= 0) continue;
    const generation = Number.isFinite(Number(row.tabId)) ? Number(row.tabId) : 0;
    out.push({
      id,
      name: (str(row.xing) + str(row.ming)) || "#" + id,
      generation,
      alive: !row.death,
      row,
    });
  }
  return out.sort((a, b) => a.generation - b.generation || a.id - b.id);
}

function eventAgeOf(cells: string[]): number | null {
  if (cells[1] === undefined || cells[1] === "") return null;
  const n = Number(cells[1]);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * 家族纪事：从每位非胚胎族人（含已故）的 roleSp 派生带名字的大事记。
 * - 复用 parseLifeRecords / formatLifeRecordCells，文案与族人详情生平逐字一致；
 * - 同一族人同一类生平只留最早一条（防药浴/得宝重复刷屏）；
 * - 顺序：世代升序 → 族人 id 升序 → 生平记录顺序；可按分区筛选并截断前 limit 条；
 * - 纯只读，不写回 roleSp，不依赖随机源。
 */
export function chronicleDeeds(data: SaveData, config: GameConfig, opts: ChronicleDeedsOptions = {}): ChronicleDeedView {
  const rawLimit = opts.limit;
  const limit = typeof rawLimit === "number" && Number.isFinite(rawLimit) && rawLimit >= 0 ? Math.floor(rawLimit) : CHRONICLE_DEED_LIMIT;
  const category = opts.category ?? "all";
  const all: ChronicleDeed[] = [];
  const counts: Record<ChronicleDeedCategory, number> = { bond: 0, dao: 0, fortune: 0 };
  for (const member of deedMembers(data)) {
    const records = parseLifeRecords(data, member.id);
    const seenKinds = new Set<number>();
    for (let i = 0; i < records.length; i++) {
      const cells = records[i] ?? [];
      const kind = Number(String(cells[0] ?? "").replace(/^sp/, ""));
      if (!Number.isFinite(kind) || kind <= 0) continue;
      const cat = DEED_CATEGORY_OF[kind];
      if (!cat) continue;
      if (seenKinds.has(kind)) continue;
      const age = eventAgeOf(cells);
      if (age === null) continue;
      const text = formatLifeRecordCells(data, config, member.id, cells);
      if (!text) continue;
      seenKinds.add(kind);
      counts[cat] += 1;
      all.push({
        key: member.id + "-" + kind + "-" + i,
        memberId: member.id,
        name: member.name,
        generation: member.generation,
        alive: member.alive,
        age,
        kind,
        label: LIFE_RECORD_KINDS[kind] ?? "纪事",
        category: cat,
        categoryLabel: deedCategoryLabel(cat),
        text,
      });
    }
  }
  const filtered = category === "all" ? all : all.filter((d) => d.category === category);
  return { items: filtered.slice(0, limit), total: filtered.length, limit, category, counts };
}

/**
 * 人物之最：从生平与现有角色字段派生的家族名人堂（纯只读）。
 * 「首位/首功」按世代升序、族人 id 升序、同人生平顺序取第一条记录（生平只有年龄没有家族纪年，
 * 不编造年份）；并列时按同一顺序取先者；无数据的条目直接省略。
 */
export function chronicleFirsts(data: SaveData, config: GameConfig): ChronicleFirst[] {
  const members = deedMembers(data);
  const out: ChronicleFirst[] = [];
  const recordsOf = new Map<number, string[][]>();
  for (const m of members) recordsOf.set(m.id, parseLifeRecords(data, m.id));

  const firstRecordOf = (kind: number): { member: ChronicleMember; cells: string[] } | undefined => {
    for (const member of members) {
      for (const cells of recordsOf.get(member.id) ?? []) {
        const k = Number(String(cells[0] ?? "").replace(/^sp/, ""));
        if (k === kind) return { member, cells };
      }
    }
    return undefined;
  };

  const firstJiedan = firstRecordOf(17);
  if (firstJiedan) {
    const age = eventAgeOf(firstJiedan.cells);
    out.push({
      key: "firstJiedan",
      label: "首位结丹",
      memberId: firstJiedan.member.id,
      name: firstJiedan.member.name,
      alive: firstJiedan.member.alive,
      detail: age !== null ? age + " 岁结丹" : "结丹功成",
    });
  }

  const firstStamp = firstRecordOf(11);
  if (firstStamp) {
    const age = eventAgeOf(firstStamp.cells);
    const stampName = rowName(config, "lz_stamp", firstStamp.cells[2]) || "印记#" + str(firstStamp.cells[2] || "?");
    out.push({
      key: "firstStamp",
      label: "首位觉醒印记",
      memberId: firstStamp.member.id,
      name: firstStamp.member.name,
      alive: firstStamp.member.alive,
      detail: (age !== null ? age + " 岁" : "") + "觉醒「" + stampName + "」",
    });
  }

  let highest: ChronicleMember | undefined;
  let highestJj = 0;
  for (const member of members) {
    const jj = Number(member.row.jinjie);
    if (!Number.isFinite(jj) || jj <= 0) continue;
    if (!highest || jj > highestJj) {
      highest = member;
      highestJj = jj;
    }
  }
  if (highest) {
    out.push({
      key: "highestRealm",
      label: "境界最高",
      memberId: highest.id,
      name: highest.name,
      alive: highest.alive,
      detail: realmNameOf(config, highestJj),
    });
  }

  let mostChildren: { member: ChronicleMember; count: number } | undefined;
  for (const member of members) {
    const raw = member.row.child;
    const childIds = Array.isArray(raw) ? raw : [];
    const seen = new Set<number>();
    let count = 0;
    for (const v of childIds) {
      const cid = Number(v);
      if (!Number.isFinite(cid) || cid <= 0 || seen.has(cid)) continue;
      const childRow = data.roleInfo1?.objs?.[String(cid)];
      if (!childRow || Number(childRow.embryonic) >= 1) continue;
      seen.add(cid);
      count += 1;
    }
    if (count <= 0) continue;
    if (!mostChildren || count > mostChildren.count) mostChildren = { member, count };
  }
  if (mostChildren) {
    out.push({
      key: "mostChildren",
      label: "子嗣最多",
      memberId: mostChildren.member.id,
      name: mostChildren.member.name,
      alive: mostChildren.member.alive,
      detail: mostChildren.count + " 名子女",
    });
  }

  const firstConquer = firstRecordOf(7);
  if (firstConquer) {
    const age = eventAgeOf(firstConquer.cells);
    const clan = rowName(config, "lz_enmity_clan", firstConquer.cells[2]) || "对手家族";
    out.push({
      key: "firstConquer",
      label: "收服首功",
      memberId: firstConquer.member.id,
      name: firstConquer.member.name,
      alive: firstConquer.member.alive,
      detail: (age !== null ? age + " 岁" : "") + "收服「" + clan + "」",
    });
  }

  const firstDestroy = firstRecordOf(8);
  if (firstDestroy) {
    const age = eventAgeOf(firstDestroy.cells);
    const clan = rowName(config, "lz_enmity_clan", firstDestroy.cells[2]) || "对手家族";
    out.push({
      key: "firstDestroy",
      label: "剿灭首功",
      memberId: firstDestroy.member.id,
      name: firstDestroy.member.name,
      alive: firstDestroy.member.alive,
      detail: (age !== null ? age + " 岁" : "") + "剿灭「" + clan + "」",
    });
  }

  let longest: { member: ChronicleMember; age: number } | undefined;
  for (const member of members) {
    if (member.alive) continue;
    const age = Number(member.row.age);
    if (!Number.isFinite(age) || age <= 0) continue;
    if (!longest || age > longest.age) longest = { member, age };
  }
  if (longest) {
    out.push({
      key: "longestLife",
      label: "最长寿",
      memberId: longest.member.id,
      name: longest.member.name,
      alive: false,
      detail: "享年 " + longest.age + " 岁",
    });
  }

  return out;
}

/** 汇总编年史视图（纯读）。 */
export function buildChronicle(data: SaveData, deps: ChronicleDeps): ChronicleView {
  const { config } = deps;
  const rows = Object.values(data.roleInfo1.objs);
  const alive = rows.filter((r) => !r.death && num(r.embryonic) !== 1).length;
  const dead = rows.filter((r) => !!r.death).length;
  const generations = rows.reduce((max, r) => Math.max(max, num(r.tabId)), 0);
  // 始祖取真实成员行：优先 shijiaInfo.jzId 指向的成员行；否则退回 id 最小的成员行。
  // 注意 firstId 是 lz_frist 模板行 id，不是成员 id，不能拿来查角色名。
  const jzId = num(data.shijiaInfo.jzId);
  const ids = memberIds(data);
  let founderName = "（尚未立族）";
  if (jzId > 0 && data.roleInfo1.objs[String(jzId)]) {
    founderName = nameOf(data, jzId);
  } else if (ids.length > 0) {
    founderName = nameOf(data, ids[0]!);
  }

  const totem = getTotemView(data, config);
  const milestones: ChronicleMilestone[] = [
    { key: "year", label: "家族纪年", value: "第 " + num(data.base.year) + " 年" },
    { key: "generation", label: "传承代数", value: generations > 0 ? "第 " + generations + " 代" : "—" },
    { key: "members", label: "族人规模", value: alive + " 人在世 · " + dead + " 人已故" },
    { key: "title", label: "家族评价", value: totem.titleName ? totem.titleName + (totem.star > 0 ? " · " + totem.star + " 星" : "") : "—" },
    { key: "totem", label: "护族图腾", value: totem.guardName + " · " + totem.lv + " 级" },
  ];
  try {
    const groups = chengjiuGroups(data, deps);
    const unlocked = groups.reduce((s, g) => s + g.unlocked, 0);
    const total = groups.reduce((s, g) => s + g.total, 0);
    milestones.push({ key: "chengjiu", label: "成就", value: unlocked + " / " + total });
  } catch {
    // 成就表读不到就不出这一行，不影响其它节点。
  }

  return {
    founderName,
    year: num(data.base.year),
    generations,
    alive,
    dead,
    milestones,
    realms: chronicleRealms(data, config),
    conquests: chronicleConquests(data, config),
    people: chroniclePeople(data, config),
    deeds: chronicleDeeds(data, config),
    firsts: chronicleFirsts(data, config),
  };
}
