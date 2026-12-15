/**
 * 随机事件结算器：把选择型事件包的选项落盘为数值变更。
 * 数值改动走 settlement 既有函数（addRoleInfoOne/applyRolePage/checkUpExp/
 * changeRoleExpGet/useConst/checkConst）；本文件只编排档位与区间，不另算公式。
 * 自动结算型（9/27）已在判定期结算，本入口只处理选择型，未命中选项返回失败文案。
 */
import {
  addLifeRecord, addRoleInfoOne, applyRolePage, changeRoleExpGet, checkConst, checkUpExp, getRole1, getRole3, useConst,
} from "../settlement.js";
import {
  STAT_KEYS, num, pairOf, pickByRate, realmOf, roleName, rollScaled, statFactor,
} from "./helpers.js";
import { tableRow, tableRows } from "./tables.js";
import type { ApplyEventResult, EventApplier, EventApplyExtra, EventContext, EventPacket } from "./types.js";
// ---------- 领域结算器登记（第二轮领域线经 registerDomainEvents 接入） ----------
/** type → 领域结算器；命中则优先于下方内置 switch（内置 9 类行为不变）。 */
const appliers = new Map<number, EventApplier>();

/**
 * 已结算事件包的幂等表（按包对象身份）：同一个包只允许结算一次。
 * 领域事件里建配偶 / 建胎 / 加修为 / 扣费都是不可逆写盘，若同一包被结算两次
 * （重复点击、窗口重开拿到同一包引用、集成方再次调用 applyEventOption），会二次落盘。
 * 旧实现只靠 EventWindow 的 applied 状态挡重复点击，绕过窗口（脚本、测试、其它入口）就没有防护。
 * 多步包：中间步返回的「下一步包」是新对象，不受影响；被结算过的当前包再点会被本表拦下。
 * 包被整体重建（次日链重新产出）时是新对象，因此不会跨日误拦。
 */
const settledPackets = new WeakSet<object>();

/** 该包是否已结算过（测试与集成排查用）。 */
export function isEventPacketSettled(packet: EventPacket): boolean {
  return settledPackets.has(packet);
}

/** 测试隔离：清空幂等表（正式流程不需要调用）。 */
export function resetSettledEventPackets(): void {
  for (const packet of Array.from(seenPackets)) settledPackets.delete(packet);
  seenPackets.clear();
}
/** WeakSet 不可枚举，单独留一份强引用集合用于重置（只在测试规模下有界）。 */
const seenPackets = new Set<object>();

function assertEventType(type: number, what: string): void {
  if (!Number.isInteger(type) || type < 1 || type > 33) throw new Error(what + " type out of range: " + type);
}

/** 登记/覆盖某事件类型的自定义结算器（领域线用；传非函数直接报错）。 */
export function setEventApplier(type: number, applier: EventApplier): void {
  assertEventType(type, "event applier");
  if (typeof applier !== "function") throw new Error("event applier must be a function: " + type);
  appliers.set(type, applier);
}

/** 注销某事件类型的自定义结算器（测试隔离与回滚用）：注销后回落到内置 switch。 */
export function clearEventApplier(type: number): void {
  assertEventType(type, "event applier");
  appliers.delete(type);
}

/** 当前已登记的自定义结算器（未登记返回 null）。 */
export function getEventApplier(type: number): EventApplier | null {
  return appliers.get(type) ?? null;
}

function optOf(packet: EventPacket, optionId: string) {
  return packet.payload?.options.find((o) => o.id === optionId);
}
function clonePacket(packet: EventPacket): EventPacket {
  return { ...packet, payload: packet.payload ? { ...packet.payload, options: [...packet.payload.options] } : packet.payload };
}
function payCosts(ctx: EventContext, costs: Array<{ type: number; amount: number }> | undefined): boolean {
  if (!costs) return true;
  for (const c of costs) if (!checkConst(ctx.data, [c.type, c.amount])) return false;
  for (const c of costs) { if (!useConst(ctx.data, [c.type, c.amount])) return false; }
  return true;
}
function fail(ctx: EventContext, packet: EventPacket, text: string): ApplyEventResult {
  void ctx;
  return { ok: false, text, packet: clonePacket(packet) };
}

