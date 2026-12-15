
/**
 * 成员生命周期（P1 成员线）：建人三表同行、血脉索引、取名与姓氏规则、
 * 姓名校验、老祖抽取、印记抽取与觉醒、年龄段 stage、驻颜入队与消费、
 * 生平追加与格式化、亲属称谓查询、开局三步初始化。
 *
 * 口径依据 APK 反编译原文（modules/）：
 * - 建人 insertRoleInfo(tabId, values)：以模板深拷贝建 roleInfo1（sysId 自增），
 *   再 createNewObj2 幂等补 roleInfo2/3，jinjie>0 时 checkRoleXian（P0 已有，不重复实现）。
 * - 老祖 WKaishi1.showPage1：lz_frist 随机行后逐项独立掷区间（年龄/天资/境界/印记品阶），
 *   lz_name[sex] 两次独立抽 name1/name2，buwei=1..5 各掷 1..5 且 buwei[3]=buwei[6]。
 * - 姓氏 form（xxStrHelpgt(1)）：1 随父姓 / 2 随母姓 / 3 随自己姓（dealBaby 口径：
 *   form1 取父亲 xing、form2 取母亲 xing、form3 取老祖 xing）。
 * - 校验 checkQinzuName + WGaiming1/2/3 + cyz_sword.check + checkCnstr(/^[\u4E00-\u9FA5]+$/）。
 * - 印记觉醒 WTufashijian11：掷 1..10000，按 rate1..rate2（父亲侧 f_rate1..f_rate2）区间命中。
 * - 驻颜入队在 P0 timeSettlement.yearRefresh（age===30 且 zhuyan===0 → infoOt.zyArr），
 *   本模块只提供幂等入队帮手与消费（复用 settlement.zhuyanChoose）。
 * - 生平 addNewRoleInfoSp / getRoleSpInfo：格式 |sp{类型}-{参数…}，21 类模板（文案自撰）。
 * - 境界子线授予复用 P0 settlement.checkRoleXian，本文件不重复实现。
 *
 * 查表：优先走 configRuntime；未注册表（lz_frist/lz_generation/lz_relation/lz_po_relation/
 * lz_guard/lz_bao/lz_estate/lz_gas/lz_gather/lz_dougie/lz_dongtian/lz_alchemist/lz_talisman/
 * lz_refiner/lz_bath/lz_enmity_clan）回落生成表 JSON 本身（同一份真实表数据，非手抄数值），
 * 待 Bunny 集成登记后回落自然失效。随机一律走注入 rng（复刻原文 Math.round 口径）。
 */
import type { GameConfig, ConfigRow } from "./configRuntime.js";
import type { RandomSource } from "./random.js";
import type { SaveData, RoleInfo1Row, RoleInfo2Row, RoleInfo3Row } from "./types.js";
import {
  addLifeRecord,
  checkRoleXian,
  findFlairByTianz,
  getRole1,
  initRolePageInfo,
  randInt1,
  zhuyanChoose,
  xxGtStage,
} from "./settlement.js";
import lzFristJson from "../data/generated/tables/lz_frist.json";
import lzGenerationJson from "../data/generated/tables/lz_generation.json";
import lzGuardJson from "../data/generated/tables/lz_guard.json";
import lzRelationJson from "../data/generated/tables/lz_relation.json";
import lzPoRelationJson from "../data/generated/tables/lz_po_relation.json";
import lzNameJson from "../data/generated/tables/lz_name.json";
import lzBaoJson from "../data/generated/tables/lz_bao.json";
import lzEstateJson from "../data/generated/tables/lz_estate.json";
import lzGasJson from "../data/generated/tables/lz_gas.json";
import lzGatherJson from "../data/generated/tables/lz_gather.json";
import lzDougieJson from "../data/generated/tables/lz_dougie.json";
import lzDongtianJson from "../data/generated/tables/lz_dongtian.json";
import lzAlchemistJson from "../data/generated/tables/lz_alchemist.json";
import lzTalismanJson from "../data/generated/tables/lz_talisman.json";
import lzRefinerJson from "../data/generated/tables/lz_refiner.json";
import lzBathJson from "../data/generated/tables/lz_bath.json";
import lzEnmityClanJson from "../data/generated/tables/lz_enmity_clan.json";

