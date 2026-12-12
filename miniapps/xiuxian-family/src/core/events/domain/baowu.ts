/**
 * 宝物线领域事件（P2-A）：type 4「获得宝物」。
 *
 * 原文依据（只读反编译）：
 * - 判定期 `SJHomeTufa.attainBaowu`：门槛 `lz_event_rate[510]`（三门槛：万分率→总月数→图腾等级）；
 *   `lz_bao_event` 先按 `last_lv <= shijiaInfo.titId` 过滤，取这些行的 min(last_age)/min(last_realm)；
 *   候选 = `findFamilyNoBaby` 中 `age >= minAge && jinjie >= minRealm` 的成员，随机 1 人；
 *   再从「该人满足 last_age/last_realm」的行里随机抽 1 行。
 * - 事件窗 `WTufashijian8`：title=row.title、body=row.event（`xxx`→成员名）；
 *   选项 choice1/choice2（无 choice2 时只给一项）；need1/need2 为 `"type|amount"` 或 0；
 *   rate1/rate2 是成功率百分比（放进 rewardPreview）。
 * - 结算 `WTufashijian9.bindAward`：useConst(need) → 掷 1..100 <= rate → 取 `award{answer}_{s|f}`，
 *   按 `"|"` 拆数字后每 3 个一组 [kind, ?, count]：
 *     kind 8 = 抽 count 件宝物（掷 1..10000，取 `lz_award_bao` 中 lv=titId 且最后一条
 *              `rate1 <= roll` 的行得 bao_step/bao_pin，再从 `lz_bao` 同 step+pin 候选随机一件入仓）；
 *     kind 2 = `addConst([2,count])`（仙晶）；
 *     kind 9 = 目标成员 `roleInfo1.anji += count`。
 *
 * 与原文的差异（已登记到回传）：
 * 1) `need2` 首值为 9 是原文激励视频档；单机不做视频，本实现按免费处理（cost 为空）。
 * 2) 真表出现过的 kind 只有 8/2/9/1（1 仅 lz_bao_event id=50 一处，原文 bindAward 未处理）；
 *    其余 kind 按 `addConst([kind, count])` 兜底。
 * 3) 成功/失败文案优先取表内 answer{answer}_{s|f}，表内为 0 时改用本线自撰的 successText/failureText。
 *
 * 处理器只产包不写盘；选择型由 applier 末步落盘；已落盘但 ok=false 时带 wrote:true。
 */
import { parseNeed } from "../../configRuntime.js";
import type { ConfigRow } from "../../configRuntime.js";
import {
  addConst, checkConst, getRole1, randInt1, useConst,
} from "../../settlement.js";
import { addBaowu } from "../../marriage.js";
import type { ApplyEventResult, DomainApplier, EventContext, EventHandler, EventPacket, EventPayload, EventResourceCost } from "../types.js";
import { candidates, costOf, passGate, pickOne, roleName } from "../helpers.js";
import { num, str, tableRow, tableRows } from "../tables.js";

type Row = ConfigRow & Record<string, unknown>;

/** need 列 → 消耗（"0" / 空 / 首值 0 → 无消耗；首值 9 为视频档，单机免费）。 */
function needCostsOf(v: unknown): EventResourceCost[] {
  const p = parseNeed(v);
  if (p.length < 2) return [];
  const type = num(p[0]);
  const amount = num(p[1]);
  if (type <= 0 || amount <= 0) return [];
  if (type === 9) return [];
  return [costOf(type, amount)];
}

/** 奖励串 → [kind, ?, count] 三元组列表。 */
export function awardGroupsOf(v: unknown): number[][] {
  if (typeof v !== "string" || !v.includes("|")) return [];
  const nums = v.split("|").map((s) => parseInt(s, 10)).filter((n) => Number.isFinite(n));
  const out: number[][] = [];
  for (let i = 0; i + 2 < nums.length; i += 3) out.push([nums[i], nums[i + 1], nums[i + 2]]);
  return out;
}

function roleDisplay(data: EventContext["data"], id: number): string {
  return roleName(data, id);
}

/** 抽 count 件宝物入仓（kind 8）：lv=titId 奖池 → 最后一条 rate1<=roll 的行 → lz_bao 同 step+pin 随机一件。 */
function lootBaowu(ctx: EventContext, count: number): number[] {
  if (count <= 0) return [];
  const titId = num(ctx.data.shijiaInfo.titId);
  const pool = tableRows(ctx.deps.config, "lz_award_bao")
    .filter((r) => num((r as Row).lv) === titId);
  const got: number[] = [];
  for (let i = 0; i < count; i++) {
    if (pool.length === 0) break;
    const roll = randInt1(ctx.deps.rng, 1, 10000);
    let hit: ConfigRow | undefined;
    for (const r of pool) {
      if (num((r as Row).rate1) <= roll) hit = r;
    }
    if (!hit) continue;
    const step = num((hit as Row).bao_step);
    const pin = num((hit as Row).bao_pin);
    const items = ctx.deps.config.where("lz_bao", (r) => num(r.step) === step && num(r.pin) === pin);
    const item = pickOne(ctx.deps.rng, items);
    if (!item) continue;
    const id = num(item.id);
    if (!(id > 0)) continue;
    addBaowu(ctx.data, id, 1);
    got.push(id);
  }
  return got;
}

/**
 * type 4 处理器（原作 SJHomeTufa.attainBaowu）：命中才返回包，不写盘。
 */
