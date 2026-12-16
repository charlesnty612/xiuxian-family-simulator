/**
 * 本线 9 类成员成长事件的判定处理器（原作 SJHomeTufa 对应函数的可复刻面）。
 * 判定只产出事件包、不落盘数值（选择型在 apply.ts 结算；自动型立即结算）。
 * 门槛统一走 helpers.passGate（lz_event_rate 三门槛），小表走 tables 读取层。
 * 文案均为自撰平替：结构与数值取表，句子不整段照搬原作窗口文案。
 */
import { applyRolePage, checkConst, checkConstAll, getRole1, getRole3, randInt1 } from "../settlement.js";
import type { RoleInfo1Row } from "../types.js";
import {
  STAT_KEYS, aliveUse, candidates, costOf, needCosts, num, pairOf, passGate, pickByRate,
  pickDistinct, pickOne, realmOf, roleName, rollScaled, statFactor, str,
} from "./helpers.js";
import { tableGroup, tableRow, tableRows } from "./tables.js";
import type { EventContext, EventHandler, EventPayload } from "./types.js";

interface TrainingRow { id: number; type: number; name: string; grade: number; value1: number; value2: number; rate1: number; rate2: number }
interface BathRow { id: number; name: string; grade: number; need: string; value: number }
interface PromoteRow { id: number; guard_lv_least: number; name: string; grade: number; rate1: number; rate2: number; num1: number; num2: number }
interface SayingRow { id: number; content: string; grade: number; value1: number; value2: number }

function memberBrief(r: RoleInfo1Row): string { return `${r.xing}${r.ming}`; }

// ---------- 9 体能训练 tinengTrain（lz_event_rate 519） ----------
export const tinengTrainHandler: EventHandler = (ctx) => {
  if (!passGate(ctx, 519)) return null;
  const pool = candidates(ctx.data).filter((r) => r.jinjie >= 1 && r.jinjie <= 22);
  const target = pickOne(ctx.deps.rng, pool);
  if (!target) return null;
  const rows = tableRows<TrainingRow>(ctx.deps.config, "lz_training");
  const show: TrainingRow[] = [];
  for (let t = 1; t <= 4; t++) {
    const group = rows.filter((r) => r.type === t);
    const roll = randInt1(ctx.deps.rng, 1, 10000);
    const hit = group.find((r) => r.rate1 <= roll && roll <= r.rate2);
    if (hit) show.push(hit);
  }
  const realm = realmOf(ctx, target.jinjie);
  const gains: Record<string, number> = {};
  const lines: string[] = [];
  show.forEach((row, i) => {
    const stat = STAT_KEYS[i];
    if (!stat || !realm) return;
    const f = statFactor(realm, stat);
    const lo = Math.floor(row.value1 * f); const hi = Math.floor(row.value2 * f);
    const v = rollScaled(ctx.deps.rng, row.value1, row.value2, f);
    gains[stat] = (gains[stat] ?? 0) + v;
    lines.push(`${row.name}：${stat} +${v}（区间 ${lo}~${hi}）`);
  });
  applyRolePage(ctx.data, gains, target.id);
  const payload: EventPayload = {
    title: "体能训练", body: `${memberBrief(target)} 完成一轮体能训练，气血与身手都有长进。`,
    requiresPlayerChoice: false,
    options: [{ id: "ok", label: "收下成果", rewardPreview: lines.join("；") }],
    successText: lines.join("\n") || "训练完成，体魄略有提升。",
    failureText: "本轮训练强度未达预期，气血仅微增。",
    details: { targetId: target.id, trainingIds: show.map((r) => r.id), gains },
  };
  return { type: 9, roleIds: [target.id], payload };
};

