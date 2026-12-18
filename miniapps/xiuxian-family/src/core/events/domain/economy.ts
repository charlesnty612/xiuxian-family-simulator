/**
 * 经营线领域事件（P1 第二批）：type 2 产业、type 5 图腾守护、type 8 奇物、type 11 奇物商人。
 * 按 P1-第二批接口与边界 第3节导出统一形状 domain{line, handlers, appliers}；框架扩展任务的
 * registerDomainEvents 落地后由其统一登记，本文件不改冻结的 events 框架文件。
 *
 * 判定口径复刻原作 SJHomeTufa（dealChanye / tuengEvent / attainQiwu / qiwuShangren）：
 * - 概率三门槛走 lz_event_rate 万分率（先掷 1..10000，再判 rate→总月数→图腾等级，与 helpers.passGate 同口径）；
 * - 候选 = findFamilyNoBaby；事件行先按 last_lv 过滤，再按成员 age/jinjie 二次过滤；
 * - 选择型只产包不写盘，applier 落盘；kind16 拔高修为选一人给月修（无付费），kind18 选一人祛疾。
 * 数值走 settlement 既有函数（checkUpExp/upJingjie/addRoleInfoOne/applyRolePage/initGoldAdd/addConst/useConst）
 * 与本线 propStore.addProp（奇物进库房口径）；表值一律对表读取，不手抄、不整段照搬原文文案。
 *
 * 表登记现状：lz_estate_event/lz_guard_event/lz_prop_get/lz_trader/lz_trade 尚未注册进冻结的
 * configRuntime，本文件优先走 deps.config，分组为空时兜底读同一生成表 JSON（见回传集成清单）。
 */
import { parseNeed } from "../../configRuntime.js";
import {
  addConst, addLifeRecord, addRoleInfoOne, applyRolePage, changeRoleExpGet, checkConst, checkConstAll, checkUpExp,
  findFamilyNoBaby, getRole1, initGoldAdd, randDistinct, randInt, randInt1, upJingjie, useConstAll,
} from "../../settlement.js";
import type { RoleInfo1Row, SaveData } from "../../types.js";
import { ensureEstateRow } from "../../estate.js";
import { estateGuaranteeMonth } from "../../balance.js";
import { addProp } from "../../propStore.js";
import { addImpetus } from "../../prestige.js";
import type { ApplyEventResult, DomainApplier, EventContext, EventHandler, EventOption, EventPacket, EventPayload, EventResourceCost } from "../types.js";
import lzEstateEventJson from "../../../data/generated/tables/lz_estate_event.json";
import lzGuardEventJson from "../../../data/generated/tables/lz_guard_event.json";
import lzPropGetJson from "../../../data/generated/tables/lz_prop_get.json";
import lzTraderJson from "../../../data/generated/tables/lz_trader.json";
import lzTradeJson from "../../../data/generated/tables/lz_trade.json";
import lzPropJson from "../../../data/generated/tables/lz_prop.json";
import { RESOURCE_LABELS } from "../../resourceLabels.js";

/** 领域结算器形状由 ../types.js 统一导出（DomainApplier）；本地不再重复定义。 */
export type { DomainApplier };