export interface RosterDeps {
  config: GameConfig;
  rng: RandomSource;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function jsonRows(json: unknown): Array<Record<string, unknown>> {
  const t = json as { rows?: unknown };
  if (!Array.isArray(t.rows)) return [];
  return t.rows as Array<Record<string, unknown>>;
}

const FALLBACK_TABLES: Record<string, Array<Record<string, unknown>>> = {
  lz_frist: jsonRows(lzFristJson),
  lz_generation: jsonRows(lzGenerationJson),
  lz_guard: jsonRows(lzGuardJson),
  lz_relation: jsonRows(lzRelationJson),
  lz_po_relation: jsonRows(lzPoRelationJson),
  lz_name: jsonRows(lzNameJson),
  lz_bao: jsonRows(lzBaoJson),
  lz_estate: jsonRows(lzEstateJson),
  lz_gas: jsonRows(lzGasJson),
  lz_gather: jsonRows(lzGatherJson),
  lz_dougie: jsonRows(lzDougieJson),
  lz_dongtian: jsonRows(lzDongtianJson),
  lz_alchemist: jsonRows(lzAlchemistJson),
  lz_talisman: jsonRows(lzTalismanJson),
  lz_refiner: jsonRows(lzRefinerJson),
  lz_bath: jsonRows(lzBathJson),
  lz_enmity_clan: jsonRows(lzEnmityClanJson),
};

/** 优先走配置运行时；未注册表回落生成表 JSON（见头注）。 */
export function tableRows(config: GameConfig, table: string): Array<Record<string, unknown>> {
  try {
    const rows = config.rows(table) as unknown as Array<Record<string, unknown>>;
    if (Array.isArray(rows) && rows.length > 0) return rows;
  } catch {
    // 配置未登记该表时回落生成表
  }
  return FALLBACK_TABLES[table] ?? [];
}

export function tableRow(config: GameConfig, table: string, id: number): Record<string, unknown> | undefined {
  try {
    const row = config.row(table, id) as unknown as Record<string, unknown> | undefined;
    if (row) return row;
  } catch {
    // 配置未登记该表时回落生成表
  }
  return tableRows(config, table).find((r) => num(r.id) === id);
}

export function tableGroup(config: GameConfig, table: string, key: string | number, field: string): Array<Record<string, unknown>> {
  try {
    const rows = config.group(table, key, field) as unknown as Array<Record<string, unknown>>;
    if (Array.isArray(rows) && rows.length > 0) return rows;
  } catch {
    // 配置未登记该表时回落生成表
  }
  return tableRows(config, table).filter((r) => String(r[field]) === String(key));
}

// ===================== 索引维护（本线内实现，不跨线引用） =====================

/** createNewObj2 幂等补建：已存在则不覆盖（契约 §2）。 */
export function ensureRow<T extends { id: number }>(
  container: { objs: Record<string, T>; obj: T },
  template: T,
  id: number,
): T {
  const key = String(id);
  const existing = container.objs[key];
  if (existing) return existing;
  const row = clone(template);
  row.id = id;
  container.objs[key] = row;
  return row;
}

/** 血脉索引：bloodFamily.objs[id]=id（原作建人后挂载口径）。 */
export function indexBloodFamily(data: SaveData, roleId: number): void {
  data.bloodFamily.objs[String(roleId)] = { id: roleId };
}

/** 女性索引：femaleRole.objs[id]=id（婚礼落籍口径，本线仅在建女性血脉时调用）。 */
export function indexFemaleRole(data: SaveData, roleId: number): void {
  data.femaleRole.objs[String(roleId)] = { id: roleId };
}

/** 世代索引：daiBelong.objs[tabId] 追加 roleId（缺代自动补空表，幂等不重复）。 */
export function indexDaiBelong(data: SaveData, tabId: number, roleId: number): void {
  const key = String(tabId);
  if (!Array.isArray(data.daiBelong.objs[key])) data.daiBelong.objs[key] = [];
  if (!data.daiBelong.objs[key].includes(roleId)) data.daiBelong.objs[key].push(roleId);
}

// ===================== 建人 =====================

export interface CreateRoleInput {
  xing?: string;
  ming?: string;
  sex?: number;
  age?: number;
  anji?: number;
  zhuyan?: number;
  peiou?: number;
  parent1?: number;
  parent2?: number;
  death?: number;
  tianz?: number;
  body?: number;
  peak?: number;
  stamp?: number;
  jinjie?: number;
  exp?: number;
  flairId?: number;
  stage?: number;
  buwei?: Record<string, number>;
  embryonic?: number;
  hou?: number;
  [key: string]: unknown;
}

/**
 * 建人 insertRoleInfo(tabId, values)：
 * sysId 自增分配 id（data.sysId 为聚合计数器：id = max(sysId, 现有最大 id)+1 并回写），
 * roleInfo1 以模板深拷贝后覆写 values，tabId 世代由参数决定；
 * roleInfo2/3 幂等补建（已存在不覆盖）；jinjie>0 时授予境界子线（复用 P0 checkRoleXian）。
 * 胚胎建人不在本线婚育范围外被调用时不自动挂 embryonicRole，调用方按需自挂。
 */
export function createRole(data: SaveData, deps: RosterDeps, tabId: number, values: CreateRoleInput = {}): RoleInfo1Row {
  const maxExisting = Object.keys(data.roleInfo1.objs).reduce((m, k) => Math.max(m, Number(k) || 0), 0);
  const id = Math.max(num(data.sysId), maxExisting, 0) + 1;
  const row = clone(data.roleInfo1.obj) as RoleInfo1Row;
  row.id = id;
  row.tabId = tabId;
  for (const k of Object.keys(values)) {
    if (k === "id" || k === "tabId") continue;
    const v = values[k];
    if (v !== undefined) (row as unknown as Record<string, unknown>)[k] = v;
  }
  if (!Array.isArray(row.child)) row.child = [];
  if (!row.buwei || typeof row.buwei !== "object") row.buwei = {};
  if (!Array.isArray(row.gongfaPos) || row.gongfaPos.length === 0) row.gongfaPos = [-1, -1, -1, -1, -1, -1];
  data.roleInfo1.objs[String(id)] = row;
  data.sysId = id;
  ensureRow(data.roleInfo2 as { objs: Record<string, RoleInfo2Row>; obj: RoleInfo2Row }, data.roleInfo2.obj, id);
  ensureRow(data.roleInfo3 as { objs: Record<string, RoleInfo3Row>; obj: RoleInfo3Row }, data.roleInfo3.obj, id);
  if (num(row.jinjie) > 0) checkRoleXian(data, deps, id);
  return row;
}

/** 删除成员三表行与血脉/世代索引（原作 deleteObjById 语义，本线补齐索引清理）。 */
export function removeRole(data: SaveData, roleId: number): boolean {
  const key = String(roleId);
  const had = !!data.roleInfo1.objs[key] || !!data.roleInfo2.objs[key] || !!data.roleInfo3.objs[key];
  delete data.roleInfo1.objs[key];
  delete data.roleInfo2.objs[key];
  delete data.roleInfo3.objs[key];
  delete data.bloodFamily.objs[key];
  delete data.femaleRole.objs[key];
  delete data.embryonicRole.objs[key];
  for (const k of Object.keys(data.daiBelong.objs)) {
    const arr = data.daiBelong.objs[k];
    if (Array.isArray(arr)) data.daiBelong.objs[k] = arr.filter((v) => v !== roleId);
  }
  data.infoOt.zyArr = (data.infoOt.zyArr ?? []).filter((v) => v !== roleId);
  delete data.roleInfo4.roleSp[key];
  return had;
}

// ===================== 部位 buwei =====================

/** 头像部位抽取复刻原文：掷 1..5 共 10 次（不去重），buwei[3]=buwei[6]（原文 P[3]=P[6]）。 */
export function rollBuwei(rng: RandomSource): Record<string, number> {
  // 原文 xxSjNumLsitgt(1,5,10) 为 10 次独立闭区间抽取（可重复），非去重抽取。
  const vals: number[] = [];
  for (let i = 0; i < 10; i++) vals.push(randInt1(rng, 1, 5));
  const buwei: Record<string, number> = {};
  for (let t = 1; t <= 10; t++) buwei[String(t)] = vals[t - 1] ?? 0;
  buwei["3"] = buwei["6"] ?? 0;
  return buwei;
}

// ===================== 姓名校验 =====================

/** 纯中文校验 checkCnstr：/^[\u4E00-\u9FA5]+$/（原文 XXSJUncleFather.checkCnstr）。 */
export function checkCnstr(s: string): boolean {
  return /^[一-龥]+$/.test(s);
}

/** 自备小词库（契约要求：不搬原文词表）。仅作最小拦截，字符集校验为主。 */
export const SENSITIVE_WORDS: readonly string[] = ["赌博", "诈骗", "色情", "暴恐", "毒品", "传销"];

export type NameCheckCode =
  | "ok"
  | "empty"
  | "blank"
  | "length"
  | "sensitive"
  | "non-cn";

export interface NameCheckResult {
  ok: boolean;
  code: NameCheckCode;
  message: string;
}

/**
 * 拼接姓名校验 checkQinzuName(xing, ming)：
 * 空→empty、纯空格→blank、长度 2–4→length、敏感词→sensitive、非纯中文→non-cn（顺序复刻原文）。
 * 敏感词用本线自备小词库子串匹配（cyz_sword.check 规则未知，不搬原文词表）。
 */
export function checkQinzuName(xing: string, ming: string): NameCheckResult {
  const full = str(xing) + str(ming);
  if (full === "") return { ok: false, code: "empty", message: "姓名不能为空。" };
  if (full === " ") return { ok: false, code: "blank", message: "姓名不能只填空格。" };
  if (full.length > 4 || full.length < 2) return { ok: false, code: "length", message: "姓名需为 2–4 个汉字。" };
  if (SENSITIVE_WORDS.some((w) => full.includes(w))) return { ok: false, code: "sensitive", message: "姓名含不适宜用字，请更换。" };
  if (!checkCnstr(full)) return { ok: false, code: "non-cn", message: "姓名只能填写汉字。" };
  return { ok: true, code: "ok", message: "" };
}

/** 改名窗单段校验 WGaiming1：段长 1–2，敏感词查「xing+段」，纯中文查段本身。 */
export function checkMingSegment(xing: string, segment: string): NameCheckResult {
  const s = str(segment);
  if (s === "") return { ok: false, code: "empty", message: "名字不能为空。" };
  if (s === " ") return { ok: false, code: "blank", message: "名字不能只填空格。" };
  if (s.length > 2 || s.length < 1) return { ok: false, code: "length", message: "名需为 1–2 个汉字。" };
  if (SENSITIVE_WORDS.some((w) => (str(xing) + s).includes(w))) return { ok: false, code: "sensitive", message: "姓名含不适宜用字，请更换。" };
  if (!checkCnstr(s)) return { ok: false, code: "non-cn", message: "名字只能填写汉字。" };
  return { ok: true, code: "ok", message: "" };
}

/** 字辈单字校验 WGaiming3：1 字纯中文；敏感词查「每姓+该字」任一命中即拒（原文逐 name1 姓拼接查）。 */
export function checkZibeiChar(ch: string): NameCheckResult {
  const s = str(ch);
  if (s === "") return { ok: false, code: "empty", message: "字辈字不能为空。" };
  if (s === " ") return { ok: false, code: "blank", message: "字辈不能只填空格。" };
  if (s.length > 1 || s.length < 1) return { ok: false, code: "length", message: "字辈每代只填 1 个汉字。" };
  if (!checkCnstr(s)) return { ok: false, code: "non-cn", message: "字辈只能填写汉字。" };
  const surnames = tableRows({} as GameConfig, "lz_name");
  for (const r of surnames) {
    const probe = str(r.name1) + s;
    if (SENSITIVE_WORDS.some((w) => probe.includes(w))) return { ok: false, code: "sensitive", message: "字辈含不适宜用字，请更换。" };
  }
  return { ok: true, code: "ok", message: "" };
}

/** 改名（普通版 WGaiming1 口径）：校验通过后写入 roleInfo1.ming 并返回结果，不通过不改动。 */
export function renameRoleMing(data: SaveData, roleId: number, newMing: string): NameCheckResult {
  const row = getRole1(data, roleId);
  if (!row) return { ok: false, code: "empty", message: "成员不存在。" };
  const check = checkMingSegment(row.xing, newMing);
  if (!check.ok) return check;
  row.ming = str(newMing);
  return check;
}

/** 字辈改名（WGaiming2 口径）：血脉成员（非老祖本人）名首字为字辈字时，只改其后 1 字再拼回。 */
export function renameRoleMingWithZibei(data: SaveData, roleId: number, suffix: string): NameCheckResult {
  const row = getRole1(data, roleId);
  if (!row) return { ok: false, code: "empty", message: "成员不存在。" };
  const s = str(suffix);
  if (s === "") return { ok: false, code: "empty", message: "名字不能为空。" };
  if (s === " ") return { ok: false, code: "blank", message: "名字不能只填空格。" };
  if (s.length > 1 || s.length < 1) return { ok: false, code: "length", message: "字辈后的名只填 1 个汉字。" };
  const zi = generationCharOf(data, row.tabId);
  if (SENSITIVE_WORDS.some((w) => (row.xing + zi + s).includes(w))) return { ok: false, code: "sensitive", message: "姓名含不适宜用字，请更换。" };
  if (!checkCnstr(s)) return { ok: false, code: "non-cn", message: "名字只能填写汉字。" };
  row.ming = zi + s;
  return { ok: true, code: "ok", message: "" };
}

// ===================== 取名与字辈 =====================

/** lz_name 按性别分组（sex 1/2；缺省返回全部）。 */
export function namePool(config: GameConfig, sex: number): Array<Record<string, unknown>> {
  return tableGroup(config, "lz_name", sex, "sex");
}

/**
 * 抽一名：lz_name[sex] 两次独立抽行，xing=首行 name1、ming=次行 name2（老祖口径）。
 * 两次抽取可为同一行（原文 xxSjNumLsitgt(0,len-1,2) 可重复）。空池返回空串。
 */
export function rollName(config: GameConfig, rng: RandomSource, sex: number): { xing: string; ming: string; name1Id: number; name2Id: number } {
  const pool = namePool(config, sex);
  if (pool.length === 0) return { xing: "", ming: "", name1Id: 0, name2Id: 0 };
  const a = pool[randInt1(rng, 0, pool.length - 1)] ?? pool[0];
  const b = pool[randInt1(rng, 0, pool.length - 1)] ?? pool[0];
  return { xing: str(a.name1), ming: str(b.name2), name1Id: num(a.id), name2Id: num(b.id) };
}

/** 字辈（generation）随机一行并按 | 切分（lz_generation.generation 为字符串或已切分数组）。 */
export function rollGeneration(config: GameConfig, rng: RandomSource): string[] {
  const rows = tableRows(config, "lz_generation");
  if (rows.length === 0) return [];
  const row = rows[randInt1(rng, 0, rows.length - 1)] ?? rows[0];
  const g = row.generation;
  if (typeof g === "string") return g.split("|").map((s) => s.trim()).filter((s) => s.length > 0);
  if (Array.isArray(g)) return g.map((s) => str(s)).filter((s) => s.length > 0);
  return [];
}

/**
 * 字辈读兼容：shijiaInfo.zibei 存档类型为 number[]（P0 宽松口径），
 * 实际存单个汉字字符串。读时 number 视为缺字（空串），string 透传；写时以字符串数组落盘
 * 并在集成清单中提示收紧类型。
 */
export function readZibei(data: SaveData): string[] {
  const raw = (data.shijiaInfo.zibei ?? []) as unknown[];
  return raw.map((v) => (typeof v === "string" ? v : ""));
}

export function writeZibei(data: SaveData, chars: string[]): void {
  (data.shijiaInfo as unknown as { zibei: string[] }).zibei = [...chars];
}

/** 某代（tabId，1 基）字辈字；无字辈或越界返回空串。 */
export function generationCharOf(data: SaveData, tabId: number): string {
  const arr = readZibei(data);
  const ix = tabId - 1;
  if (ix < 0 || ix >= arr.length) return "";
  return arr[ix] ?? "";
}

/** 姓氏决定（lz_frist.form / dealBaby 口径）：1 随父姓 / 2 随母姓 / 3 随自己姓（老祖姓）。 */
export function surnameByForm(form: number, fatherXing: string, motherXing: string, selfXing: string): string {
  if (form === 1) return fatherXing;
  if (form === 2) return motherXing;
  if (form === 3) return selfXing;
  return selfXing;
}

/**
 * 子嗣取名（dealBaby 口径，本线提供纯函数供婚育线后续接）：
 * - 性别由调用方决定（原文首胎交替规则归婚育线）；
 * - 名：有字辈则为 字辈[tabId] + name3，否则 name1+name2（姓名池单行拼接面，由调用方传入行或在此抽取）；
 * - 姓：按 form 取父/母/老祖姓。
 * 此处抽取单行 name3/name2：有字辈只掷一行取 name3 拼字辈，无字辈掷一行取 name1+name2 再以 form 覆盖姓。
 */
export function rollChildName(
  data: SaveData,
  config: GameConfig,
  rng: RandomSource,
  opts: { sex: number; tabId: number; form: number; fatherXing: string; motherXing: string },
): { xing: string; ming: string } {
  const pool = namePool(config, opts.sex);
  const selfXing = (() => {
    const first = getRole1(data, data.shijiaInfo.firstId);
    if (first) return first.xing;
    const jz = getRole1(data, data.shijiaInfo.jzId);
    return jz ? jz.xing : "";
  })();
  const xing = surnameByForm(opts.form, opts.fatherXing, opts.motherXing, selfXing);
  if (pool.length === 0) return { xing, ming: "" };
  const zi = generationCharOf(data, opts.tabId);
  const picked = pool[randInt1(rng, 0, pool.length - 1)] ?? pool[0];
  const ming = zi ? zi + str(picked.name3) : str(picked.name1) + str(picked.name2);
  // 无字辈时若 form 覆盖姓，名不变；有字辈时姓名池 name1 不入名（原文 ming=j=name3 拼字辈）。
  return { xing, ming };
}

// ===================== 印记抽取与觉醒 =====================

/** 印记按品阶分组（lz_stamp grade 分组，原文 objs[grade]）。 */
export function stampPoolByGrade(config: GameConfig, grade: number): Array<Record<string, unknown>> {
  return tableGroup(config, "lz_stamp", grade, "grade");
}

/** 老祖印记：品阶组内随机行（原文 stamp_grade 区间掷品阶后组内抽行）。 */
export function rollStampByGrade(config: GameConfig, rng: RandomSource, grade: number): Record<string, unknown> | undefined {
  const pool = stampPoolByGrade(config, grade);
  if (pool.length === 0) return undefined;
  return pool[randInt1(rng, 0, pool.length - 1)];
}

/**
 * 印记率段抽取（WTufashijian11 口径）：掷 1..10000，
 * - 方式 1（自唤醒）：按 rate1..rate2 区间命中；
 * - 方式 2（父亲侧）：按 f_rate1..f_rate2 区间命中（f_rate 为 0 的行不命中）。
 * 无命中返回 undefined（原文假定必命中，表覆盖 1..10000 全区间）。
 */
export function rollStampByRate(
  config: GameConfig,
  rng: RandomSource,
  mode: 1 | 2,
): { stampId: number; roll: number } | undefined {
  const rows = tableRows(config, "lz_stamp");
  const roll = randInt1(rng, 1, 10000);
  const loKey = mode === 1 ? "rate1" : "f_rate1";
  const hiKey = mode === 1 ? "rate2" : "f_rate2";
  const hit = rows.find((r) => num(r[loKey]) <= roll && roll <= num(r[hiKey]));
  if (!hit) return undefined;
  return { stampId: num(hit.id), roll };
}

/** 觉醒候选：age>=2 且无印记（yinjiWake 口径：findFamilynoBaby 中 age>=2 && !stamp）。 */
export function stampWakeCandidates(data: SaveData): RoleInfo1Row[] {
  return Object.values(data.roleInfo1.objs).filter((r) => !r.death && !r.embryonic && r.age >= 2 && !r.stamp);
}

/**
 * 印记觉醒结算（WTufashijian11 数值面，纯函数版）：
 * 写入 stamp、追加生平 sp11、按天资档重定 jinjie 并 initRolePageInfo。
 * mode 1=自唤醒(rate段) / 2=父亲侧(f_rate段)；无命中或成员不存在时不改状态返回 false。
 * 本线只提供抽取与结算纯函数，不接事件处理器（后续批次）。
 */
export function wakeStamp(
  data: SaveData,
  deps: RosterDeps,
  roleId: number,
  opts: { mode?: 1 | 2 } = {},
): { ok: boolean; stampId?: number; jinjie?: number } {
  const row = getRole1(data, roleId);
  if (!row) return { ok: false };
  const mode = opts.mode ?? 1;
  const hit = rollStampByRate(deps.config, deps.rng, mode);
  if (!hit) return { ok: false };
  row.stamp = hit.stampId;
  addLifeRecord(data, roleId, [11, row.age, hit.stampId]);
  const flair = findFlairByTianz(deps.config, row.tianz) as unknown as { realm_id1?: number; realm_id2?: number } | undefined;
  if (flair) {
    const lo = num(flair.realm_id1) || 1;
    const hi = num(flair.realm_id2) || lo;
    const realmId = randInt1(deps.rng, lo, hi);
    row.jinjie = realmId;
  }
  initRolePageInfo(data, deps, roleId);
  return { ok: true, stampId: hit.stampId, jinjie: row.jinjie };
}

/**
 * 印记变化候选抽取纯函数（WTufashijian48 数值面，不接事件处理器）：
 * - type 1：品阶高于现印记的行中随机一行；
 * - type 2：全表随机一行。
 * 返回新印记行（不落盘，调用方写入 stamp 并重算修为）。
 */
export function rollStampChange(
  config: GameConfig,
  rng: RandomSource,
  currentStampId: number,
  opts: { type?: 1 | 2 } = {},
): Record<string, unknown> | undefined {
  const type = opts.type ?? 1;
  const rows = tableRows(config, "lz_stamp");
  const cur = rows.find((r) => num(r.id) === currentStampId);
  const curGrade = cur ? num(cur.grade) : 0;
  const pool = type === 1 ? rows.filter((r) => num(r.grade) > curGrade) : rows;
  if (pool.length === 0) return undefined;
  return pool[randInt1(rng, 0, pool.length - 1)];
}

// ===================== 老祖抽取与开局初始化 =====================

export interface AncestorPreview {
  firstId: number;
  form: number;
  sex: number;
  age: number;
  tianz: number;
  jinjie: number;
  flairId: number;
  body: number;
  bodyRow?: Record<string, unknown>;
  peakId: number;
  peakOrder: number;
  peakRow?: Record<string, unknown>;
  realmRow?: Record<string, unknown>;
  stampId: number;
  stampGrade: number;
  stampRow?: Record<string, unknown>;
  xing: string;
  ming: string;
  buwei: Record<string, number>;
  stage: number;
}

/**
 * 老祖模板抽取（WKaishi1.showPage1 数值面，不落盘）：
 * lz_frist 随机一行 → 年龄 19–25、天资 50–80、境界 id 1–3、印记品阶 1–3 各独立掷区间；
 * 灵根 body_id、峰 peak_id、姓式 form 定格；姓名 lz_name[sex] 两次独立抽；flairId 由天资档定。
 * sex 可覆盖（原文 window.sex 覆盖面），缺省用模板行 sex。
 */
export function rollAncestor(config: GameConfig, rng: RandomSource, opts: { sex?: number } = {}): AncestorPreview {
  const rows = tableRows(config, "lz_frist");
  const tpl = rows.length ? (rows[randInt1(rng, 0, rows.length - 1)] ?? rows[0]) : undefined;
  const sex = opts.sex !== undefined ? num(opts.sex) : tpl ? num(tpl.sex) : 1;
  const age = tpl ? randInt1(rng, num(tpl.age1), num(tpl.age2)) : 22;
  const tianz = tpl ? randInt1(rng, num(tpl.flair1), num(tpl.flair2)) : 65;
  const jinjie = tpl ? randInt1(rng, num(tpl.realm1), num(tpl.realm2)) : 1;
  const stampGrade = tpl ? randInt1(rng, num(tpl.stamp_grade1), num(tpl.stamp_grade2)) : 1;
  const stampRow = rollStampByGrade(config, rng, stampGrade);
  const flair = findFlairByTianz(config, tianz);
  const named = rollName(config, rng, sex);
  const peakId = tpl ? num(tpl.peak_id) : 0;
  const peakRow = peakId ? tableRow(config, "lz_peak", peakId) : undefined;
  const bodyId = tpl ? num(tpl.body_id) : 0;
  return {
    firstId: tpl ? num(tpl.id) : 0,
    form: tpl ? num(tpl.form) : 3,
    sex,
    age,
    tianz,
    jinjie,
    flairId: flair ? flair.id : 0,
    body: bodyId,
    bodyRow: bodyId ? tableRow(config, "lz_body", bodyId) : undefined,
    peakId,
    peakOrder: peakRow ? num(peakRow.order) : 0,
    peakRow,
    realmRow: tableRow(config, "lz_realm", jinjie),
    stampId: stampRow ? num(stampRow.id) : 0,
    stampGrade,
    stampRow,
    xing: named.xing,
    ming: named.ming,
    buwei: rollBuwei(rng),
    stage: xxGtStage(age, false),
  };
}

/** 初始仙峰幂等补建（createNewObj2("xFInfo", order) 行-id 口径兼容峰线）：已存在不覆盖。 */
export function ensurePeakRow(data: SaveData, peakId: number, lv = 1): { id: number; lv: number; num: number[] } {
  const key = String(peakId);
  const existing = data.xFInfo.objs[key] as { id: number; lv: number; num: number[] } | undefined;
  if (existing) {
    if (!Array.isArray(existing.num)) existing.num = [];
    return existing;
  }
  const row = { id: peakId, lv, num: [] as number[] };
  (data.xFInfo.objs as Record<string, typeof row>)[key] = row;
  return row;
}

/** 功法行幂等补建（createNewObj2("gfInfo", gongId)，行 lv=1）。 */
export function ensureGongfaRow(data: SaveData, gongId: number): { id: number; lv: number; num: number[] } {
  const key = String(gongId);
  const existing = data.gfInfo.objs[key] as { id: number; lv: number; num: number[] } | undefined;
  if (existing) {
    if (!Array.isArray(existing.num)) existing.num = [];
    return existing;
  }
  const row = { id: gongId, lv: 1, num: [] as number[] };
  (data.gfInfo.objs as Record<string, typeof row>)[key] = row;
  return row;
}

/**
 * 图腾定格并预解锁初始功法池（WKaishi1.showPage3 数值面）：
 * 置 jzttInfo.id，并按 lz_gong 该图腾池（guard_id 分组、原文按 type 五类遍历）批量补建 gfInfo 行（lv=1）。
 * 原文遍历 lz_gong.objs[guard][type 1..5] 全池补建；开局任务口径为「按池批量预解锁初始功法（lv=1）」，
 * 本函数补建该图腾全池行（与原文遍历口径一致），图腾等级门（lv 字段）由修炼线按等级过滤可用性。
 * 注：pz 池中 lv=0 仅 1 种，其余随图腾等级解锁——全池建行不等于全池可用，行建成仅表示已收录。
 */
export function chooseTotem(data: SaveData, deps: RosterDeps, totemId: number): { totemId: number; unlockedIds: number[] } {
  data.jzttInfo.id = totemId;
  const pool = tableRows(deps.config, "lz_gong").filter((r) => num(r.guard_id) === totemId);
  const unlockedIds: number[] = [];
  for (const row of pool) {
    const gid = num(row.id);
    if (gid > 0) {
      ensureGongfaRow(data, gid);
      unlockedIds.push(gid);
    }
  }
  void deps;
  return { totemId, unlockedIds };
}

/** 图腾三选一池（lz_guard 201/202/203）。 */
export function totemChoices(config: GameConfig): Array<Record<string, unknown>> {
  return tableRows(config, "lz_guard").filter((r) => num(r.id) === 201 || num(r.id) === 202 || num(r.id) === 203);
}

/**
 * 开局页一落盘：建老祖（peak=0 不占峰）+ 初始仙峰 1 座 + 索引 + 属性灌装。
 * 幂等守卫：已有老祖（shijiaInfo.jzId 对应行存在且 bloodFamily 含之）时不重复建人，直接返回现有老祖与峰。
 */
export function createAncestor(data: SaveData, deps: RosterDeps, preview: AncestorPreview): { roleId: number; peakId: number; reuse: boolean } {
  const existingId = num(data.shijiaInfo.jzId);
  const existing = existingId ? getRole1(data, existingId) : undefined;
  if (existing && data.bloodFamily.objs[String(existingId)]) {
    return { roleId: existingId, peakId: preview.peakId, reuse: true };
  }
  const row = createRole(data, deps, 1, {
    xing: preview.xing,
    ming: preview.ming,
    sex: preview.sex,
    age: preview.age,
    tianz: preview.tianz,
    body: preview.body,
    peak: 0,
    stamp: preview.stampId,
    jinjie: preview.jinjie,
    flairId: preview.flairId,
    stage: preview.stage,
    buwei: preview.buwei,
  });
  ensurePeakRow(data, preview.peakId, 1);
  data.shijiaInfo.firstId = preview.firstId;
  data.shijiaInfo.jzId = row.id;
  indexBloodFamily(data, row.id);
  if (row.sex === 2) indexFemaleRole(data, row.id);
  indexDaiBelong(data, 1, row.id);
  initRolePageInfo(data, deps, row.id);
  return { roleId: row.id, peakId: preview.peakId, reuse: false };
}

/** 开局页二落盘：写字辈（20 代一字；空表表示跳过字辈）。 */
export function commitGeneration(data: SaveData, chars: string[]): void {
  writeZibei(data, [...chars]);
}

/**
 * 开局三页完成：图腾定格 + 初始功法池 + guideId 置 1（P3 修正原作口径）。
 * 原作 WYingdao.showyindao：guideId<1000 表示开局引导进行中（本函数原 P1 临时兜底误置 1000），
 * 三页完成即进入 13 步开局引导初始进度，13 步走完（G 线 advanceCurrentGuide）才置 1000。
 * 旧档 guideId 已是 1000 的不回退：本函数自新档开局链调用，已完成档不经此路径。
 */
export function completeOpening(data: SaveData, deps: RosterDeps, totemId: number): { totemId: number; unlockedIds: number[] } {
  const res = chooseTotem(data, deps, totemId);
  data.config.guideId = 1;
  return res;
}

// ===================== stage 与驻颜 =====================

/** 年龄段 stage 复用 P0 xxGtStage（驻颜者恒段 4）。 */
export function stageOf(age: number, zhuyan: boolean): number {
  return xxGtStage(age, zhuyan);
}

/**
 * 驻颜入队幂等帮手：age===30 且未驻颜、存活非胚胎、未在队中时入 infoOt.zyArr。
 * P0 yearRefresh 已在年龄递增时入队；本帮手供开局/补档与单测复用，不重复入队。
 */
export function enqueueZhuyan(data: SaveData, roleId: number): boolean {
  const row = getRole1(data, roleId);
  if (!row || row.death || row.embryonic) return false;
  if (row.age !== 30 || row.zhuyan !== 0) return false;
  if (!Array.isArray(data.infoOt.zyArr)) data.infoOt.zyArr = [];
  if (data.infoOt.zyArr.includes(roleId)) return false;
  data.infoOt.zyArr.push(roleId);
  return true;
}

/** 驻颜消费复用 P0 zhuyanChoose：队首 shift，选是置 zhuyan=1 且 stage=4，选否仅出队。 */
export function consumeZhuyan(data: SaveData, accept: boolean): { id?: number; zhuyan?: number; stage?: number } {
  return zhuyanChoose(data, accept);
}

/** 当前驻颜队首成员行（窗口预览用，不出队）。 */
export function peekZhuyan(data: SaveData): RoleInfo1Row | undefined {
  const id = data.infoOt.zyArr?.[0];
  if (id === undefined) return undefined;
  return getRole1(data, id);
}

// ===================== 生平 roleSp =====================

/** 生平追加复用 P0 addLifeRecord：格式 |sp{类型}-{年龄}-{参数…}，sp10/sp15 去重。 */
export function appendLifeRecord(data: SaveData, roleId: number, rec: number[]): void {
  addLifeRecord(data, roleId, rec);
}

/**
 * 生平 21 类模板（文案自撰平替，数值与结构取原文 getRoleSpInfo）：
 * sp1 升境 / sp2 历练得宝 / sp3 修炼功法 / sp4 产业 / sp5 获宝 / sp6 炼丹 / sp7 收服战 /
 * sp8 剿灭战 / sp9 成婚 / sp10 为人父（母） / sp11 觉醒印记 / sp12 符箓 / sp13 炼器 /
 * sp14 入峰 / sp15 切磋胜 / sp16 药浴 / sp17 结丹 / sp18 采气 / sp19 元气 / sp20 构筑 / sp21 开辟洞天。
 * 占位 %s 依次为 年龄 + 余参（余参按原文查表后格式化）。
 */
export const LIFE_RECORD_KINDS: Record<number, string> = {
  1: "境界",
  2: "历练得宝",
  3: "修炼功法",
  4: "产业",
  5: "获宝",
  6: "炼丹",
  7: "收服战",
  8: "剿灭战",
  9: "成婚",
  10: "为人父母",
  11: "觉醒印记",
  12: "符箓",
  13: "炼器",
  14: "入峰修炼",
  15: "切磋取胜",
  16: "药浴",
  17: "完成结丹",
  18: "采气",
  19: "元气",
  20: "构筑",
  21: "开辟洞天",
};

function lifeName(config: GameConfig, table: string, idStr: string | undefined): string {
  if (idStr === undefined || idStr === "") return "佚名之物";
  const row = tableRow(config, table, Number(idStr));
  if (!row) return "佚名之物";
  const nm = str(row.name);
  return nm ? nm : "佚名之物";
}

function formatLifeTemplate(tpl: string, args: string[]): string {
  let out = tpl;
  for (const a of args) {
    const ix = out.indexOf("%s");
    if (ix < 0) break;
    out = out.slice(0, ix) + a + out.slice(ix + 2);
  }
  return out;
}

/**
 * 单条生平格式化：cells 为 parseLifeRecords 切出的一段（[0] 为 spN）。
 * 查不到表行时以「佚名之物」兜底，未知类型或不合法段返回空串；不写任何字段。
 */
export function formatLifeRecordCells(data: SaveData, config: GameConfig, roleId: number, cells: string[]): string {
  const tag = cells[0] ?? "";
  const age = cells[1] ?? "";
  const kind = Number(tag.replace(/^sp/, ""));
  let text = "";
  switch (kind) {
      case 1: {
        const from = lifeName(config, "lz_realm", cells[2]);
        const to = lifeName(config, "lz_realm", cells[3]);
        text = formatLifeTemplate("%s岁，境界由「%s」进至「%s」。", [age, from, to]);
        break;
      }
      case 2: {
        const names = cells.slice(2).map((c) => lifeName(config, "lz_bao", c)).join("、");
        text = formatLifeTemplate("%s岁，外出历练寻得%s。", [age, names]);
        break;
      }
      case 5: {
        const names = cells.slice(2).map((c) => lifeName(config, "lz_bao", c)).join("、");
        text = formatLifeTemplate("%s岁，获赠%s。", [age, names]);
        break;
      }
      case 3: {
        const names = cells.slice(2).map((c) => lifeName(config, "lz_gong_up", c)).join("、");
        text = formatLifeTemplate("%s岁，开始修炼%s。", [age, names]);
        break;
      }
      case 4: {
        const estate = lifeName(config, "lz_estate", cells[3]);
        text = formatLifeTemplate("%s岁，为家族添置%s处「%s」产业。", [age, cells[2] ?? "", estate]);
        break;
      }
      case 6: {
        text = formatLifeTemplate("%s岁，炼丹之道精进，位列「%s」。", [age, lifeName(config, "lz_alchemist", cells[2])]);
        break;
      }
      case 7: {
        const foe = lifeName(config, "lz_enmity_clan", cells[2]);
        text = formatLifeTemplate("%s岁，参与对「%s」的收服战并获胜。", [age, foe]);
        break;
      }
      case 8: {
        const foe = lifeName(config, "lz_enmity_clan", cells[2]);
        text = formatLifeTemplate("%s岁，参与对「%s」的剿灭战并获胜。", [age, foe]);
        break;
      }
      case 9: {
        const mate = cells[2] ? getRole1(data, Number(cells[2])) : undefined;
        const mateName = mate ? mate.xing + mate.ming : "有缘人";
        text = formatLifeTemplate("%s岁，与「%s」缔结连理。", [age, mateName]);
        break;
      }
      case 10: {
        const self = getRole1(data, roleId);
        const sexWord = self && self.sex === 2 ? "人母" : "人父";
        text = formatLifeTemplate("%s岁，成为%s。", [age, sexWord]);
        break;
      }
      case 11: {
        text = formatLifeTemplate("%s岁，觉醒印记「%s」。", [age, lifeName(config, "lz_stamp", cells[2])]);
        break;
      }
      case 12: {
        text = formatLifeTemplate("%s岁，制符之道精进，位列「%s」。", [age, lifeName(config, "lz_talisman", cells[2])]);
        break;
      }
      case 13: {
        text = formatLifeTemplate("%s岁，炼器之道精进，位列「%s」。", [age, lifeName(config, "lz_refiner", cells[2])]);
        break;
      }
      case 14: {
        text = formatLifeTemplate("%s岁，迁入「%s」潜心修炼。", [age, lifeName(config, "lz_peak", cells[2])]);
        break;
      }
      case 15: {
        text = formatLifeTemplate("%s岁，初次切磋告捷。", [age]);
        break;
      }
      case 16: {
        text = formatLifeTemplate("%s岁，以「%s」药浴调养，天资有所增进（+%s）。", [age, lifeName(config, "lz_bath", cells[2]), cells[3] ?? ""]);
        break;
      }
      case 17: {
        text = formatLifeTemplate("%s岁，结丹功成。", [age]);
        break;
      }
      case 18: {
        text = formatLifeTemplate("%s岁，采气修行，得「%s」。", [age, lifeName(config, "lz_gas", cells[2])]);
        break;
      }
      case 19: {
        const gather = lifeName(config, "lz_gather", cells[3]);
        text = formatLifeTemplate("%s岁，经%s次尝试，体内元气凝成「%s」。", [age, cells[2] ?? "", gather]);
        break;
      }
      case 20: {
        text = formatLifeTemplate("%s岁，构筑「%s」以固道基。", [age, lifeName(config, "lz_dougie", cells[2])]);
        break;
      }
      case 21: {
        text = formatLifeTemplate("%s岁，开辟「%s」作修行洞天。", [age, lifeName(config, "lz_dongtian", cells[2])]);
        break;
      }
      default: {
        text = "";
        break;
      }
    }
  return text;
}

/**
 * 生平格式化 getRoleSpInfo(t) 数值面：
 * 按原文逐类查表取 name 后填模板；查不到行用「佚名之物」兜底不抛错。
 * 返回文案数组（不含自身姓名，模板只拼年龄与余参，与原文一致）。
 */
export function formatLifeRecords(data: SaveData, config: GameConfig, roleId: number): string[] {
  const raw = data.roleInfo4?.roleSp?.[String(roleId)] ?? "";
  if (!raw) return [];
  const out: string[] = [];
  const parts = raw.split("|").filter((s) => s.length > 0);
  for (const seg of parts) {
    const text = formatLifeRecordCells(data, config, roleId, seg.split("-"));
    if (text) out.push(text);
  }
  return out;
}

/** 生平原始段列表（工具/调试）：按 | 切分返回每段参数数组。 */
export function parseLifeRecords(data: SaveData, roleId: number): string[][] {
  const raw = data.roleInfo4?.roleSp?.[String(roleId)] ?? "";
  if (!raw) return [];
  return raw.split("|").filter((s) => s.length > 0).map((s) => s.split("-"));
}

// ===================== 称谓查询 =====================

export interface RelationQuery {
  /** 主体 A 称呼 B 为（B 相对 A 的称谓）。 */
  titleOfB: string;
  /** B 视角下 A 的称谓（own_title）。 */
  titleOfAFromB: string;
  /** 配偶侧称谓（peiou_title）。 */
  spouseTitle: string;
  relationId: number;
  /** 实际走过的血缘链性别序列（祖辈起）：如 [父系, 子]。仅调试/展示。 */
  chainSexes: number[];
}

/**
 * 血缘上溯：target 沿 parent1/parent2 上溯到 ancestor，返回自 ancestor 起、
 * 沿下行方向到 target 的性别链（含 ancestor 自身性别在首）。
 * 口径：每步取父方（parent1）为上行父系、母方（parent2）为母系，与表 two_sex..nine_sex
 * 的「自二代起逐代性别」编码对应。定不出血缘返回 null。
 * 说明：原作后辈称谓窗未定位到独立查询函数（仅表存在），此处按表编码复刻血缘链匹配，
 * 代码注释中如实标注；姻亲（非血脉配偶）不走血缘链，走配偶/姻亲称谓。
 */
export function bloodlineChain(data: SaveData, ancestorId: number, targetId: number): number[] | null {
  if (ancestorId === targetId) {
    const self = getRole1(data, targetId);
    return self ? [num(self.sex)] : null;
  }
  // 深度优先上溯：从 target 沿 parent1/parent2 找 ancestor，
  // 得到上行路径 [target, …, ancestor] 后反转为下行链 [ancestor, …, target]。
  const upPath = (fromId: number, seen: Set<number>): number[] | null => {
    if (fromId === ancestorId) return [fromId];
    const row = getRole1(data, fromId);
    if (!row) return null;
    for (const pid of [num(row.parent1), num(row.parent2)]) {
      if (!pid || seen.has(pid)) continue;
      seen.add(pid);
      const sub = upPath(pid, seen);
      if (sub) return [fromId, ...sub];
    }
    return null;
  };
  const up = upPath(targetId, new Set<number>([targetId]));
  if (!up) return null;
  const down = [...up].reverse();
  return down.map((id) => {
    const r = getRole1(data, id);
    return r ? num(r.sex) : 1;
  });
}

/**
 * 由血缘链查 lz_relation 行。表编码（以 1001 儿/1003 孙/1007 曾孙/1015 玄孙逐行核）：
 * later_sex 为后辈本身性别；two_sex..nine_sex 为祖辈与后辈之间的中间代性别
 * （two=距祖辈第 1 代、three=第 2 代…），未用格为 0。
 * 直系子女（链长 2）无中间代，诸格皆 0；孙辈（链长 3）仅 two_sex 非 0。
 * 链长超过表深时回落最长前缀匹配行（仍返回最接近称谓，不抛错）。
 */
export function relationRowForChain(config: GameConfig, chainSexes: number[]): Record<string, unknown> | undefined {
  const rows = tableRows(config, "lz_relation");
  const laterSex = chainSexes[chainSexes.length - 1] ?? 1;
  const len = chainSexes.length;
  const mid = (ix: number): number => (len > ix + 1 ? (chainSexes[ix] ?? 0) : 0);
  const want: Record<string, number> = {
    two_sex: mid(1),
    three_sex: mid(2),
    four_sex: mid(3),
    five_sex: mid(4),
    six_sex: mid(5),
    seven_sex: mid(6),
    eight_sex: mid(7),
    nine_sex: mid(8),
  };
  const hit = rows.find((r) => {
    if (num(r.later_sex) !== laterSex) return false;
    for (const k of Object.keys(want)) {
      if (num(r[k]) !== want[k]) return false;
    }
    return true;
  });
  if (hit) return hit;
  // 越深链回落：按 ancestoId 链最长前缀匹配（表 ancestoId 指向上一代行）。
  let best: Record<string, unknown> | undefined;
  let bestDepth = -1;
  for (const r of rows) {
    if (num(r.later_sex) !== laterSex) continue;
    let depth = 0;
    const fields = ["two_sex", "three_sex", "four_sex", "five_sex", "six_sex", "seven_sex", "eight_sex", "nine_sex"];
    for (let i = 0; i < fields.length; i++) {
      if (num(r[fields[i] as string]) === (want[fields[i] as string] ?? 0)) depth++;
      else break;
    }
    if (depth > bestDepth) {
      bestDepth = depth;
      best = r;
    }
  }
  return best;
}

/**
 * 亲属称谓查询（lz_relation / lz_po_relation）：
 * - 同一人：返回「自己」；
 * - 血缘（ancestor 为 target 的祖辈）：titleOfB=后辈对祖辈应称的 later_title 链结果……
 *   统一口径：queryRelation(viewer=A 对 target=B) 返回 B 相对 A 的称谓（titleOfB）
 *   与 A 相对 B 的称谓（titleOfAFromB，own_title 按 B 性别分男女）。
 * - 配偶：走 lz_po_relation 相公/娘子 + 对方 peiou_title；
 * - 非血缘非配偶：返回「族人」兜底。
 */
export function queryRelation(data: SaveData, config: GameConfig, viewerId: number, targetId: number): RelationQuery {
  const viewer = getRole1(data, viewerId);
  const target = getRole1(data, targetId);
  if (!viewer || !target) {
    return { titleOfB: "族人", titleOfAFromB: "", spouseTitle: "", relationId: 0, chainSexes: [] };
  }
  if (viewerId === targetId) {
    return { titleOfB: "自己", titleOfAFromB: "自己", spouseTitle: "", relationId: 0, chainSexes: [num(viewer.sex)] };
  }
  const poRows = tableRows(config, "lz_po_relation");
  const poHit = poRows.find((r) => num(r.sex) === num(target.sex));
  const spouseTitle = num(viewer.peiou) === targetId || num(target.peiou) === viewerId ? (poHit ? str(poHit.name) : "配偶") : "";
  // B 是 A 的后辈（血缘链 A→B）
  const downChain = bloodlineChain(data, viewerId, targetId);
  if (downChain && downChain.length >= 2) {
    const row = relationRowForChain(config, downChain);
    if (row) {
      const own = num(target.sex) === 2 ? str(row.own_title_woman) : str(row.own_title_man);
      return {
        titleOfB: str(row.later_title),
        titleOfAFromB: own,
        spouseTitle,
        relationId: num(row.id),
        chainSexes: downChain,
      };
    }
  }
  // B 是 A 的祖辈（血缘链 B→A，交换看 own_title）
  const upChain = bloodlineChain(data, targetId, viewerId);
  if (upChain && upChain.length >= 2) {
    const row = relationRowForChain(config, upChain);
    if (row) {
      // titleOfB（祖辈）按祖辈性别选 own_title_man/woman；titleOfAFromB 为后辈的 later_title
      const titleOfB = num(target.sex) === 2 ? str(row.own_title_woman) : str(row.own_title_man);
      return {
        titleOfB,
        titleOfAFromB: str(row.later_title),
        spouseTitle,
        relationId: num(row.id),
        chainSexes: upChain,
      };
    }
  }
  if (spouseTitle) {
    return { titleOfB: spouseTitle, titleOfAFromB: "", spouseTitle, relationId: 0, chainSexes: [] };
  }
  return { titleOfB: "族人", titleOfAFromB: "", spouseTitle: "", relationId: 0, chainSexes: [] };
}

/** 具名查表帮手（供窗口展示境界/灵根/印记/功法等配置行）。 */
export function rosterRow(config: GameConfig, table: string, id: number): Record<string, unknown> | undefined {
  return tableRow(config, table, id);
}

export type { ConfigRow };