// ---------- 10 药浴 medicinalBath（固定每年 8 月 8 日，窗口独占触发） ----------
export const medicinalBathHandler: EventHandler = (ctx) => {
  const d = ctx.date;
  if (!d || d.month !== 8 || d.day !== 8) return null;
  const pool = candidates(ctx.data).filter((r) => (r.age === 3 || r.age === 6 || r.age === 10) && r.jinjie > 0);
  const target = pickOne(ctx.deps.rng, pool);
  if (!target) return null;
  const rows = tableRows<BathRow>(ctx.deps.config, "lz_bath");
  const realm = realmOf(ctx, target.jinjie);
  const [flo, fhi] = realm ? pairOf(realm.f_flair) : [0, 0];
  const options: EventPayload["options"] = rows.map((row) => {
    const lo = Math.floor(row.value * flo); const hi = Math.floor(row.value * fhi);
    const costs = needCosts(row.need);
    const afford = checkConstAll(ctx.data, costs.map((c) => [c.type, c.amount] as [number, number]));
    return { id: `bath:${row.id}`, label: row.name, detail: `天资 约 ${lo}~${hi}`, cost: costs, rewardPreview: `天资 +${lo}~${hi}`, disabled: !afford, disabledReason: afford ? undefined : "资源不足", applySpec: { bathId: row.id } };
  });
  options.push({ id: "decline", label: "暂缓药浴", detail: "本次不耗资源", rewardPreview: "无收益", applySpec: { decline: true } });
  const payload: EventPayload = {
    title: "药浴调养", body: `到了${target.age}岁的年纪，${memberBrief(target)} 可选一种药浴法门调理根骨。`,
    requiresPlayerChoice: true, options,
    successText: "药力入体，根骨更为通透。", failureText: "今日状态不佳，药浴暂且作罢。",
    details: { targetId: target.id, flo, fhi },
  };
  return { type: 10, roleIds: [target.id], payload };
};

// ---------- 13 指点后辈 teachSon（lz_event_rate 522） ----------
export const teachSonHandler: EventHandler = (ctx) => {
  if (!passGate(ctx, 522)) return null;
  const couples: RoleInfo1Row[] = [];
  const femaleIds = Object.keys(ctx.data.femaleRole.objs);
  if (femaleIds.length > 0) {
    for (const id of femaleIds) {
      const wife = getRole1(ctx.data, id);
      if (!wife || wife.death) continue;
      couples.push(wife);
      const mate = wife.peiou ? getRole1(ctx.data, wife.peiou) : undefined;
      if (mate && !mate.death) couples.push(mate);
    }
  } else {
    // 罗斯特线未注 femaleRole 时回退到全族存活池（口径同原作遍历存活成员）。
    for (const r of candidates(ctx.data)) couples.push(r);
  }
  const elder = pickOne(ctx.deps.rng, couples);
  if (!elder) return null;
  const juniors = candidates(ctx.data).filter((r) => r.jinjie < elder.jinjie && r.tabId > elder.tabId && r.jinjie >= 1);
  if (juniors.length < 3) return null;
  const n = randInt1(ctx.deps.rng, 2, 3);
  let chosen = pickDistinct(ctx.deps.rng, juniors, n);
  if (chosen.length < n) chosen = juniors.slice(0, n);
  const promoteRows = tableRows<PromoteRow>(ctx.deps.config, "lz_promote");
  const guardLv = num(ctx.data.jzttInfo.lv);
  const options = chosen.map((junior, idx) => {
    const roll = randInt1(ctx.deps.rng, 1, 10000);
    const hit = promoteRows.find((r) => r.guard_lv_least <= guardLv && r.rate1 <= roll && roll <= r.rate2);
    return {
      id: `teach:${junior.id}`, label: `指点 ${memberBrief(junior)}`,
      detail: hit ? `${hit.name}（${hit.num1}~${hit.num2} 次月修）` : "普通指点",
      rewardPreview: hit ? `修为次数 +${hit.num1}~${hit.num2}` : "暂无额外收益",
      applySpec: { juniorId: junior.id, promoteId: hit?.id ?? 0, roll },
      _hitName: hit?.name ?? "", _num1: hit?.num1 ?? 0, _num2: hit?.num2 ?? 0, _idx: idx,
    } as unknown as EventPayload["options"][number] & { _hitName: string; _num1: number; _num2: number; _idx: number };
  });
  const payload: EventPayload = {
    title: "长辈指点", body: `${memberBrief(elder)} 愿亲授心得，晚辈中可选一人受教。`,
    requiresPlayerChoice: true,
    options: options.map((o) => ({ id: o.id, label: o.label, detail: (o as unknown as { _hitName: string })._hitName || o.detail, rewardPreview: o.rewardPreview, applySpec: o.applySpec })),
    successText: "晚辈如沐春风，修行思路清晰了许多。", failureText: "此次指点未起波澜。",
    details: { elderId: elder.id, juniorIds: chosen.map((r) => r.id) },
  };
  return { type: 13, roleIds: [elder.id, ...chosen.map((r) => r.id)], payload };
};

