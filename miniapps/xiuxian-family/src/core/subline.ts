/**
 * 仙路子线（境界子线）统一视图与结丹三子项手动升阶。
 *
 * 对应原作两处（APK 反编译原文，只读依据）：
 * - WChengyuan.initXianInfo 只展示 7 个子线（dengxian 1..7 -> gasId / gatherId /
 *   dougieId / danX / danW / danG / dongtianId），点开只弹 Tips，没有升级按钮；
 *   本模块的 sublineView 复刻这张展示面（补齐名称/品阶/加成/声望四列）。
 * - 唯一的「手动升级」在 WTufashijian58.upEven（仙路·结丹结果窗）：对结丹三子项逐个，
 *   若当前行 grade<6 可升，合并成本 costAward=[up_need[0], up_need[1] 之和]；
 *   useConst 扣费后，对第 i 项在 lz_jiedan.objs[i]（i=1/2/3，按 type 分组）里筛
 *   grade == 旧 grade+1 的行随机抽一个，写回 roleInfo3[typeAward[i]]
 *   （typeAward=["danX","danW","danG"]），shijiaInfo.impetus 加新旧 impetus 差额，
 *   最后 changeRoleExpGet 重算月修。
 *
 * 引气/凝元/道基/洞天在原文没有升级入口（只有首次选择 need），本模块不为其造升阶；
 * 首次选择已由 P1 仙路事件（type 21）实现，本模块不重复。
 *
 * 与原作的差异（入口位置由负责人决定）：原文入口在 WTufashijian58 结丹结果窗，
 * 该窗属已冻结的 P1 事件链；本批把「升阶」按钮放到成员详情的仙路区块，
 * 数值与扣费/抽取/声望/月修口径与 upEven 一致，入口模块不同。
 *
 * 约定：核心模块 (data, deps, ...) 纯函数；查表只走 deps.config（不手抄、不 import
 * 生成表 JSON）；随机只走 deps.rng；资源只走 settlement 的 checkConst/useConst；
 * roleInfo3 缺字段或表查不到行时按「未知」兜底，不抛错、不静默写脏字段。
 */
import type { ConfigRow, GameConfig } from "./configRuntime.js";
import { parseNeed } from "./configRuntime.js";
import type { RandomSource } from "./random.js";
import { resourceLabel } from "./resourceLabels.js";
import { changeRoleExpGet, checkConst, getRole3, randInt, useConst } from "./settlement.js";
import type { SaveData } from "./types.js";

export interface SublineDeps {
  config: GameConfig;
  rng: RandomSource;
}

type DanField = "danX" | "danW" | "danG";
type SublineField = "gasId" | "gatherId" | "dougieId" | DanField | "dongtianId";

interface SublineSpec {
  key: string;
  label: string;
  table: string;
  field: SublineField;
  /** 结丹按 type 分组（lz_jiedan.objs[type]）：1/2/3；非结丹子线无此项。 */
  danType?: number;
}

/** 展示顺序与原作 dengxian 1..7 一致：引气/凝元/道基/结丹三子项/洞天。 */
const SUBLINE_SPECS: SublineSpec[] = [
  { key: "gasId", label: "引气", table: "lz_gas", field: "gasId" },
  { key: "gatherId", label: "凝元", table: "lz_gather", field: "gatherId" },
  { key: "dougieId", label: "道基", table: "lz_dougie", field: "dougieId" },
  { key: "danX", label: "结丹·丹元", table: "lz_jiedan", field: "danX", danType: 1 },
  { key: "danW", label: "结丹·丹纹", table: "lz_jiedan", field: "danW", danType: 2 },
  { key: "danG", label: "结丹·丹光", table: "lz_jiedan", field: "danG", danType: 3 },
  { key: "dongtianId", label: "洞天", table: "lz_dongtian", field: "dongtianId" },
];