type Row = Record<string, unknown> & { id: number };

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function strOf(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function intArr(v: unknown): number[] {
  if (v === undefined || v === null || v === 0 || v === "0") return [];
  if (typeof v === "number") return [v];
  if (typeof v === "string") return v.split("|").map((s) => parseInt(s, 10)).filter((n) => Number.isFinite(n));
  return [];
}
function pairOfNeed(v: unknown): [number, number] | null {
  const p = parseNeed(v);
  if (p.length >= 2) return [p[0] ?? 0, p[1] ?? 0];
  return null;
}
/**
 * 资源类型 → 显示名：直接取壳层资源条的单点表（原作 XXSJSonStr.xxGoldStrgt：
 * 1 灵石 2 仙晶 3 推演点 4 神源 5 黑曜宝玉）。此前本文件写死「1 金币 / 5 大阵宝玉」，
 * 与产业窗、资源条的「灵石 / 黑曜宝玉」不一致（同一类型两个名字）。
 */
export const COST_LABEL: Record<number, string> = RESOURCE_LABELS;
function costArr(v: unknown): EventResourceCost[] {
  const p = pairOfNeed(v);
  if (!p || p[0] === 0) return [];
  return [{ type: p[0], amount: p[1], label: COST_LABEL[p[0]] ?? ("资源" + p[0]) }];
}
function roleName(data: SaveData, id: number): string {
  const r = getRole1(data, id);
  return r ? ((r.xing ?? "") + (r.ming ?? "")) || ("#" + id) : ("#" + id);
}
function totalMonths(ctx: EventContext): number {
  const d = ctx.date;
  const year = d?.year ?? ctx.data.base.year ?? 1;
  const month = d?.month ?? ctx.data.base.month ?? 1;
  return 12 * (Math.max(1, year) - 1) + Math.max(1, month);
}

/** 三门槛（与 helpers.passGate 同口径）：先掷 1..10000 再判 rate/总月数/图腾等级。 */
function passGate(ctx: EventContext, rateId: number): boolean {
  const cfg = ctx.deps.config;
  const row = cfg.row("lz_event_rate", rateId) as Row | undefined;
  if (!row) return false;
  const roll = randInt1(ctx.deps.rng, 1, 10000);
  if (roll > numOf(row.rate)) return false;
  if (totalMonths(ctx) < numOf(row.num)) return false;
  if (numOf(ctx.data.jzttInfo.lv) < numOf(row.guard_lv)) return false;
  return true;
}

const FALLBACK: Record<string, Row[]> = {
  lz_estate_event: (lzEstateEventJson as unknown as { rows: Row[] }).rows,
  lz_guard_event: (lzGuardEventJson as unknown as { rows: Row[] }).rows,
  lz_prop_get: (lzPropGetJson as unknown as { rows: Row[] }).rows,
  lz_trader: (lzTraderJson as unknown as { rows: Row[] }).rows,
  lz_trade: (lzTradeJson as unknown as { rows: Row[] }).rows,
  lz_prop: (lzPropJson as unknown as { rows: Row[] }).rows,
  lz_body: [],
};

function tableRowsOf(ctx: EventContext, table: string): Row[] {
  const fromCfg = ctx.deps.config.rows(table) as Row[];
  if (fromCfg && fromCfg.length > 0) return fromCfg;
  return FALLBACK[table] ?? [];
}
function tableRowOf(ctx: EventContext, table: string, id: number): Row | undefined {
  const fromCfg = ctx.deps.config.row(table, id) as Row | undefined;
  if (fromCfg) return fromCfg;
  return tableRowsOf(ctx, table).find((r) => r.id === id);
}
function tableGroupOf(ctx: EventContext, table: string, key: string | number, field: string): Row[] {
  const fromCfg = ctx.deps.config.group(table, key, field) as Row[];
  if (fromCfg && fromCfg.length > 0) return fromCfg;
  return tableRowsOf(ctx, table).filter((r) => String(r[field]) === String(key));
}

function realmRow(ctx: EventContext, jinjie: number): Row | undefined {
  return ctx.deps.config.row("lz_realm", jinjie) as Row | undefined;
}
function bodyRow(ctx: EventContext, bodyId: number): Row | undefined {
  const fromCfg = ctx.deps.config.row("lz_body", bodyId) as Row | undefined;
  if (fromCfg) return fromCfg;
  return tableRowsOf(ctx, "lz_body").find((r) => r.id === bodyId);
}
function bodyLevelRows(ctx: EventContext, lv: number): Row[] {
  const fromCfg = (ctx.deps.config.rows("lz_body") as Row[]).filter((r) => numOf(r.lv) === lv);
  if (fromCfg.length > 0) return fromCfg;
  return tableRowsOf(ctx, "lz_body").filter((r) => numOf(r.lv) === lv);
}

function pickOne<T>(rng: EventContext["deps"]["rng"], arr: readonly T[]): T | undefined {
  if (arr.length === 0) return undefined;
  return arr[randInt(rng, 0, arr.length - 1)];
}
function pickDistinct<T>(rng: EventContext["deps"]["rng"], arr: readonly T[], n: number): T[] {
  if (arr.length === 0 || n <= 0) return [];
  const k = Math.min(n, arr.length);
  return randDistinct(rng, 0, arr.length - 1, k).map((ix) => arr[ix]).filter((v): v is T => v !== undefined);
}

function payCosts(data: SaveData, costs: EventResourceCost[] | undefined): boolean {
  if (!costs) return true;
  return useConstAll(data, costs.map((c) => [c.type, c.amount] as [number, number]));
}
function afford(data: SaveData, costs: EventResourceCost[]): boolean {
  return checkConstAll(data, costs.map((c) => [c.type, c.amount] as [number, number]));
}
function clonePacket(p: EventPacket): EventPacket {
  return { ...p, payload: p.payload ? { ...p.payload, options: [...p.payload.options] } : p.payload };
}
function fail(ctx: EventContext, packet: EventPacket, text: string): ApplyEventResult & { next?: boolean } {
  void ctx;
  return { ok: false, text, packet: clonePacket(packet) };
}
function optOf(packet: EventPacket, optionId: string) {
  return packet.payload?.options.find((o) => o.id === optionId);
}

// ============================ type 2 产业 ============================

interface EstateEventRow extends Row {
  kind: number; last_lv: number; last_age: number; last_realm: number;
  event: string; choice1: unknown; choice2: unknown;
  need1: unknown; need2: unknown; rate1: number; rate2: number;
  answer1_s: unknown; answer1_f: unknown; answer2_s: unknown; answer2_f: unknown;
  award1_s: unknown; award1_f: unknown; award2_s: unknown; award2_f: unknown;
}

interface EstateAwardSpec { type: number; estateId: number; addCount: number; impetus: number; parts: number[] }

/**
 * 产业名文案（原作 xxgtStrGradeRich(name, grade) 的可读面）：
 * 原文把 lz_estate.name 套进 `<color=%s>%s</color>`，颜色取 gtGradeCol(grade)——**可见文字仍是纯名**，
 * 品阶只体现在颜色上。本工程的赛事文案是纯文本（body/text 里渲染成字符串），没有富文本色彩位，
 * 故按本仓既有品阶展示约定补成「名称（品阶 N）」（同 EstateWindow/KuFangWindow/TotemWindow 写法），
 * 属于「原作颜色信息 → 文本面」的本地兜底，不是原文措辞；数值与名字本身仍严格取表。
 */
function estateNameText(row: Row): string {
  const name = strOf(row.name);
  const grade = numOf(row.grade);
  return grade > 0 ? name + "（品阶 " + grade + "）" : name;
}

/** 产业奖励串解析（原作 WTufashijian5 口径）：成功串长6为 [3,estateId,count,6,0,impetus?]，type2 为资源直发。 */
function parseEstateAward(v: unknown): EstateAwardSpec | null {
  if (v === undefined || v === null || v === 0 || v === "0") return null;
  const p = intArr(v);
  if (p.length === 0) return null;
  return { type: p[0] ?? 0, estateId: p[1] ?? 0, addCount: p[2] ?? 0, impetus: p.length >= 6 ? (p[5] ?? 0) : 0, parts: p };
}

/** kind 2..8 对应的主产业 id（lz_estate 101..107）。 */
const ESTATE_ID_BY_KIND: Record<number, number> = { 2: 101, 3: 102, 4: 103, 5: 104, 6: 105, 7: 106, 8: 107 };

/** 该产业是否已建成（count > 0 即为已获得场所）。 */
function estateOwned(data: SaveData, estateId: number): boolean {
  const row = data.chanyInfo.objs[String(estateId)];
  return !!row && numOf(row.count) > 0;
}

/** 该行是否存在能成功获得目标产业的选项（用于保底解锁时排除死路行）。 */
function hasUnlockChoice(row: EstateEventRow, targetEstateId: number): boolean {
  for (const answer of [1, 2] as const) {
    const choice = answer === 1 ? row.choice1 : row.choice2;
    if (choice === undefined || choice === null || choice === 0 || choice === "0") continue;
    const rate = answer === 1 ? numOf(row.rate1) : numOf(row.rate2);
    if (rate <= 0) continue;
    const award = parseEstateAward(answer === 1 ? row.award1_s : row.award2_s);
    if (award && award.type === 3 && award.estateId === targetEstateId) return true;
  }
  return false;
}

/** 该行是否存在当前资源付得起、且能获得目标产业的选项（保底优先选，避免弹出全禁用死路）。 */
function hasAffordableUnlockChoice(row: EstateEventRow, targetEstateId: number, data: SaveData): boolean {
  for (const answer of [1, 2] as const) {
    const choice = answer === 1 ? row.choice1 : row.choice2;
    if (choice === undefined || choice === null || choice === 0 || choice === "0") continue;
    const rate = answer === 1 ? numOf(row.rate1) : numOf(row.rate2);
    if (rate <= 0) continue;
    const award = parseEstateAward(answer === 1 ? row.award1_s : row.award2_s);
    if (!award || award.type !== 3 || award.estateId !== targetEstateId) continue;
    if (afford(data, costArr(answer === 1 ? row.need1 : row.need2))) return true;
  }
  return false;
}

/**
 * 产业事件处理器（原作 dealChanye）：按 kind 2..8 依次（对应 rate 502..508）掷门槛，
 * 命中后按 last_lv 过滤行组再按成员二次过滤选行，不写盘。
 * kind=2 加窗口强制口径属引导面，本线不复刻。
 */
export const estateEventHandler: EventHandler = (ctx) => {
  const data = ctx.data;
  const totalMonthsNow = totalMonths(ctx);
  for (let kind = 2; kind <= 8; kind++) {
    const rateId = kind + 500;
    const group = tableGroupOf(ctx, "lz_estate_event", kind, "kind") as unknown as EstateEventRow[];
    const targetEstateId = ESTATE_ID_BY_KIND[kind] ?? 0;
    // 平衡层保底：到月仍未建成的产业，下一次概率链日必出一次该 kind 的产业机缘。
    // 保底只作用于「首次获得」：忽略评价阶与成员年龄/境界门槛，选项也只保留真正能拿到该产业的档位；
    // 建成后恢复原作口径（三门槛 + last_lv ≤ 评价阶 + 年龄/境界筛选），继续随机获得更多场所。
    const guaranteeMonth = estateGuaranteeMonth(kind);
    const forced = guaranteeMonth > 0
      && totalMonthsNow >= guaranteeMonth
      && targetEstateId > 0
      && !estateOwned(data, targetEstateId);
    if (!forced && !passGate(ctx, rateId)) continue;
    let rows: EstateEventRow[];
    let target: SaveData["roleInfo1"]["objs"][string] | undefined;
    let fit: EstateEventRow[];
    if (forced) {
      const unlockRows = group.filter((r) => hasUnlockChoice(r, targetEstateId));
      if (unlockRows.length === 0) continue;
      const affordableRows = unlockRows.filter((r) => hasAffordableUnlockChoice(r, targetEstateId, data));
      rows = affordableRows.length > 0 ? affordableRows : unlockRows;
      const pool = findFamilyNoBaby(data);
      if (pool.length === 0) continue;
      target = pickOne(ctx.deps.rng, pool);
      if (!target) continue;
      fit = rows;
    } else {
      rows = group.filter((r) => numOf(r.last_lv) <= numOf(data.shijiaInfo.titId));
      if (rows.length === 0) continue;
      const minAge = Math.min(...rows.map((r) => numOf(r.last_age)));
      const minRealm = Math.min(...rows.map((r) => numOf(r.last_realm)));
      const pool = findFamilyNoBaby(data).filter((r) => minAge <= r.age && minRealm <= r.jinjie);
      if (pool.length === 0) continue;
      const picked = pickOne(ctx.deps.rng, pool);
      if (!picked) continue;
      target = picked;
      fit = rows.filter((r) => numOf(r.last_age) <= picked.age && numOf(r.last_realm) <= picked.jinjie);
      if (fit.length === 0) continue;
    }
    if (!target) continue;
    const row = fit[randInt(ctx.deps.rng, 0, fit.length - 1)] as EstateEventRow;
    if (!row) continue;
    const makeOption = (answer: 1 | 2, choice: unknown, need: unknown) => {
      const rate = answer === 1 ? numOf(row.rate1) : numOf(row.rate2);
      const costs = costArr(need);
      const okAfford = afford(data, costs);
      return {
        id: `estate:${answer}`,
        label: strOf(choice) || (answer === 1 ? "着手办理" : "另作打算"),
        cost: costs,
        rewardPreview: `成功率约 ${rate}%`,
        disabled: !okAfford,
        disabledReason: okAfford ? undefined : "资源不足",
        applySpec: { eventId: row.id, kind, answer, rate },
      };
    };
    let options: EventPayload["options"];
    if (forced) {
      options = [];
      for (const answer of [1, 2] as const) {
        const choice = answer === 1 ? row.choice1 : row.choice2;
        if (choice === undefined || choice === null || choice === 0 || choice === "0") continue;
        const rate = answer === 1 ? numOf(row.rate1) : numOf(row.rate2);
        if (rate <= 0) continue;
        const award = parseEstateAward(answer === 1 ? row.award1_s : row.award2_s);
        if (!award || award.type !== 3 || award.estateId !== targetEstateId) continue;
        options.push(makeOption(answer, choice, answer === 1 ? row.need1 : row.need2));
      }
    } else {
      options = [makeOption(1, row.choice1, row.need1)];
      if (row.choice2 !== undefined && row.choice2 !== null && row.choice2 !== 0 && row.choice2 !== "0") {
        options.push(makeOption(2, row.choice2, row.need2));
      }
    }
    if (options.length === 0) continue;
    const rateRow = ctx.deps.config.row("lz_event_rate", rateId) as Row | undefined;
    const payload: EventPayload = {
      title: strOf(rateRow?.name) || "产业机缘",
      body: strOf(row.event).replace(/xxx/g, roleName(data, target.id)),
      requiresPlayerChoice: true,
      options,
      successText: "产业机缘落定。",
      failureText: "此事未成，些许挫折。",
      details: { targetId: target.id, estateKind: kind, eventId: row.id, title: strOf(row.title), guaranteed: forced },
    };
    return { type: 2, kind, roleIds: [target.id], payload };
  }
  return null;
};

/** 产业结算（WTufashijian5）：掷 1..100 对 rate；成功按 award 给场所/资源，失败按 award_f（9 暗疾/2 资源/3 场所）。 */
export const estateApplier: DomainApplier = (ctx, packet, optionId) => {
  const opt = optOf(packet, optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = (opt.applySpec ?? {}) as { eventId?: number; kind?: number; answer?: number; rate?: number };
  const row = tableRowOf(ctx, "lz_estate_event", numOf(spec.eventId)) as unknown as EstateEventRow | undefined;
  const targetId = numOf((packet.payload?.details?.targetId as number | undefined) ?? packet.roleIds?.[0]);
  const target = getRole1(ctx.data, targetId);
  if (!row || !target) return fail(ctx, packet, "产业事件对象不可用。");
  if (!payCosts(ctx.data, opt.cost)) return fail(ctx, packet, "资源不足，无法办理。");
  const answer = numOf(spec.answer) === 2 ? 2 : 1;
  const rate = numOf(spec.rate);
  const roll = randInt1(ctx.deps.rng, 1, 100);
  const success = roll <= rate;
  const awardRaw = success
    ? (answer === 1 ? row.award1_s : row.award2_s)
    : (answer === 1 ? row.award1_f : row.award2_f);
  const lines: string[] = [];
  if (success) {
    const award = parseEstateAward(awardRaw);
    if (award) {
      if (award.type === 3 && award.estateId > 0) {
        const erow = ensureEstateRow(ctx.data, ctx.deps as never, award.estateId);
        erow.count = numOf(erow.count) + award.addCount;
        addLifeRecord(ctx.data, target.id, [4, target.age, award.addCount, award.estateId]);
        initGoldAdd(ctx.data, ctx.deps as never);
        const est = ctx.deps.config.row("lz_estate", award.estateId) as Row | undefined;
        lines.push(`获得${strOf(est?.name) || ("产业#" + award.estateId)} +${award.addCount} 处`);
      } else if (award.type === 1 || award.type === 2 || award.type === 4 || award.type === 5) {
        addConst(ctx.data, [award.type, award.addCount]);
        lines.push(`资源 +${award.addCount}`);
      }
      if (award.parts.length >= 4 && award.parts[3] === 6 && award.impetus > 0) {
        addImpetus(ctx.data, award.impetus);
        lines.push(`声势 +${award.impetus}`);
      }
    }
  } else {
    const award = parseEstateAward(awardRaw);
    if (award) {
      if (award.type === 9) {
        target.anji = numOf(target.anji) + award.addCount;
        lines.push(`暗疾 +${award.addCount}`);
      } else if (award.type === 1 || award.type === 2 || award.type === 4 || award.type === 5) {
        addConst(ctx.data, [award.type, award.addCount]);
        lines.push(`资源 +${award.addCount}`);
      } else if (award.type === 3 && award.estateId > 0) {
        // 原作 WTufashijian5 失败侧（else 分支）按 award{answer}_f[0] 分三支：
        //   9==n[0] → e.anji += n[2]（暗疾）；
        //   2==n[0] → addConst([2, n[2]])（资源）；
        //   3==n[0] → createNewObj2("chanyInfo", n[1]).count += n[2]（场所 +n[2]，不写生平）。
        // 三支都不调 initGoldAdd：原文的 b.initGoldAdd() 只出现在成功分支末尾一次，
        // 所以失败档拿到场所也不会重算月收入。旧实现多调了一次，与原文不一致，此处去掉。
        // 说明：本实现对失败侧的类型判断比原文宽（含 1/4/5），真表 lz_estate_event 77 行的
        // award*_f 只出现 9/2/3，故当前无可观测分歧；见 CORRECTIONS-2026-12-12.md。
        const erow = ensureEstateRow(ctx.data, ctx.deps as never, award.estateId);
        erow.count = numOf(erow.count) + award.addCount;
        lines.push(`仍获得产业 +${award.addCount} 处`);
      }
    }
  }
  const answerText = strOf(success ? (answer === 1 ? row.answer1_s : row.answer2_s) : (answer === 1 ? row.answer1_f : row.answer2_f));
  const awardForText = parseEstateAward(awardRaw);
  const textEstate = awardForText && awardForText.estateId > 0 ? ctx.deps.config.row("lz_estate", awardForText.estateId) as Row | undefined : undefined;
  const textName = textEstate ? estateNameText(textEstate) : "";
  const textUnit = textEstate ? strOf(textEstate.unit) : "";
  const textCount = awardForText ? awardForText.addCount : 0;
  const body = answerText
    ? answerText.replace(/xxx/g, roleName(ctx.data, target.id)).replace(/yyy/g, String(textCount)).replace(/k/g, textUnit).replace(/zzz/g, textName)
    : (success ? "办理顺利。" : "办理未成。");
  const text = (success ? "成功：" : "未成：") + body + (lines.length > 0 ? "（" + lines.join("；") + "）" : "");
  return { ok: true, text, packet: clonePacket(packet) };
};

// ============================ type 5 图腾守护 ============================

interface GuardEventRow extends Row {
  type: number; last_age: number; last_realm: number; sof: number; title: string; event: string; emote: number;
}

const GUARD_KINDS = [12, 13, 14] as const;

function guardLvRow(ctx: EventContext): Row | undefined {
  const jz = ctx.data.jzttInfo;
  const group = ctx.deps.config.group("lz_guard_lv", numOf(jz.id), "guard_id") as Row[];
  const rows = group.length > 0 ? group : tableRowsOf(ctx, "lz_guard_lv");
  const sorted = [...rows].filter((r) => numOf(r.guard_id) === numOf(jz.id)).sort((a, b) => numOf(a.lv) - numOf(b.lv));
  return sorted[Math.max(0, numOf(jz.lv) - 1)];
}
function guardNum1(ctx: EventContext): number {
  const row = guardLvRow(ctx);
  return row ? numOf(row.num1) : 1;
}
function guardNum2(ctx: EventContext): number {
  const row = guardLvRow(ctx);
  return row ? numOf(row.num2) : 2;
}

function guardTargetFor(ctx: EventContext, kindRowType: number): { target: RoleInfo1Row; row: GuardEventRow } | null {
  const group = tableGroupOf(ctx, "lz_guard_event", kindRowType, "type") as unknown as GuardEventRow[];
  if (group.length === 0) return null;
  const minAge = Math.min(...group.map((r) => numOf(r.last_age)));
  const minRealm = Math.min(...group.map((r) => numOf(r.last_realm)));
  const pool = findFamilyNoBaby(ctx.data).filter((r) => minAge <= r.age && minRealm <= r.jinjie);
  const target = pickOne(ctx.deps.rng, pool);
  if (!target) return null;
  const fit = group.filter((r) => numOf(r.last_age) <= target.age && numOf(r.last_realm) <= target.jinjie);
  if (fit.length === 0) return null;
  const row = fit[randInt(ctx.deps.rng, 0, fit.length - 1)] as GuardEventRow;
  return { target, row };
}

function pairFromRealm(realm: Row, field: string): [number, number] {
  const raw = String(realm[field] ?? "0|0");
  const parts = raw.split("|").map((s) => parseInt(s, 10));
  return [parts[0] ?? 0, parts[1] ?? parts[0] ?? 0];
}

/** 预计增量（WTufashijian15 预览口径：type1 天资区间、type2 修为定额、type3 四维定额）。 */
function guardPreview(ctx: EventContext, target: RoleInfo1Row, row: GuardEventRow, xishu: number): { gains: Array<{ key: string; attr: string; num: number }> } {
  const realm = realmRow(ctx, target.jinjie);
  const gains: Array<{ key: string; attr: string; num: number }> = [];
  if (!realm) return { gains };
  if (row.type === 1) {
    const pair = row.sof === 1 ? pairFromRealm(realm, "s_flair") : pairFromRealm(realm, "f_flair");
    const n = randInt(ctx.deps.rng, pair[0], pair[1]) * xishu;
    gains.push({ key: "flair", attr: "tianz", num: n });
  } else if (row.type === 2) {
    const n = (row.sof === 1 ? numOf(realm.s_exp) : numOf(realm.f_exp)) * xishu;
    gains.push({ key: "exp", attr: "exp", num: n });
  } else if (row.type === 3) {
    const keys = ["att", "hp", "def", "speed"] as const;
    const fields = row.sof === 1 ? ["s_att", "s_hp", "s_def", "s_speed"] : ["f_att", "f_hp", "f_def", "f_speed"];
    const idxs = pickDistinct(ctx.deps.rng, [0, 1, 2, 3], randInt(ctx.deps.rng, 1, 3));
    for (const ix of idxs) {
      const k = keys[ix] as string;
      gains.push({ key: k, attr: k, num: numOf(realm[fields[ix] as string]) * xishu });
    }
  }
  return { gains };
}

/**
 * 图腾守护处理器（原作 tuengEvent）：kind12/13/14 按顺序掷 512/513/514 门槛；
 * kind16/17/18 在前三类未命中后依次掷 516/517/518。kind15 原作不可达，不实现。
 */
export const totemGuardHandler: EventHandler = (ctx) => {
  const data = ctx.data;
  for (const kind of GUARD_KINDS) {
    const rateId = kind + 500;
    if (!passGate(ctx, rateId)) continue;
    const got = guardTargetFor(ctx, kind - 11);
    if (!got) continue;
    const { target, row } = got;
    const baseGains = guardPreview(ctx, target, row, 1).gains;
    const scaled = (xs: number) => baseGains.map((g) => ({ ...g, num: g.num * xs }));
    const preview = { gains: scaled(1) };
    const preview5 = { gains: scaled(5) };
    const tname = roleName(data, target.id);
    const payload: EventPayload = {
      title: strOf(row.title) || "图腾守护",
      body: strOf(row.event).replace(/xxx/g, tname),
      requiresPlayerChoice: true,
      options: [
        { id: "guard:normal", label: "接受守护之力", detail: preview.gains.map((g) => `${g.key} +${g.num}`).join("；"), rewardPreview: preview.gains.map((g) => `${g.key} +${g.num}`).join("；"), applySpec: { kind, xishu: 1, targetId: target.id, guardEventId: row.id, gains: preview.gains } },
        { id: "guard:pay5", label: "耗神源参悟（五倍）", cost: [{ type: 4, amount: 5, label: "神源" }], detail: preview5.gains.map((g) => `${g.key} +${g.num}`).join("；"), rewardPreview: preview5.gains.map((g) => `${g.key} +${g.num}`).join("；"), disabled: !checkConst(data, [4, 5]), disabledReason: checkConst(data, [4, 5]) ? undefined : "神源不足", applySpec: { kind, xishu: 5, targetId: target.id, guardEventId: row.id, gains: preview5.gains } },
      ],
      successText: "图腾之力已灌注。",
      failureText: "无功而返。",
      details: { targetId: target.id, guardEventId: row.id, kind },
    };
    return { type: 5, kind, roleIds: [target.id], payload };
  }
  if (passGate(ctx, 516)) {
    const pool = findFamilyNoBaby(data).filter((r) => numOf(r.jinjie) <= 77 && numOf(r.jinjie) >= 1);
    if (pool.length >= 3) {
      const n = Math.min(pool.length >= 5 ? 5 : pool.length === 4 ? 4 : 3, pool.length);
      const cnt = randInt(ctx.deps.rng, 3, n);
      const chosen = pickDistinct(ctx.deps.rng, pool, cnt);
      const num1 = guardNum1(ctx);
      const num2 = guardNum2(ctx);
      const gains = chosen.map((m) => ({ id: m.id, num: randInt(ctx.deps.rng, 3 * num1, 3 * num2) }));
      const options: EventPayload["options"] = gains.map((g) => ({
        id: `guard16:${g.id}`,
        label: `助 ${roleName(data, g.id)} 修为`,
        detail: `修为次数 +${g.num}`,
        rewardPreview: `修为 +${g.num} 次月修`,
        applySpec: { kind: 16, targetId: g.id, num: g.num },
      }));
      const payload: EventPayload = {
        title: "拔高修为",
        body: "图腾垂青几位族人，可选一人灌注修为。",
        requiresPlayerChoice: true,
        options,
        successText: "修为灌注完成。",
        failureText: "灌注未成。",
        details: { chosenIds: chosen.map((m) => m.id), gains },
      };
      return { type: 5, kind: 16, roleIds: chosen.map((m) => m.id), payload };
    }
  }
  if (passGate(ctx, 517)) {
    const pool = findFamilyNoBaby(data).filter((r) => numOf(r.jinjie) >= 1 && numOf(r.body) <= 10);
    const target = pickOne(ctx.deps.rng, pool);
    if (target) {
      const cur = bodyRow(ctx, numOf(target.body));
      const plus2rows = bodyLevelRows(ctx, numOf(cur?.lv) + 2);
      const plus1rows = bodyLevelRows(ctx, numOf(cur?.lv) + 1);
      const plus2 = pickOne(ctx.deps.rng, plus2rows);
      const plus1 = pickOne(ctx.deps.rng, plus1rows);
      const options: EventPayload["options"] = [];
      if (plus2) options.push({ id: "guard17:plus2", label: `灵根大进（${strOf(plus2.name)}）`, detail: "原作图腾守护视频档，本线直接选择", rewardPreview: strOf(plus2.name), applySpec: { kind: 17, targetId: target.id, toBodyId: numOf(plus2.id) } });
      if (plus1) options.push({ id: "guard17:plus1", label: `灵根小进（${strOf(plus1.name)}）`, detail: "免费档", rewardPreview: strOf(plus1.name), applySpec: { kind: 17, targetId: target.id, toBodyId: numOf(plus1.id) } });
      if (options.length > 0) {
        const payload: EventPayload = {
          title: "重塑灵根",
          body: `${roleName(data, target.id)} 的灵根可被图腾重塑。`,
          requiresPlayerChoice: true,
          options,
          successText: "灵根重塑完成。",
          failureText: "重塑未成。",
          details: { targetId: target.id, kind: 17, fromBodyId: numOf(target.body) },
        };
        return { type: 5, kind: 17, roleIds: [target.id], payload };
      }
    }
  }
  if (passGate(ctx, 518)) {
    const pool = findFamilyNoBaby(data).filter((r) => numOf(r.anji) >= 10 && numOf(r.jinjie) >= 1);
    if (pool.length >= 3) {
      const n = Math.min(pool.length >= 5 ? 5 : pool.length === 4 ? 4 : 3, pool.length);
      const cnt = randInt(ctx.deps.rng, 3, n);
      const chosen = pickDistinct(ctx.deps.rng, pool, cnt);
      const sorted = [...chosen].sort((a, b) => numOf(b.anji) - numOf(a.anji));
      const options: EventPayload["options"] = sorted.map((m) => ({
        id: `guard18:${m.id}`,
        label: `为 ${roleName(data, m.id)} 祛疾`,
        detail: `当前暗疾 ${numOf(m.anji)}`,
        applySpec: { kind: 18, targetId: m.id, anji: numOf(m.anji) },
      }));
      const payload: EventPayload = {
        title: "消除暗疾",
        body: "图腾可为一位族人消除部分暗疾。",
        requiresPlayerChoice: true,
        options,
        successText: "暗疾已祛。",
        failureText: "祛疾未成。",
        details: { chosenIds: sorted.map((m) => m.id), kind: 18 },
      };
      return { type: 5, kind: 18, roleIds: sorted.map((m) => m.id), payload };
    }
  }
  return null;
};

/** 图腾守护结算：12/13/14 按 xishu 落盘；16 给月修；17 换灵根并重算；18 祛疾。 */
export const totemGuardApplier: DomainApplier = (ctx, packet, optionId) => {
  const opt = optOf(packet, optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = (opt.applySpec ?? {}) as { kind?: number; xishu?: number; targetId?: number; num?: number; toBodyId?: number; anji?: number; guardEventId?: number };
  const kind = numOf(spec.kind ?? packet.kind);
  const targetId = numOf(spec.targetId ?? packet.roleIds?.[0]);
  const target = getRole1(ctx.data, targetId);
  if (!target) return fail(ctx, packet, "守护对象不存在。");
  if (kind === 12 || kind === 13 || kind === 14) {
    const row = tableRowOf(ctx, "lz_guard_event", numOf(spec.guardEventId)) as unknown as GuardEventRow | undefined;
    if (!row) return fail(ctx, packet, "守护条目不可用。");
    if (!payCosts(ctx.data, opt.cost)) return fail(ctx, packet, "神源不足。");
    const specGains = Array.isArray((spec as { gains?: unknown }).gains) ? ((spec as { gains: Array<{ key: string; attr: string; num: number }> }).gains) : null;
    const preview = { gains: specGains ?? guardPreview(ctx, target, row, numOf(spec.xishu) === 5 ? 5 : 1).gains };
    const lines: string[] = [];
    for (const g of preview.gains) {
      if (g.attr === "tianz") addRoleInfoOne(ctx.data, ctx.deps as never, { tianz: g.num }, target.id);
      else if (g.attr === "exp") {
        target.exp = numOf(target.exp) + g.num;
        upJingjie(ctx.data, ctx.deps as never, target.id);
      } else applyRolePage(ctx.data, { [g.attr]: g.num }, target.id);
      lines.push(`${g.key} +${g.num}`);
    }
    return { ok: true, text: `图腾守护「${strOf(row.title)}」：${lines.join("；") || "修为微增"}。`, packet: clonePacket(packet) };
  }
  if (kind === 16) {
    const count = numOf(spec.num);
    const r = checkUpExp(ctx.data, ctx.deps as never, target.id, count, false);
    const text = `${roleName(ctx.data, target.id)} 修为灌注 +${count} 次月修（+${r.gained}），${r.up.upNum > 0 ? `境界提升 ${r.up.upNum} 层` : "修为增长"}。`;
    return { ok: true, text, packet: clonePacket(packet) };
  }
  if (kind === 17) {
    const toBody = bodyRow(ctx, numOf(spec.toBodyId));
    if (!toBody) return fail(ctx, packet, "灵根条目不可用。");
    target.body = numOf(toBody.id);
    changeRoleExpGet(ctx.data, ctx.deps as never, target.id);
    return { ok: true, text: `${roleName(ctx.data, target.id)} 灵根重塑为「${strOf(toBody.name)}」。`, packet: clonePacket(packet) };
  }
  if (kind === 18) {
    const cur = numOf(target.anji);
    const roll = randInt1(ctx.deps.rng, 1, 10000);
    const healed = roll <= 5000 ? cur : randInt(ctx.deps.rng, Math.floor(cur / 2), cur);
    target.anji = Math.max(0, cur - healed);
    return { ok: true, text: `${roleName(ctx.data, target.id)} 暗疾祛除 ${healed}（余 ${numOf(target.anji)}）。`, packet: clonePacket(packet) };
  }
  return fail(ctx, packet, "未知守护类型。");
};

// ============================ type 8 奇物 ============================

/**
 * 奇物处理器（原作 attainQiwu，rate 515）：按 last_lv 过滤行、成员二次过滤，
 * 候选行至少 3 才命中；超过 15 时按 id 降序截前 15，再不重复抽 3 行作前往地。选择型，结算进库房。
 */
export const qiwuHandler: EventHandler = (ctx) => {
  if (!passGate(ctx, 515)) return null;
  const data = ctx.data;
  const all = tableRowsOf(ctx, "lz_prop_get");
  const rows = all.filter((r) => numOf(r.last_lv) <= numOf(data.shijiaInfo.titId));
  if (rows.length === 0) return null;
  const minAge = Math.min(...rows.map((r) => numOf(r.last_age)));
  const minRealm = Math.min(...rows.map((r) => numOf(r.last_realm)));
  const pool = findFamilyNoBaby(data).filter((r) => minAge <= r.age && minRealm <= r.jinjie);
  const target = pickOne(ctx.deps.rng, pool);
  if (!target) return null;
  let fit = rows.filter((r) => numOf(r.last_age) <= target.age && numOf(r.last_realm) <= target.jinjie);
  if (fit.length < 3) return null;
  if (fit.length > 15) fit = [...fit].sort((a, b) => b.id - a.id).slice(0, 15);
  const picked = pickDistinct(ctx.deps.rng, fit, 3);
  const options: EventPayload["options"] = picked.map((r) => ({
    id: `qiwu:${r.id}`,
    label: `前往「${strOf(r.event)}」`,
    detail: `奇物 ${numOf(r.num1)}~${numOf(r.num2)} 件（品阶 ${numOf(r.grade1)}~${numOf(r.grade2)}）`,
    rewardPreview: "寻回奇物入库房",
    applySpec: { propGetId: r.id, targetId: target.id },
  }));
  const payload: EventPayload = {
    title: "奇物探访",
    body: `${roleName(data, target.id)} 听说几处地方或有奇物，可亲自前往探访。`,
    requiresPlayerChoice: true,
    options,
    successText: "奇物已入库房。",
    failureText: "探访无获。",
    details: { targetId: target.id, propGetIds: picked.map((r) => r.id) },
  };
  return { type: 8, roleIds: [target.id], payload };
};

/** 奇物结算（WTufashijian19）：件数掷 num1..num2，每件掷品阶 grade1..grade2 再从该品阶 type1 奇物池抽一件入 kfInfo。 */
export const qiwuApplier: DomainApplier = (ctx, packet, optionId) => {
  const opt = optOf(packet, optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = (opt.applySpec ?? {}) as { propGetId?: number; targetId?: number };
  const row = tableRowOf(ctx, "lz_prop_get", numOf(spec.propGetId));
  if (!row) return fail(ctx, packet, "探访地点不可用。");
  const count = randInt(ctx.deps.rng, numOf(row.num1), numOf(row.num2));
  const poolByGrade = new Map<number, Row[]>();
  for (const p of tableRowsOf(ctx, "lz_prop")) {
    if (numOf(p.type) !== 1) continue;
    const g = numOf(p.grade);
    const arr = poolByGrade.get(g) ?? [];
    arr.push(p);
    poolByGrade.set(g, arr);
  }
  const gained: number[] = [];
  for (let i = 0; i < count; i++) {
    const grade = randInt(ctx.deps.rng, numOf(row.grade1), numOf(row.grade2));
    const pool = poolByGrade.get(grade) ?? [];
    const hit = pickOne(ctx.deps.rng, pool);
    if (!hit) continue;
    addProp(ctx.data, hit.id, 1);
    gained.push(hit.id);
  }
  const text = gained.length > 0 ? `寻回奇物 ${gained.length} 件，已入库房。` : "探访一无所获。";
  return { ok: true, text, packet: clonePacket(packet) };
};

// ============================ type 11 奇物商人 ============================

/**
 * 奇物商人处理器（原作 qiwuShangren，rate 520）：候选 jinjie 大于等于 1 任一人；
 * 货单从 lz_trade 中 guard_lv_least 不超过图腾等级的行抽 3~5 件（件数掷 num1..num2，
 * 总价 need 单价乘件数），每件一选项（买完该件售罄），另有关闭选项。选择型，结算走 propStore 口径。
 */
export const traderHandler: EventHandler = (ctx) => {
  if (!passGate(ctx, 520)) return null;
  const data = ctx.data;
  const pool = findFamilyNoBaby(data).filter((r) => numOf(r.jinjie) >= 1);
  const target = pickOne(ctx.deps.rng, pool);
  if (!target) return null;
  const lv = numOf(data.jzttInfo.lv);
  const eligible = tableRowsOf(ctx, "lz_trade").filter((r) => numOf(r.guard_lv_least) <= lv);
  if (eligible.length === 0) return null;
  const want = randInt(ctx.deps.rng, 3, 5);
  const offers = pickDistinct(ctx.deps.rng, eligible, Math.min(want, eligible.length));
  const traders = tableRowsOf(ctx, "lz_trader");
  const trader = pickOne(ctx.deps.rng, traders);
  const des = trader ? strOf(trader.des) : "行商";
  const options: EventPayload["options"] = offers.map((r) => {
    const propRow = tableRowOf(ctx, "lz_prop", numOf(r.prop_id));
    const cnt = randInt(ctx.deps.rng, numOf(r.num1), numOf(r.num2));
    const need = pairOfNeed(r.need);
    const total = need ? need[1] * cnt : 0;
    const costs: EventResourceCost[] = need ? [{ type: need[0], amount: total, label: COST_LABEL[need[0]] ?? ("资源" + need[0]) }] : [];
    const okAfford = afford(data, costs);
    return {
      id: `trade:${r.id}`,
      label: `买下「${propRow ? strOf(propRow.name) : "奇物#" + numOf(r.prop_id)}」×${cnt}`,
      detail: `总价 ${costs.map((c) => `${c.label ?? c.type} ${c.amount}`).join("；") || "免费"}`,
      cost: costs,
      rewardPreview: `奇物 ×${cnt} 入库房`,
      disabled: !okAfford,
      disabledReason: okAfford ? undefined : "资源不足",
      applySpec: { tradeId: r.id, propId: numOf(r.prop_id), num: cnt, need: need ? [need[0], need[1]] : [0, 0] },
    };
  });
  options.push({ id: "decline", label: "离开摊位", detail: "本次不购买", applySpec: { decline: true } });
  const payload: EventPayload = {
    title: "奇物商人",
    body: `${roleName(data, target.id)} 遇见一位行商——「${des}」，摊上摆着几件奇物，可逐件选购。`,
    requiresPlayerChoice: true,
    options,
    successText: "交易完成，奇物入库。",
    failureText: "未做成买卖。",
    details: { targetId: target.id, traderId: trader ? numOf(trader.id) : 0, traderDes: des },
  };
  return { type: 11, roleIds: [target.id], payload };
};

// ---------- type 11 奇物商人逐件选购的下一步包构造（纯对象运算，不查表、不碰随机） ----------

function isTraderLeave(opt: EventOption): boolean {
  const spec = opt.applySpec as { decline?: unknown } | undefined;
  return spec?.decline === true || opt.id === "decline";
}

/** 按当前余额重算商品选项的禁用态（不修改入参选项；cost 是选项展示与扣费的唯一权威）。 */
function withRecomputedAfford(opt: EventOption, data: SaveData): EventOption {
  const costs = Array.isArray(opt.cost) ? opt.cost : [];
  const ok = afford(data, costs);
  return {
    ...opt,
    cost: costs.slice(),
    disabled: !ok,
    disabledReason: ok ? undefined : "资源不足",
  };
}

/** 离店选项：永远可用、不带禁用原因；购买后的包带 autoLeave 供自动选择/Bot 在买 1 件后收口。 */
function traderLeaveOption(opt?: EventOption): EventOption {
  const base: EventOption = opt ? { ...opt } : { id: "decline", label: "离开摊位", detail: "本次不购买" };
  return {
    ...base,
    disabled: false,
    disabledReason: undefined,
    applySpec: { ...(base.applySpec ?? {}), decline: true, autoLeave: true },
  };
}

/**
 * 买下一件后返回的下一步新包（顶层新对象，避免 applyEventOption 的幂等 WeakSet 自锁）：
 * - 已购选项消失，已购 tradeId 记入 details.boughtTradeIds（不改旧包/旧数组）；
 * - 剩余商品选项按扣费后的余额重算 disabled/disabledReason；
 * - 离开摊位始终保留且可用（旧包缺离店选项时补一个），并带 applySpec.autoLeave；
 * - 买过之后 failureText 换成「已购 N 种奇物，离开摊位。」，避免离店还显示「未做成买卖」。
 */
function traderNextPacket(ctx: EventContext, packet: EventPacket, optionId: string, tradeId: number): EventPacket {
  const payload = packet.payload!;
  const d = (payload.details ?? {}) as Record<string, unknown>;
  const prev = Array.isArray(d.boughtTradeIds) ? d.boughtTradeIds.map(numOf).filter((n) => n > 0) : [];
  const bought = tradeId > 0 && !prev.includes(tradeId) ? [...prev, tradeId] : [...prev];
  const out: EventOption[] = [];
  let hasLeave = false;
  for (const o of payload.options ?? []) {
    if (o.id === optionId) continue;
    if (isTraderLeave(o)) {
      if (!hasLeave) {
        out.push(traderLeaveOption(o));
        hasLeave = true;
      }
      continue;
    }
    const oSpec = (o.applySpec ?? {}) as { tradeId?: unknown };
    const oTradeId = numOf(oSpec.tradeId);
    if (oTradeId > 0 && bought.includes(oTradeId)) continue;
    if (oTradeId > 0) out.push(withRecomputedAfford(o, ctx.data));
    else out.push({ ...o });
  }
  if (!hasLeave) out.push(traderLeaveOption());
  const failureText = bought.length > 0
    ? `已购 ${bought.length} 种奇物，离开摊位。`
    : payload.failureText;
  return {
    ...packet,
    payload: {
      ...payload,
      options: out,
      failureText,
      details: { ...d, boughtTradeIds: bought },
    },
  };
}

/**
 * 商人结算（WTufashijian31）：逐件选购多步链。
 * - 买下一件：扣费入库后返回全新 next 包（已购项移除、余额重算、离店带 autoLeave），不消耗任何随机数；
 * - 离开摊位：末步落定（ok=true、无 next、零写盘），买过之后文案如实显示已购种数；
 * - 余额不足/货物不可用：ok=false 且不写盘、不登记幂等，保留补足或换选重试；
 * - 已购 tradeId 防御性拒收；首包仍由 traderHandler 原样产出（无 next/无 autoLeave）。
 */
export const traderApplier: DomainApplier = (ctx, packet, optionId) => {
  const opt = optOf(packet, optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = (opt.applySpec ?? {}) as { decline?: boolean; tradeId?: number; propId?: number; num?: number; need?: [number, number] };
  if (isTraderLeave(opt)) {
    return { ok: true, text: packet.payload?.failureText ?? "已离开摊位。", packet: clonePacket(packet) };
  }
  const tradeId = numOf(spec.tradeId);
  const details = (packet.payload?.details ?? {}) as Record<string, unknown>;
  const bought = Array.isArray(details.boughtTradeIds) ? details.boughtTradeIds.map(numOf) : [];
  if (tradeId > 0 && bought.includes(tradeId)) return fail(ctx, packet, "该货物已售出。");
  const propId = numOf(spec.propId);
  const cnt = Math.max(1, numOf(spec.num) || 1);
  // 先校验货物真实存在再扣费写库：表外/占位 propId（例如合成包里的 0）不能落进 baowuInfo，
  // 否则库房会出现「奇物#0」这种无表行条目（真表 120 行 trade 的 60 个 prop_id 全部在 lz_prop 内）。
  if (!(propId > 0) || !tableRowOf(ctx, "lz_prop", propId)) return fail(ctx, packet, "货物信息不可用。");
  if (!payCosts(ctx.data, opt.cost)) return fail(ctx, packet, "资源不足，无法购买。");
  addProp(ctx.data, propId, cnt);
  const propRow = tableRowOf(ctx, "lz_prop", propId);
  const text = `购得「${propRow ? strOf(propRow.name) : "奇物#" + propId}」×${cnt}，已入库存。`;
  return { ok: true, text, packet: traderNextPacket(ctx, packet, optionId, tradeId), next: true };
};

// ============================ 领域登记 ============================

export const domain: {
  line: string;
  handlers: Record<number, EventHandler>;
  appliers: Record<number, DomainApplier>;
} = {
  line: "经营线",
  handlers: { 2: estateEventHandler, 5: totemGuardHandler, 8: qiwuHandler, 11: traderHandler },
  appliers: { 2: estateApplier, 5: totemGuardApplier, 8: qiwuApplier, 11: traderApplier },
};

export default domain;