// ---------- 20 气运推演 qiyunTuiyanEvent（lz_event_rate 529 → 522? 原作 529） ----------
export const qiyunTuiyanHandler: EventHandler = (ctx) => {
  const gateId = 529;
  if (!passGate(ctx, gateId)) return null;
  const pool = candidates(ctx.data).filter((r) => r.stamp >= 1);
  const target = pickOne(ctx.deps.rng, pool);
  if (!target) return null;
  const payload: EventPayload = {
    title: "气运推演", body: `家主以三百推演点为${memberBrief(target)}推演气运，吉凶成败在此一举。`,
    requiresPlayerChoice: true,
    options: [
      { id: "infer:go", label: "推演一次", cost: [costOf(3, 300)], rewardPreview: "天资与四维按气运档微调（凶档可能为负）", applySpec: { targetId: target.id } },
      { id: "decline", label: "暂不推演", detail: "不耗推演点", applySpec: { decline: true } },
    ],
    successText: "推演落定，气数已明。", failureText: "气运不佳，反噬根基。",
    details: { targetId: target.id, cost: 300 },
  };
  return { type: 20, roleIds: [target.id], payload };
};

// ---------- 24 炼化灵石 lianhuaStone（lz_event_rate 532） ----------
export const lianhuaStoneHandler: EventHandler = (ctx) => {
  if (!passGate(ctx, 532)) return null;
  const needGold = aliveUse(ctx.data) * 50;
  if (!checkConst(ctx.data, [1, needGold])) return null;
  const pool = candidates(ctx.data).filter((r) => r.stamp >= 1);
  if (pool.length === 0) return null;
  const want = randInt1(ctx.deps.rng, 1, 3);
  const chosen = pickDistinct(ctx.deps.rng, pool, want);
  const per = chosen.map((r) => {
    const times = randInt1(ctx.deps.rng, 5, 20);
    return { id: r.id, times, cost: num(getRole3(ctx.data, r.id)?.lsUse) * times };
  });
  const total = per.reduce((s, p) => s + p.cost, 0);
  const options = [
    { id: "refine:go", label: "炼化灵石", cost: [costOf(1, total)], rewardPreview: `${chosen.length} 人各得 5~20 次月修（已掷：${per.map((p) => `${roleName(ctx.data, p.id)}×${p.times}`).join("、")}）`, applySpec: { per } },
    ...(total <= needGold && needGold > 0 ? [] : []),
    { id: "decline", label: "暂不炼化", detail: "不耗灵石", applySpec: { decline: true } },
  ];
  const payload: EventPayload = {
    title: "炼化灵石", body: `全族月耗灵石折合 ${needGold} 灵石，${per.length} 位族人可借灵石冲刷修为。`,
    requiresPlayerChoice: true, options,
    successText: "灵石炼化，修为精进。", failureText: "灵石未化，修为停滞。",
    details: { needGold, per, total },
  };
  return { type: 24, roleIds: chosen.map((r) => r.id), payload };
};

