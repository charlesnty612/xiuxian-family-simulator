/**
 * 对手家族领域事件（P2-B 对外线）：只放 type 30「全员访敌」。
 *
 * 原文依据（只读反编译 modules/SJHomeTufa.ts、WTufashijian77/78/79/80.ts、WZhandou.ts）：
 * - 门槛：SJHomeTufa.allEnemyNumEven 读 lz_event_rate[537]（kind 37 兽潮：rate 111、num 300、guard_lv 0），
 *   三门槛与 helpers.passGate 同口径（先掷 1..10000，再判 rate/总月数/图腾等级）。
 * - 上游生成：findFamilyonStamp（death=0、embryonic=0、stamp>0）按境界降序取前 6 人算平均并钳 1..88，
 *   用 lz_chita 的 realm_id1<=avg<=realm_id2 过滤后每只随机一行，共 6 只（reward 见 WTufashijian77.endEven）。
 * - 消费窗口：WTufashijian77 展示 6 只敌势，给「迎战（lay1/btn_3 → WTufashijian78 选 6 人 → WZhandou）」
 *   与「避战（lay1/btn_2 → sendKv={roleList:[1], typeNext:31} 续链）」两档。
 * - 奖励：WTufashijian77.endEven —— 逐只阵亡凶兽按其 award 发尸体道具并入声势（award[3]==6 时 +award[5]），
 *   一只未死保底 +1 声势；参战者按境界行 s_*（胜）/ f_*（负）加属性，负方每人再掷 0..anjiNum 暗疾。
 *
 * 契约（P1-第二批 §3）：处理器只产包不写盘；applier 末步落盘并返回 wrote:true。
 * 本地口径：原作是开战斗窗由玩家操作；本工程保留手操（事件窗内嵌战斗窗逐手打完），战斗结果经
 * applyEventOption 的 extra.battle 回传再落盘；无注入（自动选择/脚本）时 applier 仍自动模拟一场。
 */
import { runBattle } from "../../battleFlow.js";
import { passGate } from "../helpers.js";
import {
  buildVisitEnemies, chitaAwardOf, visitDefenders, visitEnemyStats,
  type DuishouVisitEnemy,
} from "../../duishou.js";
import { addImpetus } from "../../prestige.js";
import { addProp } from "../../propStore.js";
import { applyRolePage, getRole1, randInt } from "../../settlement.js";
import type {
  ApplyEventResult, DomainApplier, EventBattlePlan, EventContext, EventHandler, EventPacket, EventPayload,
} from "../types.js";

/** 访敌事件编号（原作 dealReceive 30）。 */
export const VISIT_EVENT_TYPE = 30;
/** 门槛行号（lz_event_rate[537]）。 */
export const VISIT_GATE_ID = 537;

/** 四维键映射（WTufashijian77.sxType）。 */
const STAT_OF: Record<string, "att" | "hp" | "def" | "speed"> = {
  s_att: "att", s_hp: "hp", s_def: "def", s_speed: "speed",
  f_att: "att", f_hp: "hp", f_def: "def", f_speed: "speed",
};

export interface VisitDetails {
  enemies: DuishouVisitEnemy[];
  avgRealm: number;
  anjiNum: number;
  sampleIds: number[];
}

function clonePacket(p: EventPacket): EventPacket {
  return { ...p, payload: p.payload ? { ...p.payload, options: [...p.payload.options] } : p.payload };
}

function detailsOf(packet: EventPacket): VisitDetails | null {
  const raw = packet.payload?.details as Partial<VisitDetails> | undefined;
  if (!raw || !Array.isArray(raw.enemies) || raw.enemies.length === 0) return null;
  return {
    enemies: raw.enemies as DuishouVisitEnemy[],
    avgRealm: typeof raw.avgRealm === "number" ? raw.avgRealm : 0,
    anjiNum: typeof raw.anjiNum === "number" ? raw.anjiNum : 0,
    sampleIds: Array.isArray(raw.sampleIds) ? (raw.sampleIds as number[]) : [],
  };
}

/**
 * 处理器（SJHomeTufa.allEnemyNumEven）：只产包、不写盘。
 * 无有印记成员或 lz_chita 无匹配行时返回 null（原文此处会 Math.floor(0/0) 得 NaN，本实现按未命中处理）。
 */
