import type { GameConfig } from "../../core/configRuntime.js";
import type { RandomSource } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { chengjiuGroups } from "../../core/chengjiu.js";
import { parseLifeRecords } from "../../core/roster.js";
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
  };
}