export const baowuEventHandler: EventHandler = (ctx) => {
  if (!passGate(ctx, 510)) return null;
  const data = ctx.data;
  const all = tableRows(ctx.deps.config, "lz_bao_event") as Row[];
  const rows = all.filter((r) => num(r.last_lv) <= num(data.shijiaInfo.titId));
  if (rows.length === 0) return null;
  const minAge = Math.min(...rows.map((r) => num(r.last_age)));
  const minRealm = Math.min(...rows.map((r) => num(r.last_realm)));
  const pool = candidates(data).filter((r) => r.age >= minAge && r.jinjie >= minRealm);
  if (pool.length === 0) return null;
  const target = pickOne(ctx.deps.rng, pool);
  if (!target) return null;
  const fit = rows.filter((r) => num(r.last_age) <= target.age && num(r.last_realm) <= target.jinjie);
  if (fit.length === 0) return null;
  const row = pickOne(ctx.deps.rng, fit);
  if (!row) return null;

  const makeOption = (answer: 1 | 2, choice: unknown, need: unknown, rate: number, disabledNote: string): EventPayload["options"][number] => {
    const costs = needCostsOf(need);
    const okAfford = costs.every((c) => checkConst(data, [c.type, c.amount]));
    return {
      id: "bao:" + answer,
      label: str(choice) || ("选项 " + answer),
      cost: costs,
      rewardPreview: "成功率约 " + num(rate) + "%",
      disabled: !okAfford,
      disabledReason: okAfford ? undefined : disabledNote,
      applySpec: { eventId: num(row.id), answer, rate: num(rate) },
    };
  };

  const options: EventPayload["options"] = [
    makeOption(1, row.choice1, row.need1, num(row.rate1), "资源不足，无法选择此项"),
  ];
  const c2 = row.choice2;
  if (c2 !== undefined && c2 !== null && c2 !== 0 && c2 !== "0") {
    options.push(makeOption(2, c2, row.need2, num(row.rate2), "资源不足，无法选择此项"));
  }

  const body = str(row.event).replace(/xxx/g, roleDisplay(data, target.id));
  const payload: EventPayload = {
    title: str(row.title) || "宝物机缘",
    body,
    requiresPlayerChoice: true,
    options,
    successText: "此行有所收获。",
    failureText: "此行不太顺利，所幸性命无忧。",
    details: { targetId: target.id, eventId: num(row.id), eventTitle: str(row.title) },
  };
  return { type: 4, roleIds: [target.id], payload };
};

function fail(ctx: EventContext, packet: EventPacket, text: string): ApplyEventResult & { next?: boolean } {
  void ctx;
  return { ok: false, text, packet };
}

/**
 * type 4 结算器（原作 WTufashijian9.bindAward）：
 * 扣 need → 掷 1..100 <= rate → 取 award{answer}_{s|f} 逐组落盘。
 */
export const baowuApplier: DomainApplier = (ctx, packet, optionId) => {
  const opt = packet.payload?.options.find((o) => o.id === optionId);
  if (!opt) return fail(ctx, packet, "选项不存在。");
  const spec = (opt.applySpec ?? {}) as { eventId?: number; answer?: number; rate?: number };
  const answer = num(spec.answer) || 1;
  const row = tableRow(ctx.deps.config, "lz_bao_event", num(spec.eventId)) as Row | undefined;
  if (!row) return fail(ctx, packet, "事件条目不可用。");
  const costs = opt.cost ?? [];
  for (const c of costs) {
    if (!checkConst(ctx.data, [c.type, c.amount])) return fail(ctx, packet, "资源不足，无法结算。");
  }
  for (const c of costs) {
    if (!useConst(ctx.data, [c.type, c.amount])) return fail(ctx, packet, "资源不足，无法结算。");
  }

  const rate = num(spec.rate);
  const roll = randInt1(ctx.deps.rng, 1, 100);
  const success = roll <= rate;
  const targetId = num(packet.roleIds?.[0]);
  const awardKey = "award" + answer + (success ? "_s" : "_f");
  const textKey = "answer" + answer + (success ? "_s" : "_f");
  const groups = awardGroupsOf(row[awardKey]);

  let changed = false;
  const notes: string[] = [];
  for (const [kind, , count0] of groups) {
    const count = num(count0);
    if (count <= 0) continue;
    if (kind === 8) {
      const got = lootBaowu(ctx, count);
      if (got.length > 0) {
        changed = true;
        const names = got
          .map((id) => {
            const b = ctx.deps.config.row("lz_bao", id) as Row | undefined;
            return b ? str(b.name) : ("宝物#" + id);
          })
          .filter((s) => s !== "");
        notes.push("获得宝物：" + (names.join("、") || got.length + " 件"));
      }
    } else if (kind === 2) {
      addConst(ctx.data, [2, count]);
      changed = true;
      notes.push("仙晶 +" + count);
    } else if (kind === 9) {
      const target = getRole1(ctx.data, targetId);
      if (target) {
        target.anji = num(target.anji) + count;
        changed = true;
        notes.push("暗疾 +" + count);
      }
    } else {
      // 兜底（原文 bindAward 只显式处理 8/2/9；kind 1 在 id=50 的失败档出现，按资源直发处理并登记差异）。
      addConst(ctx.data, [kind, count]);
      changed = true;
      notes.push("资源" + kind + " +" + count);
    }
  }

  const tableText = str(row[textKey]).replace(/xxx/g, roleDisplay(ctx.data, targetId));
  const fallback = success ? (packet.payload?.successText ?? "此行有所收获。") : (packet.payload?.failureText ?? "此行不太顺利。");
  const base = tableText || fallback;
  const text = base + (notes.length > 0 ? "（" + notes.join("；") + "）" : "");
  return { ok: success, wrote: changed, text, packet };
};

export const domain: {
  line: string;
  handlers: Record<number, EventHandler>;
  appliers: Record<number, DomainApplier>;
} = {
  line: "宝物线",
  handlers: { 4: baowuEventHandler },
  appliers: { 4: baowuApplier },
};

export default domain;