export const visitHandler: EventHandler = (ctx) => {
  const gate = passGate(ctx, VISIT_GATE_ID);
  if (!gate) return null;
  const wave = buildVisitEnemies(ctx.data, ctx.deps);
  if (!wave) return null;
  const first = wave.enemies[0];
  const totalHp = wave.enemies.reduce((n, e) => n + e.hp, 0);
  // 出战名单与结算同口径（最强 6 人）：选项里直接写明我方最高境界，与正文敌势（约 X 境、最高 Y 境）对照。
  const defenders = visitDefenders(ctx.data, ctx.deps, 6);
  const defMaxRealm = defenders.reduce((m, id) => Math.max(m, Number(getRole1(ctx.data, id)?.jinjie ?? 0)), 0);
  const realms = wave.enemies.map((e) => e.realm).filter((r) => r > 0);
  const enemyAvgRealm = realms.length > 0 ? Math.round(realms.reduce((n, r) => n + r, 0) / realms.length) : 0;
  const enemyMaxRealm = realms.length > 0 ? Math.max(...realms) : 0;
  // 全歼声势上限：与 visitApplier 落盘同口径（award[3]===6 时取 award[5]）。
  const fullImpetus = wave.enemies.reduce((n, e) => {
    const award = chitaAwardOf(ctx.deps, e.id);
    return n + (award[3] === 6 ? (award[5] ?? 0) : 0);
  }, 0);
  const enemyText = enemyAvgRealm > 0
    ? "，约 " + String(enemyAvgRealm) + " 境、最高 " + String(enemyMaxRealm) + " 境"
    : "";
  const payload: EventPayload = {
    title: "全员访敌",
    body: "兽潮压境（" + wave.enemies.length + " 只凶兽，为首「" + first.name + "」" + enemyText + "），族中好手请命迎敌。",
    requiresPlayerChoice: true,
    options: [
      {
        id: "fight",
        label: "迎战（开战斗窗，逐手打完再结算）",
        detail: "自动出战最强 " + String(defenders.length) + " 人（最高 " + String(defMaxRealm) + " 境）",
        rewardPreview: "击毙每只得兽尸×1；全歼声势 +" + String(fullImpetus)
          + "；胜则参战者得 2 项属性增益；败则暗伤 0~" + String(wave.anjiNum),
        applySpec: { anjiNum: wave.anjiNum },
      },
      {
        id: "flee",
        label: "避战",
        detail: "闭门避其锋芒，不损一人一物",
      },
    ],
    successText: "兽潮退去。",
    failureText: "兽潮过后，族中一片狼藉。",
    details: {
      enemies: wave.enemies,
      avgRealm: wave.avgRealm,
      anjiNum: wave.anjiNum,
      sampleIds: wave.sampleIds,
      totalHp,
    },
  };
  return { type: VISIT_EVENT_TYPE, kind: 37, roleIds: defenders.length > 0 ? defenders : wave.sampleIds, payload };
};

/**
 * 手操战斗计划（事件窗 → 战斗窗的 hand-off）：只在「迎战」档产出。
 * 出战名单与 applier 同口径（visitDefenders 只读存档排序、不掷 rng），敌势按包明细还原成战斗数值面。
 */
export function visitBattlePlanOf(ctx: EventContext, packet: EventPacket, optionId: string): EventBattlePlan | null {
  if (optionId !== "fight") return null;
  const details = detailsOf(packet);
  if (!details) return null;
  const roleIds = visitDefenders(ctx.data, ctx.deps, 6);
  if (roleIds.length === 0) return null;
  return {
    kind: "visit",
    title: "全员访敌",
    subtitle: "兽潮压境（" + details.enemies.length + " 只凶兽，为首「" + details.enemies[0].name + "」）",
    roleIds,
    enemies: details.enemies.map((e) => ({ name: e.name, stats: visitEnemyStats(e) })),
  };
}

/**
 * 结算器（WTufashijian77.endEven 的数值面）：
 * - 避战（flee）：不写任何数值；
 * - 迎战（fight）：battleFlow.runBattle 自动模拟 → 逐只阵亡凶兽发兽尸 + 声势（0 只则 +1）→
 *   参战者胜得 2 项 s_*、负得 1 项 f_* 并按 anjiNum 掷暗疾。
 */