// ---------- 10 药浴 ----------
function applyBath(ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult {
  const opt = optOf(packet, optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = opt.applySpec ?? {};
  if (spec.decline) return { ok: true, text: packet.payload?.failureText ?? "已暂缓。", packet: clonePacket(packet) };
  const bathId = num(spec.bathId);
  const targetId = num((packet.payload?.details?.targetId as number | undefined) ?? packet.roleIds?.[0]);
  const target = getRole1(ctx.data, targetId);
  const row = tableRow(ctx.deps.config, "lz_bath", bathId) as unknown as { value: number } | undefined;
  if (!target || !row) return fail(ctx, packet, "药浴档位不可用。");
  if (!payCosts(ctx, opt.cost)) return fail(ctx, packet, "资源不足，无法进行药浴。");
  const realm = realmOf(ctx, target.jinjie);
  const [flo, fhi] = realm ? pairOf(realm.f_flair) : [0, 0];
  const lo = Math.floor(row.value * flo); const hi = Math.floor(row.value * fhi);
  const gain = rollScaled(ctx.deps.rng, row.value * flo, row.value * fhi, 1);
  addRoleInfoOne(ctx.data, ctx.deps, { tianz: gain }, target.id);
  // 第 10 轮 M3-2：药浴里程碑写入族人履历（仅追加生平段，不改结算数值）。
  addLifeRecord(ctx.data, target.id, [16, target.age, bathId, gain]);
  const text = `${roleName(ctx.data, target.id)} 药浴完成，天资 +${gain}（区间 ${lo}~${hi}）。`;
  return { ok: true, text, packet: clonePacket(packet) };
}

// ---------- 13 指点后辈 ----------
function applyTeach(ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult {
  const opt = optOf(packet, optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = opt.applySpec ?? {};
  const juniorId = num(spec.juniorId);
  if (!getRole1(ctx.data, juniorId)) return fail(ctx, packet, "受教晚辈不存在。");
  const row = tableRow(ctx.deps.config, "lz_promote", num(spec.promoteId)) as unknown as { name: string; num1: number; num2: number } | undefined;
  if (!row) return { ok: true, text: "此次指点平平，未留下额外收获。", packet: clonePacket(packet) };
  const count = rollScaled(ctx.deps.rng, row.num1, row.num2, 1);
  const r = checkUpExp(ctx.data, ctx.deps, juniorId, count, false);
  const text = `${roleName(ctx.data, juniorId)} 受教「${row.name}」，修为 +${r.gained}（${count} 次月修），${r.up.upNum > 0 ? `境界提升 ${r.up.upNum} 层` : "修为稳步增长"}。`;
  return { ok: true, text, packet: clonePacket(packet) };
}

// ---------- 20 气运推演 ----------
function applyInfer(ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult {
  const opt = optOf(packet, optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = opt.applySpec ?? {};
  if (spec.decline) return { ok: true, text: packet.payload?.failureText ?? "已放弃推演。", packet: clonePacket(packet) };
  const targetId = num(spec.targetId ?? packet.roleIds?.[0]);
  const target = getRole1(ctx.data, targetId);
  if (!target) return fail(ctx, packet, "推演对象不存在。");
  if (!payCosts(ctx, opt.cost)) return fail(ctx, packet, "推演点不足。");
  const rows = tableRows(ctx.deps.config, "lz_infer") as Array<{ id: number; name: string; rate1: number; rate2: number; value: number; value1: number; value2: number; emote_id: number }>;
  const max = rows.reduce((m, r) => Math.max(m, num(r.rate2)), 1);
  const hit = pickByRate(ctx.deps.rng, rows, max) ?? rows[0];
  if (!hit) return fail(ctx, packet, "气运表不可用。");
  const realm = realmOf(ctx, target.jinjie);
  const [flo, fhi] = realm ? pairOf(realm.f_flair) : [0, 0];
  const lines: string[] = [];
  let dTianz = rollScaled(ctx.deps.rng, hit.value * flo, hit.value * fhi, 1);
  if (dTianz < 0) { const cur = target.tianz; if (Math.abs(dTianz) > cur) dTianz = -(Math.max(0, cur - 1)); }
  if (dTianz !== 0) { addRoleInfoOne(ctx.data, ctx.deps, { tianz: dTianz }, target.id); lines.push(`天资 ${dTianz > 0 ? "+" : ""}${dTianz}`); }
  for (const stat of STAT_KEYS) {
    const f = statFactor(realm, stat);
    let v = rollScaled(ctx.deps.rng, hit.value1 * f, hit.value2 * f, 1);
    if (v < 0) { const row2 = ctx.data.roleInfo2.objs[String(target.id)] as unknown as Record<string, number> | undefined; const cur = row2 ? num(row2[stat]) : 0; if (Math.abs(v) > cur) v = -(Math.max(0, cur - 1)); }
    if (v > 0) applyRolePage(ctx.data, { [stat]: v }, target.id);
    else if (v < 0) applyRolePage(ctx.data, { [stat]: Math.abs(v) }, target.id, true);
    if (v !== 0) lines.push(`${stat} ${v > 0 ? "+" : ""}${v}`);
  }
  const bad = hit.name === "凶" || dTianz < 0;
  const text = bad ? `气运「${hit.name}」：${lines.join("，") || "根基受损"}。` : `气运「${hit.name}」：${lines.join("，") || "运势平平"}。`;
  // 凶档的扣费与负值在上面已经落盘了：必须报 wrote=true，否则幂等闸按 ok=false 放过它，
  // 同一个包再结算一次就会二次扣推演点、再写一遍负值。
  return { ok: !bad, wrote: true, text, packet: clonePacket(packet) };
}

// ---------- 24 炼化灵石 ----------
function applyRefine(ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult {
  const opt = optOf(packet, optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = opt.applySpec ?? {};
  if (spec.decline) return { ok: true, text: packet.payload?.failureText ?? "已放弃炼化。", packet: clonePacket(packet) };
  const per = (spec.per as Array<{ id: number; times: number }> | undefined) ?? [];
  if (per.length === 0) return fail(ctx, packet, "炼化名单不可用。");
  if (!payCosts(ctx, opt.cost)) return fail(ctx, packet, "灵石不足。");
  const lines: string[] = [];
  for (const p of per) {
    const r = checkUpExp(ctx.data, ctx.deps, p.id, p.times, false);
    lines.push(`${roleName(ctx.data, p.id)} +${r.gained}${r.up.upNum > 0 ? `（升 ${r.up.upNum} 层）` : ""}`);
  }
  return { ok: true, text: `灵石炼化完成：${lines.join("；")}。`, packet: clonePacket(packet) };
}
// ---------- 21 仙路 ----------
function applyXianlu(ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult {
  const opt = optOf(packet, optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = opt.applySpec ?? {};
  if (spec.decline) return { ok: true, text: packet.payload?.failureText ?? "已暂缓。", packet: clonePacket(packet) };
  const kind = num(spec.kind || packet.kind);
  const targetId = num(packet.roleIds?.[0]);
  const target = getRole1(ctx.data, targetId);
  const r3 = getRole3(ctx.data, targetId);
  if (!target || !r3) return fail(ctx, packet, "仙路对象不存在。");
  if (!payCosts(ctx, opt.cost)) return fail(ctx, packet, "资源不足。");
  if (kind === 16) {
    const ids = (spec.danIds as number[] | undefined) ?? [];
    const keys = ["danX", "danW", "danG"] as const;
    let imp = 0;
    ids.forEach((id, i) => {
      const k = keys[i];
      if (k) (r3 as unknown as Record<string, number>)[k] = id;
      const row = tableRow(ctx.deps.config, "lz_jiedan", id) as unknown as { impetus?: number } | undefined;
      imp += num(row?.impetus);
    });
    ctx.data.shijiaInfo.impetus = num(ctx.data.shijiaInfo.impetus) + imp;
    changeRoleExpGet(ctx.data, ctx.deps, targetId);
    // 第 10 轮 M3-2：结丹里程碑写入生平（sp17：年龄，模板固定「结丹功成」）。
    addLifeRecord(ctx.data, targetId, [17, target.age]);
    return { ok: true, text: "结丹完成：" + ids.join("、") + "，声望 +" + imp + "。", packet: clonePacket(packet) };
  }
  const tableName = kind === 28 ? "lz_gas" : kind === 24 ? "lz_gather" : kind === 20 ? "lz_dougie" : "lz_dongtian";
  const pickId = num(spec.pickId);
  const row = tableRow(ctx.deps.config, tableName, pickId) as unknown as { name: string; add: number; impetus: number } | undefined;
  if (!row) return fail(ctx, packet, "仙路条目不可用。");
  const field = kind === 28 ? "gasId" : kind === 24 ? "gatherId" : kind === 20 ? "dougieId" : "dongtianId";
  (r3 as unknown as Record<string, number>)[field] = pickId;
  ctx.data.shijiaInfo.impetus = num(ctx.data.shijiaInfo.impetus) + num(row.impetus);
  changeRoleExpGet(ctx.data, ctx.deps, targetId);
  // 第 10 轮 M3-2：采气(18)/元气(19)/构筑(20)/开辟洞天(21) 写入族人履历。
  // sp19 段格式 sp19-{age}-{attempts}-{gatherId}，与 roster.formatLifeRecords 的单元格位对齐。
  if (kind === 28) addLifeRecord(ctx.data, targetId, [18, target.age, pickId]);
  else if (kind === 24) addLifeRecord(ctx.data, targetId, [19, target.age, num(spec.attempts), pickId]);
  else if (kind === 20) addLifeRecord(ctx.data, targetId, [20, target.age, pickId]);
  else addLifeRecord(ctx.data, targetId, [21, target.age, pickId]);
  return { ok: true, text: roleName(ctx.data, targetId) + " 入仙路「" + row.name + "」：加成 " + num(row.add) + "，声望 +" + num(row.impetus) + "。", packet: clonePacket(packet) };
}

// ---------- 23 受邀吃席 ----------
function applyEat(ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult {
  const opt = optOf(packet, optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = opt.applySpec ?? {};
  if (spec.decline) return { ok: true, text: packet.payload?.failureText ?? "已婉谢赴席。", packet: clonePacket(packet) };
  const prezzieId = num(spec.prezzieId);
  const prezzie = tableRow(ctx.deps.config, "lz_prezzie", prezzieId) as unknown as { name: string; rate1: number; rate2: number; rate3: number; rate4: number } | undefined;
  const partyIds = (spec.partyIds as number[] | undefined) ?? packet.roleIds ?? [];
  if (!prezzie || partyIds.length === 0) return fail(ctx, packet, "席面不可用。");
  if (!payCosts(ctx, opt.cost)) return fail(ctx, packet, "灵石不足。");
  const rates = [num(prezzie.rate1), num(prezzie.rate2), num(prezzie.rate3), num(prezzie.rate4)];
  let tier = 1;
  {
    let rem = Math.floor(ctx.deps.rng.next() * 10000);
    let acc = 0;
    for (let i = 0; i < rates.length; i++) { acc += rates[i] ?? 0; if (rem < acc) { tier = i + 1; break; } tier = i + 1; }
  }
  const group = tableRows(ctx.deps.config, "lz_eat").filter((r) => num(r.type) === tier);
  const food = group.length > 0 ? group[Math.floor(ctx.deps.rng.next() * group.length)] : undefined;
  if (!food) return fail(ctx, packet, "菜品不可用。");
  const foodRow = food as unknown as { name: string; value1: number; value2: number; grade: number };
  const lines: string[] = [];
  for (const id of partyIds) {
    const m = getRole1(ctx.data, id);
    if (!m) continue;
    const realm = realmOf(ctx, m.jinjie);
    const gains: Record<string, number> = {};
    for (const stat of STAT_KEYS) {
      const v = rollScaled(ctx.deps.rng, foodRow.value1, foodRow.value2, statFactor(realm, stat));
      gains[stat] = v;
    }
    applyRolePage(ctx.data, gains, id);
    lines.push(roleName(ctx.data, id) + "（" + Object.entries(gains).map(([k, v]) => k + "+" + v).join(" ") + "）");
  }
  return { ok: true, text: "「" + foodRow.name + "」席毕：" + lines.join("；") + "。", packet: clonePacket(packet) };
}

// ---------- 28 美梦 ----------
function applyDream(ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult {
  const opt = optOf(packet, optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = opt.applySpec ?? {};
  if (spec.decline) return { ok: true, text: packet.payload?.failureText ?? "好梦留心即可。", packet: clonePacket(packet) };
  const ids = (spec.chosenIds as number[] | undefined) ?? packet.roleIds ?? [];
  if (ids.length === 0) return fail(ctx, packet, "参悟名单不可用。");
  if (!payCosts(ctx, opt.cost)) return fail(ctx, packet, "神源不足。");
  const rows = tableRows(ctx.deps.config, "lz_dameng") as Array<{ id: number; name: string; value: number; rate1: number; rate2: number }>;
  const lines: string[] = [];
  for (const id of ids) {
    const hit = pickByRate(ctx.deps.rng, rows) ?? rows[0];
    if (!hit) continue;
    addRoleInfoOne(ctx.data, ctx.deps, { tianz: num(hit.value) }, id);
    lines.push(roleName(ctx.data, id) + "：" + hit.name + "（天资 +" + num(hit.value) + "）");
  }
  return { ok: lines.length > 0, text: lines.length > 0 ? lines.join("；") : "好梦无成。", packet: clonePacket(packet) };
}

/**
 * 按事件类型分发结算；自动结算型（9/27）判定即完成，此处返回其结果文案。
 * 先查领域线登记的自定义结算器（setEventApplier / registerDomainEvents），
 * 未登记才走内置 switch；内置 9 类行为与返回形状保持不变（多步事件由领域结算器带 next）。
 */
export function applyEventOption(
  ctx: EventContext, packet: EventPacket, optionId: string, extra?: EventApplyExtra,
): ApplyEventResult {
  // 幂等闸：同一包只结算一次（见 settledPackets 注释）。已结算的包直接回「已结算」，
  // 不重复扣费/建行；返回形状与失败同形（ok=false），窗口侧据此只显示文案不再写盘。
  if (settledPackets.has(packet)) return { ok: false, text: "该事件已结算。", packet: clonePacket(packet) };
  // 手操战斗中继：extra.battle 是玩家在战斗窗打完的结果；缺省时战斗事件仍由 applier 自动模拟。
  const fullCtx: EventContext = extra?.battle ? { ...ctx, battle: extra.battle } : ctx;
  const result = applyEventOptionUnguarded(fullCtx, packet, optionId);
  // 判据是「是否已执行过」，不是「是否成功」：ok=false 但已经落盘的（type 20 的凶档）也要登记；
  // 真正没写盘的失败（资源不足、选项不存在）不登记，允许换个选项重试。
  if (result.ok || result.wrote === true) {
    settledPackets.add(packet);
    seenPackets.add(packet);
  }
  return result;
}

/**
 * 无幂等闸的分发体（内部）：先查领域结算器、再走内置 switch。
 * 抽出来是为了让幂等闸只包一层，不改动任何领域线/内置结算器的返回形状（含 next 多步）。
 * 注意：EventApplier/DomainApplier 的返回类型已被放宽为 ApplyEventResult（含可选 next），
 * 这里原样透传，不吞 next。
 */
function applyEventOptionUnguarded(ctx: EventContext, packet: EventPacket, optionId: string): ApplyEventResult {
  const custom = appliers.get(packet.type);
  if (custom) return custom(ctx, packet, optionId);
  switch (packet.type) {
    case 9:
    case 27: {
      const p = packet.payload;
      const text = p?.successText ?? "已结算。";
      return { ok: true, text, packet: clonePacket(packet) };
    }
    case 10: return applyBath(ctx, packet, optionId);
    case 13: return applyTeach(ctx, packet, optionId);
    case 20: return applyInfer(ctx, packet, optionId);
    case 21: return applyXianlu(ctx, packet, optionId);
    case 23: return applyEat(ctx, packet, optionId);
    case 24: return applyRefine(ctx, packet, optionId);
    case 28: return applyDream(ctx, packet, optionId);
    default: return fail(ctx, packet, "该事件尚未实现结算。");
  }
}
