/**
 * 成员线领域事件（P1 第二批）：type 7 印记觉醒、type 19 印记变化。
 * 形状按 P1-第二批接口与边界 §3（domain={line,handlers,appliers}），
 * 本文件只产出处理器与结算器并导出 domain；登记进链由事件框架扩展任务统一做。
 *
 * 原作口径（反编译 modules/）：
 * - type 7 yinjiWake（SJHomeTufa）：固定 6 月 6 日，候选 = findFamilynoBaby 中
 *   age>=2 && !stamp，包 {can} 以首位为对象；窗口结算走 WTufashijian11：
 *   自唤醒方式1按 lz_stamp rate1..rate2 万分段抽取、写入 stamp、追加生平 sp11、
 *   按天资档重定 jinjie 并 initRolePageInfo。任务口径为自动结算型，
 *   故处理器直接 wakeStamp（mode 1）结算首位候选并返回自动型包；
 *   其余候选仍留待后续年份（原作窗内逐人选方式1免费/方式2付 10 神源走 f_rate 段，
 *   自动型只取方式1首位，见回传边界）。
 * - type 19 updateYinji（SJHomeTufa）：lz_event_rate 528 三门槛
 *   （万分率 111、总月数 >=40、图腾等级门槛），候选 = 已有印记且品阶 <6 者随机一人；
 *   窗口 WTufashijian47 两档选择经 WTufashijian48 结算：
 *   type1 品阶更高者随机、type2 全表随机，写入 stamp 后 changeRoleExpGet 重算修为
 *   （无生平追加）。本线按选择型实现：处理器只产包不写盘，applier 落盘。
 *   原作 type1 走广告位，单机本地免费化（两档均无消耗）。
 * 数值一律走既有函数：roster.ts 的 stampWakeCandidates/wakeStamp/rollStampChange，
 * settlement.ts 的 changeRoleExpGet；门槛走 helpers.passGate，查表走 tables 读取层。
 */
import type { GameConfig } from "../../configRuntime.js";
import { rollStampChange, stampWakeCandidates, wakeStamp } from "../../roster.js";
import { changeRoleExpGet, getRole1, getRole3 } from "../../settlement.js";
import type { SaveData } from "../../types.js";
import { candidates, num, passGate, pickOne, roleName, str } from "../helpers.js";
import { tableRow } from "../tables.js";
import type { DomainApplier, EventHandler, EventPacket, EventPayload } from "../types.js";

/** 领域结算器形状由 ../types.js 统一导出（DomainApplier）；本线两类均为单步，next 恒不填。 */
export type { DomainApplier };

interface StampRow {
  id: number;
  name?: string;
  grade?: number;
}

function stampRowOf(config: GameConfig, stampId: number): StampRow | undefined {
  return tableRow<StampRow>(config, "lz_stamp", stampId);
}

function stampNameOf(config: GameConfig, stampId: number): string {
  const row = stampRowOf(config, stampId);
  return row && str(row.name) ? str(row.name) : "印记#" + stampId;
}

function realmNameOf(config: GameConfig, jinjie: number): string {
  const row = tableRow<{ name?: string }>(config, "lz_realm", jinjie);
  return row && str(row.name) ? str(row.name) : "境界#" + jinjie;
}

function clonePacket(packet: EventPacket): EventPacket {
  return {
    ...packet,
    payload: packet.payload ? { ...packet.payload, options: [...packet.payload.options] } : packet.payload,
  };
}

// ---------- 7 印记觉醒 yinjiWake（固定 6 月 6 日，自动结算型） ----------

export const stampWakeHandler: EventHandler = (ctx) => {
  const d = ctx.date;
  if (!d || d.month !== 6 || d.day !== 6) return null;
  const pool = stampWakeCandidates(ctx.data);
  const target = pool[0];
  if (!target) return null;
  const res = wakeStamp(ctx.data, ctx.deps, target.id, { mode: 1 });
  if (!res.ok || res.stampId === undefined) return null;
  const stampId = res.stampId;
  const jinjie = num(res.jinjie ?? target.jinjie);
  const payload: EventPayload = {
    title: "印记觉醒",
    body: "六月六日，族中尚有 " + pool.length + " 人未曾觉醒印记，" + roleName(ctx.data, target.id) + " 率先凝聚起属于自己的印记。",
    requiresPlayerChoice: false,
    options: [],
    successText: roleName(ctx.data, target.id) + " 觉醒印记「" + stampNameOf(ctx.deps.config, stampId) + "」，修为境界定为「" + realmNameOf(ctx.deps.config, jinjie) + "」。",
    // 自动型包只在觉醒成功时产出，不存在「失败」分支；不写 failureText：
    // 壳层 EventWindow 对 requiresPlayerChoice=false 会无条件渲染 failureText，
    // 若填「尚未觉醒」会与已落盘的 successText 互相矛盾。
    details: {
      targetId: target.id,
      stampId,
      jinjie,
      candidateIds: pool.map((r) => r.id),
    },
  };
  return { type: 7, roleIds: [target.id], payload };
};

// ---------- 19 印记变化 updateYinji（lz_event_rate 528，选择型） ----------