/** 结丹三子项（typeAward 口径）：costAward 与逐项抽取只作用于这三项。 */
const DAN_SPECS: SublineSpec[] = SUBLINE_SPECS.filter((s) => s.danType !== undefined);

/** 原作 upEven 的可升条件：当前行 grade<6（真实表品阶 3..6，grade 6 行 up_need=0）。 */
const DAN_MAX_GRADE = 6;

export interface SublineItem {
  key: string;
  label: string;
  table: string;
  /** roleInfo3 对应字段的当前条目 id；字段缺失或无表行时为原始 id（可能 0）或 0。 */
  id: number;
  name: string;
  grade: number;
  add: number;
  impetus: number;
  /** 仅结丹三子项有：存在表行且 grade<6 时为 true；非结丹子线该字段缺省（原文无升级入口）。 */
  upgrade?: boolean;
}

export interface DanUpgradeChange {
  key: string;
  label: string;
  fromId: number;
  toId: number;
  fromGrade: number;
  toGrade: number;
  /** 新行 impetus - 旧行 impetus（累加进 shijiaInfo.impetus 的分项）。 */
  impetusDelta: number;
}

export interface DanUpgradeResult {
  ok: boolean;
  text: string;
  changes: DanUpgradeChange[];
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** up_need 解析：真实表为 "2|5" 形态字符串（grade 6 为数值 0）；非法形态按 [0,0]。 */
function parseUpNeed(row: ConfigRow): { type: number; amount: number } {
  const parts = parseNeed(row.up_need);
  return { type: num(parts[0]), amount: num(parts[1]) };
}

function danRow(deps: SublineDeps, id: number): ConfigRow | undefined {
  return id > 0 ? deps.config.row("lz_jiedan", id) : undefined;
}

/**
 * 7 子线展示视图（复刻 WChengyuan.initXianInfo 的字段面）：
 * roleInfo3 缺行/缺字段、id 查不到表行时回「未知」且数值为 0，不抛错。
 */
export function sublineView(data: SaveData, deps: SublineDeps, roleId: number): SublineItem[] {
  const r3 = getRole3(data, roleId);
  return SUBLINE_SPECS.map((spec) => {
    const id = r3 ? num(r3[spec.field]) : 0;
    const row = id > 0 ? deps.config.row(spec.table, id) : undefined;
    const item: SublineItem = {
      key: spec.key,
      label: spec.label,
      table: spec.table,
      id,
      name: row ? str(row.name) || "未知" : "未知",
      grade: row ? num(row.grade) : 0,
      add: row ? num(row.add) : 0,
      impetus: row ? num(row.impetus) : 0,
    };
    if (spec.danType !== undefined) item.upgrade = !!row && num(row.grade) < DAN_MAX_GRADE;
    return item;
  });
}

/**
 * 结丹升阶合并成本（原作 WTufashijian58.upEven 的 costAward）：只计 grade<6 的结丹子项，
 * amount 为各条 up_need[1] 之和；无可升项返回 null。
 * type 口径差异（等价，不算缺陷）：原作逐项覆盖取最后一条 up_need[0]（costAward 数组构建里
 * 每项都赋值 `[up_need[0], 上次累加]`，最终 type = 最后一条可升项的 up_need[0]）；
 * 本地取第一条可升项的 up_need[0]。真表 lz_jiedan 结丹行 up_need 的 type 恒为 2（数量随 grade 变：
 * grade3 为 2|5、grade4 为 2|10、grade5 为 2|15，grade6 为 0），
 * 故两者结果恒等；若将来表里出现异 type 行，本地口径与原文会有差，届时须改取最后一条。
 */
export function danUpgradeCost(data: SaveData, deps: SublineDeps, roleId: number): [number, number] | null {
  const r3 = getRole3(data, roleId);
  if (!r3) return null;
  let type = 0;
  let total = 0;
  let found = false;
  for (const spec of DAN_SPECS) {
    const row = danRow(deps, num(r3[spec.field as DanField]));
    if (!row || num(row.grade) >= DAN_MAX_GRADE) continue;
    const need = parseUpNeed(row);
    if (!type) type = need.type;
    total += need.amount;
    found = true;
  }
  if (!found || !type) return null;
  return [type, total];
}

/**
 * 结丹三子项手动升阶（原作 WTufashijian58.upEven 数值面）：
 * 先逐项确认旧行存在且 grade<6、同 type 组内有 grade+1 候选行，再 checkConst 预检；
 * 预检通过后 useConst 扣合并成本，逐项在同 type 组内 grade==旧grade+1 行中随机抽一写入，
 * shijiaInfo.impetus 累加新旧差额，最后 changeRoleExpGet 重算月修。
 * 任一预检失败（缺行以外：成本不可用、资源不足、无候选行）时一个字段都不改，
 * 返回 { ok:false, text, changes:[] }；已满 grade 6 的子项原作本就跳过、不计费，
 * 本模块同样跳过并只升其余项。
 */
export function upgradeDanThree(data: SaveData, deps: SublineDeps, roleId: number): DanUpgradeResult {
  const r3 = getRole3(data, roleId);
  if (!r3) return { ok: false, text: "该成员尚无仙路信息，无法升阶。", changes: [] };

  interface Plan {
    spec: SublineSpec;
    oldId: number;
    oldRow: ConfigRow;
    candidates: readonly ConfigRow[];
  }
  const plans: Plan[] = [];
  for (const spec of DAN_SPECS) {
    const oldId = num(r3[spec.field as DanField]);
    const oldRow = danRow(deps, oldId);
    if (!oldRow) continue;
    const oldGrade = num(oldRow.grade);
    if (oldGrade >= DAN_MAX_GRADE) continue;
    const candidates = deps.config
      .group("lz_jiedan", spec.danType as number, "type")
      .filter((row) => num(row.grade) === oldGrade + 1);
    if (candidates.length === 0) {
      return { ok: false, text: spec.label + "无可升阶条目，本次未作改动。", changes: [] };
    }
    plans.push({ spec, oldId, oldRow, candidates });
  }
  if (plans.length === 0) return { ok: false, text: "结丹三子项已至最高品阶，无需升阶。", changes: [] };

  const cost = danUpgradeCost(data, deps, roleId);
  if (!cost) return { ok: false, text: "结丹升阶费用不可用，本次未作改动。", changes: [] };
  if (!checkConst(data, cost)) {
    return { ok: false, text: resourceLabel(cost[0]) + "不足：升阶需 " + cost[1] + "，本次未作改动。", changes: [] };
  }
  if (!useConst(data, cost)) {
    return { ok: false, text: resourceLabel(cost[0]) + "不足：升阶需 " + cost[1] + "，本次未作改动。", changes: [] };
  }

  const changes: DanUpgradeChange[] = [];
  const parts: string[] = [];
  let impetusDelta = 0;
  for (const plan of plans) {
    const next = plan.candidates[randInt(deps.rng, 0, plan.candidates.length - 1)] as ConfigRow;
    const field = plan.spec.field as DanField;
    (r3 as unknown as Record<string, number>)[field] = num(next.id);
    const delta = num(next.impetus) - num(plan.oldRow.impetus);
    impetusDelta += delta;
    changes.push({
      key: plan.spec.key,
      label: plan.spec.label,
      fromId: plan.oldId,
      toId: num(next.id),
      fromGrade: num(plan.oldRow.grade),
      toGrade: num(next.grade),
      impetusDelta: delta,
    });
    parts.push(plan.spec.label + "升至「" + (str(next.name) || "未知") + "」");
  }
  data.shijiaInfo.impetus = num(data.shijiaInfo.impetus) + impetusDelta;
  changeRoleExpGet(data, deps, roleId);
  return {
    ok: true,
    text: "结丹升阶完成：" + parts.join("；") + "；声望 " + (impetusDelta >= 0 ? "+" : "") + impetusDelta + "。",
    changes,
  };
}