export const visitApplier: DomainApplier = (ctx, packet, optionId) => {
  const fail = (text: string): ApplyEventResult & { next?: boolean } => ({
    ok: false, text, packet: clonePacket(packet),
  });
  if (optionId === "flee") {
    return { ok: true, text: "全族闭门避战，兽潮自去（未损人丁）。", packet: clonePacket(packet) };
  }
  if (optionId !== "fight") return fail("选项不存在。");
  const details = detailsOf(packet);
  if (!details) return fail("敌势不明，未能出战。");
  const roleIds = visitDefenders(ctx.data, ctx.deps, 6);
  if (roleIds.length === 0) return fail("族中无可战之人，只得避战。");

  const spec = {
    kind: "visit" as const,
    roleIds,
    enemies: details.enemies.map((e) => ({ name: e.name, stats: visitEnemyStats(e) })),
  };
  // 手操战斗中继：玩家在战斗窗打完的结果原样结算；无注入时自动模拟一场。
  const result = ctx.battle ?? runBattle(ctx.data, ctx.deps, spec, ctx.deps.rng);
  const win = result.winner === "role";
  const lines: string[] = [];

  // 兽尸与声势：逐只阵亡凶兽（WZhandou.fun 第二参数 = 死亡单位清单）
  let impetus = 0;
  const loot: Array<{ id: number; num: number }> = [];
  for (const ix of result.deadEnemyIndexes) {
    const enemy = details.enemies[ix];
    if (!enemy) continue;
    const award = chitaAwardOf(ctx.deps, enemy.id);
    const propId = award[1] ?? 0;
    const propNum = award[2] ?? 0;
    if (propId > 0 && propNum > 0) {
      addProp(ctx.data, propId, propNum);
      loot.push({ id: propId, num: propNum });
    }
    if (award[3] === 6 && (award[5] ?? 0) > 0) impetus += award[5] ?? 0;
  }
  if (result.deadEnemyIndexes.length <= 0) impetus = 1;
  if (impetus > 0) addImpetus(ctx.data, impetus);
  if (loot.length > 0) lines.push("兽尸 " + loot.reduce((n, l) => n + l.num, 0) + " 件入库存");
  lines.push("声势 +" + impetus);

  // 参战者属性（WTufashijian77.endEven：胜 2 项 s_*、负 1 项 f_*；负方再掷暗疾）
  const sx: Array<{ id: number; attrs: string[]; anji: number }> = [];
  for (const rid of roleIds) {
    const r1 = getRole1(ctx.data, rid);
    if (!r1) continue;
    const realm = ctx.deps.config.row("lz_realm", r1.jinjie);
    const keys = win ? ["s_att", "s_hp", "s_def", "s_speed"] : ["f_att", "f_hp", "f_def", "f_speed"];
    const gains: string[] = [];
    for (let t = 0; t < (win ? 2 : 1); t++) {
      const key = keys[t];
      const v = realm ? Number((realm as unknown as Record<string, unknown>)[key] ?? 0) : 0;
      if (!Number.isFinite(v) || v <= 0) continue;
      applyRolePage(ctx.data, { [STAT_OF[key]]: v }, rid);
      gains.push(STAT_OF[key] + " +" + v);
    }
    let anji = 0;
    if (!win) {
      anji = randInt(ctx.deps.rng, 0, Math.max(0, details.anjiNum));
      if (anji > 0) r1.anji = Number(r1.anji ?? 0) + anji;
    }
    if (gains.length > 0 || anji > 0) {
      sx.push({ id: rid, attrs: gains, anji });
      const name = (r1.xing ?? "") + (r1.ming ?? "");
      lines.push(name + (gains.length > 0 ? "：" + gains.join("、") : "") + (anji > 0 ? "（暗疾 +" + anji + "）" : ""));
    }
  }

  const head = win
    ? "全族迎战得胜，兽潮溃散"
    : "全族迎战失利，兽潮虽退，族中受创";
  const text = head + "：" + lines.join("；") + "。";
  return { ok: win, wrote: true, text, packet: clonePacket(packet) };
};

export const domain: {
  line: string;
  handlers: Record<number, EventHandler>;
  appliers: Record<number, DomainApplier>;
} = {
  line: "对手家族",
  handlers: { [VISIT_EVENT_TYPE]: visitHandler },
  appliers: { [VISIT_EVENT_TYPE]: visitApplier },
};

export default domain;