export function stampChangeCandidates(data: SaveData, config: GameConfig): Array<{ id: number; stampId: number; grade: number }> {
  const out: Array<{ id: number; stampId: number; grade: number }> = [];
  for (const r of candidates(data)) {
    if (!(num(r.stamp) >= 1)) continue;
    const row = stampRowOf(config, num(r.stamp));
    if (!row) continue;
    const grade = num(row.grade);
    if (grade < 6) out.push({ id: r.id, stampId: num(r.stamp), grade });
  }
  return out;
}

export const stampChangeHandler: EventHandler = (ctx) => {
  if (!passGate(ctx, 528)) return null;
  const pool = stampChangeCandidates(ctx.data, ctx.deps.config);
  const picked = pickOne(ctx.deps.rng, pool);
  if (!picked) return null;
  const target = getRole1(ctx.data, picked.id);
  if (!target) return null;
  const payload: EventPayload = {
    title: "印记变化",
    body: roleName(ctx.data, target.id) + " 体内「" + stampNameOf(ctx.deps.config, picked.stampId) + "」印记似有松动，机缘之下或可变换一番根基。",
    requiresPlayerChoice: true,
    options: [
      {
        id: "stamp:upgrade",
        label: "冲击更高品阶",
        detail: "在当前品阶之上随机新的印记",
        rewardPreview: "新印记品阶高于现在",
        applySpec: { targetId: target.id, changeType: 1 },
      },
      {
        id: "stamp:random",
        label: "随机变换印记",
        detail: "在全部印记中随机新的印记",
        rewardPreview: "新印记随机抽取",
        applySpec: { targetId: target.id, changeType: 2 },
      },
      {
        id: "decline",
        label: "维持现状",
        detail: "本次不变换印记",
        rewardPreview: "无变化",
        applySpec: { decline: true },
      },
    ],
    successText: "印记随心而变，根基已然不同。",
    failureText: "印记维持不变。",
    details: { targetId: target.id, stampId: picked.stampId, stampGrade: picked.grade },
  };
  return { type: 19, roleIds: [target.id], payload };
};

export const applyStampChange: DomainApplier = (ctx, packet, optionId) => {
  const opt = packet.payload?.options.find((o) => o.id === optionId);
  if (!opt) return { ok: false, text: "选项不存在。", packet: clonePacket(packet) };
  const spec = (opt.applySpec ?? {}) as { decline?: boolean; targetId?: unknown; changeType?: unknown };
  if (spec.decline) {
    return { ok: true, text: packet.payload?.failureText ?? "印记维持不变。", packet: clonePacket(packet) };
  }
  const targetId = num(spec.targetId ?? packet.payload?.details?.targetId ?? packet.roleIds?.[0]);
  const target = getRole1(ctx.data, targetId);
  if (!target) return { ok: false, text: "印记变化对象不存在。", packet: clonePacket(packet) };
  const changeType = num(spec.changeType) === 2 ? 2 : 1;
  const oldStampId = num(target.stamp);
  const oldRow = stampRowOf(ctx.deps.config, oldStampId);
  const oldGrade = oldRow ? num(oldRow.grade) : 0;
  const expBefore = num(getRole3(ctx.data, target.id)?.expDay);
  const next = rollStampChange(ctx.deps.config, ctx.deps.rng, oldStampId, { type: changeType });
  if (!next) return { ok: false, text: "印记池不可用，本次变化作罢。", packet: clonePacket(packet) };
  const newStampId = num(next.id);
  const newGrade = num(next.grade);
  target.stamp = newStampId;
  changeRoleExpGet(ctx.data, ctx.deps, target.id);
  const expAfter = num(getRole3(ctx.data, target.id)?.expDay);
  const dirText = newGrade > oldGrade ? "品阶晋升" : newGrade === oldGrade ? "品阶持平" : "品阶变迁";
  const text =
    roleName(ctx.data, target.id) + " 的印记由「" + stampNameOf(ctx.deps.config, oldStampId) + "」" +
    "变换为「" + stampNameOf(ctx.deps.config, newStampId) + "」：" + dirText + "（" + oldGrade + " 阶 → " + newGrade + " 阶），" +
    "每月修为预期 " + expBefore + " → " + expAfter + "。";
  return { ok: true, text, packet: clonePacket(packet) };
};

/**
 * 7 印记觉醒的结算面（自动结算型）：处理器已在判定期落盘（wakeStamp mode 1），
 * 这里只把包里的结果文案回给窗口，**不再写盘**。
 * 为什么自动型也要登记结算器：包一旦被任何入口交给 applyEventOption（重复点击、
 * 集成脚本、其它窗口复算），没有结算器就会落到内置 switch 的 default，
 * 回「该事件尚未实现结算」——真机上 type 7 就被这一句盖掉了。
 */
export const acknowledgeStampWake: DomainApplier = (_ctx, packet, _optionId) => {
  const text = packet.payload?.successText ?? "印记觉醒已结算。";
  return { ok: true, text, packet: clonePacket(packet) };
};

export const domain: {
  line: string;
  handlers: Record<number, EventHandler>;
  appliers: Record<number, DomainApplier>;
} = {
  line: "成员线",
  handlers: { 7: stampWakeHandler, 19: stampChangeHandler },
  appliers: { 7: acknowledgeStampWake, 19: applyStampChange },
};

export default domain;