// ---------- 27 古籍语录 gujiyuluFunc（lz_event_rate 535，自动结算） ----------
export const gujiyuluHandler: EventHandler = (ctx) => {
  if (!passGate(ctx, 535)) return null;
  const pool = candidates(ctx.data).filter((r) => r.stamp >= 1 && r.age >= 18);
  const target = pickOne(ctx.deps.rng, pool);
  if (!target) return null;
  const rows = tableRows<SayingRow>(ctx.deps.config, "lz_sayings");
  const saying = pickOne(ctx.deps.rng, rows);
  if (!saying) return null;
  const realm = realmOf(ctx, target.jinjie);
  const gains: Record<string, number> = {};
  const lines: string[] = [];
  for (const stat of STAT_KEYS) {
    const f = statFactor(realm, stat);
    const v = rollScaled(ctx.deps.rng, saying.value1, saying.value2, f);
    gains[stat] = v;
    lines.push(`${stat} +${v}`);
  }
  // 原作 WTufashijian72 为展示窗内即时结算（无选择）；本线沿此口径判定即结算。
  applyRolePage(ctx.data, gains, target.id);
  const payload: EventPayload = {
    title: "古籍语录", body: `${memberBrief(target)} 读到一句箴言，心境随之通明。`,
    requiresPlayerChoice: false,
    options: [{ id: "ok", label: "铭记于心", rewardPreview: `「${str(saying.content)}」 ${lines.join("；")}` }],
    successText: `「${str(saying.content)}」\n${lines.join("；")}`,
    failureText: "箴言未能入心。",
    details: { targetId: target.id, sayingId: saying.id, gains },
  };
  return { type: 27, roleIds: [target.id], payload };
};
// ---------- 21 仙路 xianluEvent（五 kind 由五日期分流，30% 掷骰） ----------
const XIANLU_KIND_BY_DAY: Record<number, number> = { 28: 28, 24: 24, 20: 20, 16: 16, 12: 12 };
/** 原作 sjXianluRoleInfo 门槛：日期 kind → [最低境界, roleInfo3 字段]（SJHomeTufa.xianluEvent / XXSJUnclelFun.sjXianluRoleInfo）。 */
const XIANLU_GATE: Record<number, { jinjie: number; field: string }> = {
  28: { jinjie: 12, field: "gasId" }, 24: { jinjie: 23, field: "gatherId" },
  20: { jinjie: 34, field: "dougieId" }, 16: { jinjie: 45, field: "danX" }, 12: { jinjie: 56, field: "dongtianId" },
};
const XIANLU_TABLE: Record<number, string> = { 28: "lz_gas", 24: "lz_gather", 20: "lz_dougie", 16: "lz_jiedan", 12: "lz_dongtian" };
const XIANLU_TITLES: Record<number, string> = { 28: "仙路·引气", 24: "仙路·凝聚", 20: "仙路·道基", 16: "仙路·结丹", 12: "仙路·洞天" };

function xianluOptions(ctx: EventContext, kind: number, roleId: number): EventPayload["options"] {
  const r3 = getRole3(ctx.data, roleId);
  const lsUse = num(r3?.lsUse);
  const tableName = XIANLU_TABLE[kind];
  const opts: EventPayload["options"] = [];
  if (kind === 28 || kind === 20) {
    const rows = tableRows(ctx.deps.config, tableName);
    const picked: Array<{ id: number }> = [];
    let guard = 0;
    while (picked.length < 4 && guard++ < 200) {
      const hit = pickByRate(ctx.deps.rng, rows as Array<{ rate1: number; rate2: number; id: number }>);
      if (hit && !picked.some((p) => p.id === hit.id)) picked.push(hit);
    }
    picked.sort((a, b) => a.id - b.id);
    for (const row of picked) {
      const full = tableRow(ctx.deps.config, tableName, row.id) as unknown as { name: string; grade: number; need: string; impetus: number };
      const costs = needCosts(full.need);
      const afford = checkConstAll(ctx.data, costs.map((c) => [c.type, c.amount] as [number, number]));
      opts.push({ id: `xianlu:${kind}:${row.id}`, label: full.name, detail: `声望 +${full.impetus}`, cost: costs, rewardPreview: `${full.name}，声望 +${full.impetus}`, disabled: !afford, disabledReason: afford ? undefined : "资源不足", applySpec: { kind, pickId: row.id } });
    }
  } else if (kind === 24 || kind === 12) {
    const numTable = kind === 24 ? "lz_gather_num" : "lz_dongtian_num";
    const tiers = tableRows(ctx.deps.config, numTable);
    const pool = tableRows(ctx.deps.config, tableName) as Array<{ id: number; rate1: number; rate2: number }>;
    for (const tier of tiers) {
      const n = num(tier.num); const val = num(tier.value);
      const cost = lsUse * val;
      let best: { id: number; at: number } | undefined;
      for (let i = 1; i <= n; i++) {
        const hit = pickByRate(ctx.deps.rng, pool);
        if (hit && (!best || hit.id >= best.id)) best = { id: hit.id, at: i };
      }
      const full = best ? tableRow(ctx.deps.config, tableName, best.id) as unknown as { name: string; impetus: number; add: number } : undefined;
      opts.push({ id: `xianlu:${kind}:tier:${num(tier.id)}`, label: `尝试 ${n} 次`, detail: full ? `最得 ${full.name}` : "", cost: [costOf(1, cost)], rewardPreview: full ? `${full.name}（加成 ${num(full.add)}，声望 +${num(full.impetus)}，于第 ${best?.at} 次）` : "", applySpec: { kind, tierId: num(tier.id), pickId: best?.id ?? 0, attempts: n, attemptValue: val } });
    }
  } else if (kind === 16) {
    // 出处：WTufashijian57.ts（kind16 仙路窗，send(1102,…,21) 的 kind=16 分支）：constructor infoList=[12,60,180] 为三档月耗倍率，endEven 中 selIdx 0/1/2 → grade 下限 1/4/5；费用=[1, lsUse*倍率] type1 灵石口径（XXSJUncleFather.checkConst2/useConst）。
    const gradeFloor = [1, 4, 5];
    [12, 60, 180].forEach((mult, idx) => {
      const gf = gradeFloor[idx];
      const ids: number[] = [];
      for (const t of [1, 2, 3]) {
        const group = tableGroup(ctx.deps.config, "lz_jiedan", t, "type").filter((r) => num(r.grade) >= (gf ?? 1));
        const lo = Math.min(...group.map((r) => num(r.rate1)));
        const hi = Math.max(...group.map((r) => num(r.rate2)));
        const roll = randInt1(ctx.deps.rng, lo, hi);
        const hit = group.find((r) => num(r.rate1) <= roll && roll <= num(r.rate2));
        if (hit) ids.push(hit.id);
      }
      const cost = lsUse * mult;
      opts.push({ id: `xianlu:16:tier:${idx}`, label: `凝丹 ${idx + 1} 档`, detail: `消耗 ${cost} 灵石`, cost: [costOf(1, cost)], rewardPreview: ids.join("、"), applySpec: { kind: 16, tierIndex: idx, mult, danIds: ids } });
    });
  }
  opts.push({ id: "decline", label: "暂缓选择", detail: "本次不耗资源", applySpec: { decline: true } });
  return opts;
}

export const xianluHandler: EventHandler = (ctx) => {
  const day = ctx.date?.day ?? ctx.data.base.day;
  const kind = XIANLU_KIND_BY_DAY[day];
  if (!kind) return null;
  const gate = XIANLU_GATE[kind];
  const field = gate.field;
  // 原作 sjXianluRoleInfo：仅排除已故（不过滤胚胎/印记），境界≥门槛且该仙路字段无值才入选。
  const pool = Object.values(ctx.data.roleInfo1.objs).filter((r) => {
    if (r.death) return false;
    if (r.jinjie < gate.jinjie) return false;
    const v = num((getRole3(ctx.data, r.id) as unknown as Record<string, unknown> | undefined)?.[field]);
    return !(v > 0);
  });
  const target = pickOne(ctx.deps.rng, pool);
  if (!target) return null;
  const dice = randInt1(ctx.deps.rng, 0, 100);
  if (dice > 30) return null;
  const payload: EventPayload = {
    title: XIANLU_TITLES[kind] ?? "仙路机缘", body: `${memberBrief(target)} 到了${kind}层境界，仙路开在眼前，可择一而入。`,
    requiresPlayerChoice: true, options: xianluOptions(ctx, kind, target.id),
    successText: "仙路已入，根基更稳。", failureText: "机缘暂且擦肩。",
    details: { targetId: target.id, field, dice },
  };
  return { type: 21, kind, roleIds: [target.id], payload };
};

// ---------- 23 受邀吃席 joinChixi（lz_event_rate 531，礼品档经 lz_prezzie） ----------
export const joinChixiHandler: EventHandler = (ctx) => {
  if (!passGate(ctx, 531)) return null;
  const pool = candidates(ctx.data).filter((r) => r.stamp >= 1);
  const head = pickOne(ctx.deps.rng, pool);
  if (!head) return null;
  const party: RoleInfo1Row[] = [head];
  if (head.peiou) {
    const mate = getRole1(ctx.data, head.peiou);
    if (mate && !mate.death) {
      const roll = randInt1(ctx.deps.rng, 1, 10000);
      if (roll <= 6000) party.push(mate);
    }
  }
  if (head.child.length > 0) {
    const kid = getRole1(ctx.data, head.child[head.child.length - 1]);
    if (kid && !kid.death) {
      const roll = randInt1(ctx.deps.rng, 1, 10000);
      if (roll <= 5000 && kid.age <= 18 && kid.stamp >= 1) party.push(kid);
    }
  }
  const alive = aliveUse(ctx.data);
  const tiers = tableRows(ctx.deps.config, "lz_prezzie");
  const options: EventPayload["options"] = tiers.map((row) => {
    const r2 = row as unknown as { id: number; name: string; need: number; rate1: number; rate2: number; rate3: number; rate4: number };
    const cost = alive * num(r2.need);
    const afford = checkConst(ctx.data, [1, cost]);
    return {
      id: `eat:${r2.id}`, label: r2.name,
      detail: `席面档位约 ${r2.rate1}/${r2.rate2}/${r2.rate3}/${r2.rate4}`,
      cost: [costOf(1, cost)], rewardPreview: "四维按席面档位结算（区间见 lz_eat）",
      disabled: !afford, disabledReason: afford ? undefined : "灵石不足",
      applySpec: { prezzieId: num(r2.id), partyIds: party.map((r) => r.id) },
    };
  });
  options.push({ id: "decline", label: "婉谢赴席", detail: "不耗灵石", applySpec: { decline: true, partyIds: party.map((r) => r.id) } as Record<string, unknown> });
  const payload: EventPayload = {
    title: "受邀吃席", body: `外宗设宴，${party.map((r) => memberBrief(r)).join("、")} 受邀前往，可备礼赴约。`,
    requiresPlayerChoice: true, options,
    successText: "宾主尽欢，四维有所长进。", failureText: "席间无甚收获。",
    details: { headId: head.id, partyIds: party.map((r) => r.id), aliveUse: alive },
  };
  return { type: 23, roleIds: party.map((r) => r.id), payload };
};

// ---------- 28 美梦 damengyichangFunc（固定每年 3 月 3 日，天资最低 2~3 人） ----------
export const damengHandler: EventHandler = (ctx) => {
  const d = ctx.date;
  if (!d || d.month !== 3 || d.day !== 3) return null;
  const pool = candidates(ctx.data);
  if (pool.length <= 10) return null;
  const sorted = [...pool].sort((a, b) => a.tianz - b.tianz);
  const n = randInt1(ctx.deps.rng, 2, 3);
  const front = sorted.slice(0, 5);
  let chosen = pickDistinct(ctx.deps.rng, front, n);
  if (chosen.length < n) chosen = front.slice(0, n);
  // 任意前五子集都符合原作口径（按 tianz 升序后在前 5 中不重复抽 n 人）。
  // 出处：WTufashijian73.ts constructor costAward=[4,5]（type4 神源、每人 5），
  // show 中 costAward[1] = costAward[1] * i.length（按人数倍乘）；btn_2 确认走
  // useConst(costAward, endEven) 先扣费再按 lz_dameng 档加天资，btn_3 取消
  // 直接 sendKv={face:310,…} 关窗，不扣费、不加天资。
  const cost = 5 * chosen.length;
  const afford = checkConst(ctx.data, [4, cost]);
  const payload: EventPayload = {
    title: "美梦一场", body: `夜里几位族人同做了个好梦，心境清明，正可乘势而为。`,
    requiresPlayerChoice: true,
    options: [
      { id: "dream:go", label: "趁势参悟", cost: [costOf(4, cost)], rewardPreview: `${chosen.length} 人天资按美梦档提升`, disabled: !afford, disabledReason: afford ? undefined : "神源不足", applySpec: { chosenIds: chosen.map((r) => r.id) } },
      { id: "decline", label: "好梦留心", detail: "不耗神源", applySpec: { decline: true } },
    ],
    successText: "好梦成真，灵台清明。", failureText: "梦醒无痕。",
    details: { chosenIds: chosen.map((r) => r.id), cost },
  };
  return { type: 28, roleIds: chosen.map((r) => r.id), payload };
};

export const implementedHandlers: Record<number, EventHandler> = {
  9: tinengTrainHandler, 10: medicinalBathHandler, 13: teachSonHandler, 20: qiyunTuiyanHandler,
  21: xianluHandler, 23: joinChixiHandler, 24: lianhuaStoneHandler, 27: gujiyuluHandler, 28: damengHandler,
};
