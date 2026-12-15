/**
 * 战斗类事件（P2-B）：6 猎兽、16 切磋、22 除恶。
 *
 * 原文依据（只读反编译 modules/，逐条核对）：
 * - 分发：SJHomeTufa.dealReceive 中 6 -> huntAnimal、16 -> sparringSkills、22 -> chueEvent；
 * - 门槛：lz_event_rate 511（猎兽，rate444/num60）、525（切磋，222/80）、530（除恶，222/150），
 *   经 helpers.passGate 复刻原作求值序（先掷 1..10000 再判 rate -> 总月数 -> 图腾等级）；
 * - 猎兽 SJHomeTufa.huntAnimal：候选 stamp>0 且非胚胎非死亡，按境界降序（XXSJPaixuhun.chanye(3)）
 *   取前 10 再洗牌（XXSJUncleFather.checkSJhpList），候选 >=3 时掷 1..3 人否则 1 人；
 *   平均境界钳 1..88 后在 lz_chita 的 realm_id1<=avg<=realm_id2 中随机一行，数量掷 1..参战人数；
 *   首次（base.liesou 为 0）强制 1 只 lz_chita id=5003。结算 WTufashijian12.endEven：
 *   胜利逐只把 award 第 2、3 段（尸体道具 id、数量）入 kfInfo，award 第 4 段为 6 时第 6 段计入声势；
 *   胜利给每名参战者境界表 s_* 四维中随机 2 项增益，败北给 f_* 中随机 1 项并掷 0..max 记暗伤（anji）；
 * - 切磋 SJHomeTufa.sparringSkills：候选为 sjQcRoleInfo（XXSJUnclelFun.sjQcRoleInfo，
 *   年龄>=12 且 stamp>0 且非胚胎非死亡），随机 1 人；陪练用 lz_name 按陪练性别随机抽姓与名拼成，
 *   年龄在本人 +-20（钳下限 12）、天资与境界在本人 0.8~1.2 倍区间（境界钳 1..88）、
 *   体质等级在本人 0.8~1.2 倍区间（钳 1..12）后取该等级体质行，部位 buwei 随机 1..5 且 [3]=[6]，
 *   四维按陪练境界查 lz_duel 行区间掷取。结算 WTufashijian40.endEven：
 *   胜利记生平 sp15（age）、仙晶 +award（award 在打开窗口时随机取 [5,10,15,20,25]）、声势 +5；
 *   败北扣同额仙晶、声势 -5（钳 0），并按敌方 max 掷 0..max 记暗伤；
 * - 除恶 SJHomeTufa.chueEvent：候选口径同猎兽（前 10 + 洗牌，参战 1..3 人），
 *   用参战者平均年龄/天资/体质等级与最高境界；恶型由 lz_evil_type 的 rate1..rate2 万分段掷取，
 *   敌人年龄/天资/境界/体质按恶型 type 放大（原文公式见本文件 h22），四维按 lz_evil 的恶型 x 境界行掷取。
 *   结算 WTufashijian61.endEven：胜利发该行 award（资源串）并声势 +impetus1；
 *   败北无资源奖、声势 +impetus2（原文即如此相加，不钳下限），败北暗伤掷 1..max；
 *   两型胜负都会给参战者境界表四维增益（胜 2 项 s_*、败 1 项 f_*）。
 *
 * 本地口径（单机化差异，详见回传差异登记）：
 * - 原作是开战斗窗由玩家手动打（WZhandou 交互）；本线保留手操（事件窗内嵌战斗窗逐手打完），
 *   战斗结果经 applyEventOption 的 extra.battle 回传后在本 applier 内落盘；无注入（自动选择/脚本）时
 *   仍由 applier 用 battleFlow.runBattle 自动模拟一场（同一套数值面与注入 rng）；
 * - 敌方四维在处理器阶段按原文区间掷好写入包明细（等价于原作判定阶段就掷好敌人面板），
 *   applier 直接用之开战，包可在测试里确定性复现；
 * - 猎兽首次标记 liesou 的置位时点：原作判定命中即置 1，本线处理器不写盘，改在战斗结算（胜或败）时置 1；
 *   选择暂且搁置（decline）不置位，下次链仍是首次口径；
 * - 切磋败北扣仙晶走本地 useConst 语义（不足则扣到 0，原作用 delConst 同样减后钳 0），声势 -5 钳 0 与原文一致。
 *
 * 契约：处理器命中才产包且不写盘（只消耗注入 rng）；applier 末步才写盘并带 wrote:true；
 * 战败档同样落盘（四维小账、暗伤、声势增减），故 ok 可为 false 但 wrote 必为 true，
 * 幂等闸据此拦下同一包的重复结算。不新增存档分键；缺字段由本模块自补（kfInfo 行等）。
 */
import { runBattle } from "../../battleFlow.js";
import type { FighterStats } from "../../battle.js";
import { evilRealmDrop } from "../../balance.js";
import { resourceLabel } from "../../resourceLabels.js";
import { addConst, addLifeRecord, getRole1, randInt, useConst } from "../../settlement.js";
import type { SaveData } from "../../types.js";
import { num, passGate, roleName, str, totalMonths } from "../helpers.js";
import { tableRow, tableRows } from "../tables.js";
import type {
  DomainApplier, EventContext, EventHandler, EventOption, EventPacket, EventPayload,
} from "../types.js";

/** 猎兽门槛行（lz_event_rate 511）。 */
export const RATE_HUNT_ID = 511;
/** 切磋门槛行（lz_event_rate 525）。 */
export const RATE_SPARRING_ID = 525;
/** 除恶门槛行（lz_event_rate 530）。 */
export const RATE_EVIL_ID = 530;
/** 猎兽首次强制的凶兽行（原作 huntAnimal 写死 5003）。 */
export const FIRST_HUNT_BOSS_ID = 5003;
/** 切磋仙晶彩头取值（原作 WTufashijian40 的 getAward）。 */
export const SPARRING_AWARD_AMOUNTS = [5, 10, 15, 20, 25];
/** 切磋声势增减（原作 WTufashijian40 的 shengshi）。 */
export const SPARRING_IMPETUS = 5;

interface EnemyUnit {
  name: string;
  stats: FighterStats;
  anjiMax: number;
  sourceId: number;
  awardText: string;
}

type AnjiMode = "hunt" | "sparring" | "evil";

function clampInt(v: number, lo: number, hi: number): number {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

/** 闭区间掷数；区间被钳空时取下限（原作对应位置不会出现空区间，本线防呆）。 */
function rollInt(rng: EventContext["deps"]["rng"], lo: number, hi: number): number {
  const a = Math.floor(lo);
  const b = Math.floor(hi);
  if (b < a) return a;
  return randInt(rng, a, b);
}

/**
 * 洗牌：复刻 XXSJUncleFather.checkSJhpList 的下标式（逐个与 0..n 任意下标互换、就地返回）。
 * 原作用 Math.random，本线改注入 rng；从后往前逐位交换，15 人以内无差别敏感。
 */
function shuffleWithRng<T>(rng: EventContext["deps"]["rng"], arr: readonly T[]): T[] {
  const out = [...arr];
  for (let n = 0; n < out.length; n++) {
    const s = Math.floor(rng.next() * (n + 1));
    const tmp = out[n] as T;
    out[n] = out[s] as T;
    out[s] = tmp;
  }
  return out;
}

function clonePacket(packet: EventPacket): EventPacket {
  return {
    ...packet,
    payload: packet.payload ? { ...packet.payload, options: [...packet.payload.options] } : packet.payload,
  };
}

function declineOption(): EventOption {
  return { id: "bt:skip", label: "暂且搁置", detail: "本次不做处置", applySpec: { decline: true } };
}

function optOf(packet: EventPacket, optionId: string): EventOption | undefined {
  return packet.payload?.options.find((o) => o.id === optionId);
}

function statsFromRow(rng: EventContext["deps"]["rng"], row: Record<string, unknown>): FighterStats {
  return {
    att: rollInt(rng, num(row.att1), num(row.att2)),
    hp: rollInt(rng, num(row.hp1), num(row.hp2)),
    def: rollInt(rng, num(row.def1), num(row.def2)),
    speed: rollInt(rng, num(row.speed1), num(row.speed2)),
    bj_rate: num(row.bj_rate), bj_value: num(row.bj_value),
    xx_rate: num(row.xx_rate), xx_value: num(row.xx_value),
    ft_rate: num(row.ft_rate), ft_value: num(row.ft_value),
    mm_rate: num(row.mm_rate), mm_value: num(row.mm_value),
    pf_rate: num(row.pf_rate),
  };
}

function serializeEnemy(e: EnemyUnit): Record<string, unknown> {
  return {
    name: e.name, sourceId: e.sourceId, anjiMax: e.anjiMax, awardText: e.awardText,
    stats: { ...e.stats },
  };
}

function readEnemies(packet: EventPacket): EnemyUnit[] {
  const list = packet.payload?.details?.enemies;
  if (!Array.isArray(list)) return [];
  const out: EnemyUnit[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const s = (r.stats && typeof r.stats === "object" ? r.stats : {}) as Record<string, unknown>;
    out.push({
      name: str(r.name) || "敌方",
      sourceId: num(r.sourceId),
      anjiMax: num(r.anjiMax),
      awardText: str(r.awardText),
      stats: {
        att: num(s.att), hp: num(s.hp), def: num(s.def), speed: num(s.speed),
        bj_rate: num(s.bj_rate), bj_value: num(s.bj_value),
        xx_rate: num(s.xx_rate), xx_value: num(s.xx_value),
        ft_rate: num(s.ft_rate), ft_value: num(s.ft_value),
        mm_rate: num(s.mm_rate), mm_value: num(s.mm_value),
        pf_rate: num(s.pf_rate),
      },
    });
  }
  return out;
}

/** 事件包里的敌势（战斗窗 hand-off 与结算共用；返回副本，不让调用方改到包里的明细）。 */
export function eventEnemiesOf(packet: EventPacket): Array<{ name: string; stats: FighterStats }> {
  return readEnemies(packet).map((e) => ({ name: e.name, stats: { ...e.stats } }));
}

/** 部位 buwei：10 格各掷 1..5，第 3 格等于第 6 格（原文 a[3]=a[6]）。 */
function rollBuwei(rng: EventContext["deps"]["rng"]): Record<number, number> {
  const a: Record<number, number> = {};
  for (let t = 1; t <= 10; t++) a[t] = randInt(rng, 1, 5);
  a[3] = a[6] as number;
  return a;
}

/** 猎兽/除恶候选：stamp>0 且非胚胎非死亡，按境界降序（chanye(3)）取前 10 再洗牌。 */
function huntCandidates(ctx: EventContext): number[] {
  const data = ctx.data;
  const ids = Object.values(data.roleInfo1.objs)
    .filter((r) => num(r.stamp) > 0 && num(r.embryonic) !== 1 && num(r.death) !== 1)
    .map((r) => r.id);
  ids.sort((a, b) => num(getRole1(data, b)?.jinjie) - num(getRole1(data, a)?.jinjie));
  return shuffleWithRng(ctx.deps.rng, ids.slice(0, 10));
}

/** 参战人数口径：候选 >=3 时掷 1..3 取前 N，否则取排序后第 1 人（原文三型同口径）。 */
function pickFighters(rng: EventContext["deps"]["rng"], pool: readonly number[]): number[] {
  if (pool.length >= 3) {
    const n = randInt(rng, 1, 3);
    return pool.slice(0, n);
  }
  return pool.length >= 1 ? [pool[0] as number] : [];
}

/** 库房入账：kfInfo 行不存在则按模板自建（不新增分键）。 */
function addKfInfo(data: SaveData, propId: number, amount: number): void {
  if (propId <= 0 || amount <= 0) return;
  const key = String(propId);
  const cur = data.kfInfo.objs[key];
  if (cur) {
    cur.num = num(cur.num) + amount;
    return;
  }
  const tpl = (data.kfInfo.obj ?? { id: 0, num: 0 }) as { id: number; num: number };
  data.kfInfo.objs[key] = { ...tpl, id: propId, num: amount };
}

/** 尸体道具 award 串拆段：[7, 道具id, 数量, 6, 0, 声势]（生成表里是竖线串，原文加载后为数组）。 */
function parseAwardSegs(text: string): number[] {
  if (!text.includes("|")) return [];
  return text.split("|").map((s) => parseInt(s, 10) || 0);
}

/** 声势增减：positive 直接加；negative 时按 clampZero 决定是否钳 0（切磋败北钳 0，其余按原文相加）。 */
function addImpetus(data: SaveData, delta: number, clampZero: boolean): void {
  const cur = num(data.shijiaInfo.impetus);
  let next = cur + delta;
  if (clampZero && next < 0) next = 0;
  data.shijiaInfo.impetus = next;
}

function addAnji(data: SaveData, roleId: number, amount: number): void {
  const r = getRole1(data, roleId);
  if (!r || amount <= 0) return;
  r.anji = num(r.anji) + amount;
}

const SX_KEYS = ["s_att", "s_hp", "s_def", "s_speed"] as const;
const FX_KEYS = ["f_att", "f_hp", "f_def", "f_speed"] as const;
const SX_MAP: Record<string, string> = { s_att: "att", s_hp: "hp", s_def: "def", s_speed: "speed" };
const FX_MAP: Record<string, string> = { f_att: "att", f_hp: "hp", f_def: "def", f_speed: "speed" };

/**
 * 战后四维小账（WTufashijian12/40/61.endEven 同构）：胜利取境界表 s_* 随机 2 项、败北取 f_* 随机 1 项，
 * 值直接加到 roleInfo2 对应字段。返回各人实际增益（供结果文案）。
 */
function applyStatGains(ctx: EventContext, roleIds: readonly number[], win: boolean): Map<number, Record<string, number>> {
  const gains = new Map<number, Record<string, number>>();
  const baseList: readonly string[] = win ? SX_KEYS : FX_KEYS;
  const map = win ? SX_MAP : FX_MAP;
  const count = win ? 2 : 1;
  for (const id of roleIds) {
    const role = getRole1(ctx.data, id);
    const row2 = ctx.data.roleInfo2.objs[String(id)] as unknown as Record<string, unknown> | undefined;
    const per: Record<string, number> = {};
    gains.set(id, per);
    if (!role || !row2) continue;
    const realm = tableRow(ctx.deps.config, "lz_realm", num(role.jinjie));
    const shuffled = shuffleWithRng(ctx.deps.rng, baseList);
    for (let t = 0; t < count; t++) {
      const key = shuffled[t] as string;
      const field = map[key] as string;
      const gain = realm ? num(realm[key]) : 0;
      row2[field] = num(row2[field]) + gain;
      per[field] = (per[field] ?? 0) + gain;
    }
  }
  return gains;
}

interface SettleHooks {
  anjiMode: AnjiMode;
  onWin: (ctx: EventContext, packet: EventPacket, result: ReturnType<typeof runBattle>) => string;
  onLose: (ctx: EventContext, packet: EventPacket, result: ReturnType<typeof runBattle>) => string;
}

/**
 * 战斗结算共用骨架：跑 battleFlow.runBattle 一场自动战 -> 四维小账 -> 暗伤 -> 型别奖励钩子。
 * 胜或败都算已写盘（小账与暗伤必落），故恒带 wrote:true；ok 反映胜负。
 */
function settleBattle(
  ctx: EventContext, packet: EventPacket, optionId: string,
  kind: "hunt" | "duel" | "evil", hooks: SettleHooks,
): ReturnType<DomainApplier> {
  const opt = optOf(packet, optionId);
  if (!opt) return { ok: false, text: "选项不存在。", packet: clonePacket(packet) };
  if (opt.applySpec?.decline || optionId === "bt:skip") {
    return { ok: true, text: packet.payload?.failureText ?? "暂且搁置。", packet: clonePacket(packet) };
  }
  const roleIds = (packet.roleIds ?? []).filter((id) => typeof id === "number" && id > 0);
  const enemies = readEnemies(packet);
  if (roleIds.length === 0 || enemies.length === 0) {
    return { ok: false, text: "参战者或对手缺失，无法开战。", packet: clonePacket(packet) };
  }
  let result: ReturnType<typeof runBattle>;
  if (ctx.battle) {
    // 手操战斗中继：玩家在战斗窗逐手打完的结果原样结算，这里不再掷第二场。
    result = ctx.battle;
  } else {
    try {
      result = runBattle(ctx.data, ctx.deps, {
        kind, roleIds,
        enemies: enemies.map((e) => ({ name: e.name, stats: e.stats })),
      }, ctx.deps.rng);
    } catch {
      return { ok: false, text: "开战失败，未产生消耗。", packet: clonePacket(packet) };
    }
  }
  const win = result.winner === "role";
  applyStatGains(ctx, roleIds, win);
  // 暗伤：猎兽/切磋败北掷 0..max，除恶败北掷 1..max（原文口径差一处下限）。
  if (!win) {
    const maxv = enemies[0]?.anjiMax ?? 0;
    for (const id of roleIds) {
      const amt = hooks.anjiMode === "evil" ? rollInt(ctx.deps.rng, 1, maxv) : rollInt(ctx.deps.rng, 0, maxv);
      addAnji(ctx.data, id, amt);
    }
  }
  const text = win ? hooks.onWin(ctx, packet, result) : hooks.onLose(ctx, packet, result);
  return { ok: win, wrote: true, text, packet: clonePacket(packet) };
}

function namesOf(data: SaveData, ids: readonly number[]): string {
  return ids.map((id) => roleName(data, id)).join("、");
}

// ---------------- 6 猎兽 ----------------

export const h6: EventHandler = (ctx) => {
  const data = ctx.data;
  const rng = ctx.deps.rng;
  const first = num(data.base.liesou) <= 0;
  // 原文：先掷门槛骰，首次时强制命中（月数/图腾门槛仍判）；passGate 三门槛全过才算普通命中。
  const gate = passGate(ctx, RATE_HUNT_ID);
  if (!gate) {
    if (!first) return null;
    const row = tableRow(ctx.deps.config, "lz_event_rate", RATE_HUNT_ID);
    if (!row) return null;
    if (totalMonths(ctx) < num(row.num) || num(data.jzttInfo.lv) < num(row.guard_lv)) return null;
  }
  const pool = huntCandidates(ctx);
  if (pool.length === 0) return null;
  const fighters = pickFighters(rng, pool);
  if (fighters.length === 0) return null;
  let avg = 0;
  for (const id of fighters) avg += num(getRole1(data, id)?.jinjie);
  avg = clampInt(Math.floor(avg / fighters.length), 1, 88);
  const chitaRows = tableRows(ctx.deps.config, "lz_chita");
  if (chitaRows.length === 0) return null;
  let enemyCount = randInt(rng, 1, fighters.length);
  let filtered = chitaRows.filter((r) => num(r.realm_id1) <= avg && avg <= num(r.realm_id2));
  if (filtered.length === 0) filtered = [...chitaRows];
  let chosen = filtered[randInt(rng, 0, filtered.length - 1)];
  if (first) {
    const frow = tableRow(ctx.deps.config, "lz_chita", FIRST_HUNT_BOSS_ID);
    if (!frow) return null;
    chosen = frow;
    enemyCount = 1;
  }
  if (!chosen) return null;
  const enemies: EnemyUnit[] = [];
  for (let i = 0; i < enemyCount; i++) {
    enemies.push({
      name: str(chosen.name) || "凶兽",
      stats: statsFromRow(rng, chosen as Record<string, unknown>),
      anjiMax: num(chosen.max),
      sourceId: num(chosen.id),
      awardText: str(chosen.award),
    });
  }
  // 输赢账目（第 9 轮 M3-1）：从已掷定的 chosen 行与 award 串直接取展示数字，不新增任何随机调用。
  // award 串：[7, 尸体道具 id, 每只数量, 6, 0, 每只声势]；暗伤败北按 0..max 掷。
  const awardSegs = parseAwardSegs(str(chosen.award));
  const propId = awardSegs[1] ?? 0;
  const perAmount = propId > 0 ? (awardSegs[2] ?? 0) : 0;
  const totalAmount = perAmount * enemyCount;
  const perImpetus = (awardSegs[3] ?? 0) === 6 ? (awardSegs[5] ?? 0) : 0;
  const totalImpetus = perImpetus * enemyCount;
  const propRow = propId > 0 ? tableRow(ctx.deps.config, "lz_prop", propId) : undefined;
  const propName = (propRow ? str(propRow.name) : "") || (propId > 0 ? "兽尸" : "无尸体掉落");
  const enemyRealm = num(chosen.realm_id);
  const anjiMax = enemies[0]?.anjiMax ?? 0;
  const firstMark = first ? "首次猎兽 · 强敌" : "";
  const lootText = totalAmount > 0
    ? propName + " ×" + String(totalAmount)
    : "无尸体掉落";
  const options: EventOption[] = [
    {
      id: "bt:fight6",
      label: "出手猎兽（开战斗窗，逐手打完再结算）",
      detail: "胜得" + lootText + " — 声势 +" + String(totalImpetus)
        + "；败北参战者暗伤 0~" + String(anjiMax),
      rewardPreview: (first ? "首次强敌 · " : "") + (str(chosen.name) || "凶兽")
        + " ×" + String(enemyCount) + "（约" + String(enemyRealm) + "境）",
      applySpec: { fight: true },
    },
    declineOption(),
  ];
  const payload: EventPayload = {
    title: "猎兽",
    body: (first ? "【" + firstMark + "】" : "") + namesOf(data, fighters)
      + " 在林野间围住了 " + String(enemyCount) + " 头" + (str(chosen.name) || "凶兽")
      + "（约" + String(enemyRealm) + "境），可出手猎取尸身。",
    requiresPlayerChoice: true,
    options,
    successText: "猎兽得手，尸体入了库房。",
    // failureText 同时用于「婉拒」与「战败」两态（EventWindow 只有这一个失败位），
    // 故写成中性句；具体胜负与掉落在结算文本里（a6 的 text）承担。
    failureText: "此行未成，且待来日。",
    details: {
      first,
      firstMark,
      avgRealm: avg,
      enemyRealm,
      enemySourceId: num(chosen.id),
      enemyCount,
      lootPropId: propId,
      lootPropName: propName,
      lootAmount: totalAmount,
      impetus: totalImpetus,
      anjiMax,
      enemies: enemies.map(serializeEnemy),
    },
  };
  return { type: 6, roleIds: fighters, payload };
};

export const a6: DomainApplier = (ctx, packet, optionId) => {
  const opt = optOf(packet, optionId);
  if (!opt) return { ok: false, text: "选项不存在。", packet: clonePacket(packet) };
  if (opt.applySpec?.decline || optionId === "bt:skip") {
    return { ok: true, text: packet.payload?.failureText ?? "此行未成，且待来日。", packet: clonePacket(packet) };
  }
  const first = packet.payload?.details?.first === true;
  const finishFirst = () => { if (first) ctx.data.base.liesou = 1; };
  return settleBattle(ctx, packet, optionId, "hunt", {
    anjiMode: "hunt",
    onWin(c, p, result) {
      finishFirst();
      let impetus = 0;
      const got: string[] = [];
      for (const e of readEnemies(p)) {
        const segs = parseAwardSegs(e.awardText);
        const propId = segs[1] ?? 0;
        const amount = segs[2] ?? 0;
        if (propId > 0 && amount > 0) {
          addKfInfo(c.data, propId, amount);
          got.push("尸体x" + String(amount));
        }
        if ((segs[3] ?? 0) === 6) impetus += segs[5] ?? 0;
      }
      if (impetus !== 0) addImpetus(c.data, impetus, false);
      return "猎兽获胜（" + String(result.rounds) + "合）：" + (got.join("、") || "无尸体掉落") + "，声势 +" + String(impetus) + "。";
    },
    onLose(_c, _p, result) {
      finishFirst();
      return "猎兽失手（" + String(result.rounds) + "合）：人且退回，只记四维小账与暗伤，无尸体掉落。";
    },
  });
};

// ---------------- 16 切磋 ----------------

export const h16: EventHandler = (ctx) => {
  const data = ctx.data;
  const rng = ctx.deps.rng;
  if (!passGate(ctx, RATE_SPARRING_ID)) return null;
  const cands = Object.values(data.roleInfo1.objs).filter(
    (r) => num(r.age) >= 12 && num(r.stamp) > 0 && num(r.embryonic) !== 1 && num(r.death) !== 1,
  );
  if (cands.length === 0) return null;
  const target = cands[randInt(rng, 0, cands.length - 1)];
  if (!target) return null;
  const buwei = rollBuwei(rng);
  const sex = randInt(rng, 1, 2);
  let age = randInt(rng, num(target.age) - 20, num(target.age) + 20);
  if (age <= 12) age = 12;
  let zhuyan = 0;
  if (age >= 30) zhuyan = randInt(rng, 1, 100) >= 50 ? 1 : 0;
  const nameRows = tableRows(ctx.deps.config, "lz_name").filter((r) => num(r.sex) === sex);
  let xing = str(target.xing);
  let ming = str(target.ming);
  if (nameRows.length > 0) {
    const i1 = randInt(rng, 0, nameRows.length - 1);
    const i2 = randInt(rng, 0, nameRows.length - 1);
    xing = str(nameRows[i1]?.name1) || xing;
    ming = str(nameRows[i2]?.name2) || ming;
  }
  const enemyName = (xing + ming) || "陪练";
  const tianz = rollInt(rng, Math.floor(0.8 * num(target.tianz)), Math.floor(1.2 * num(target.tianz)));
  const jinjie = clampInt(
    rollInt(rng, Math.floor(0.8 * num(target.jinjie)), Math.floor(1.2 * num(target.jinjie))), 1, 88,
  );
  const bodyRow = tableRow(ctx.deps.config, "lz_body", num(target.body));
  const bodyLv = bodyRow ? num(bodyRow.lv) : 1;
  const m = clampInt(rollInt(rng, Math.floor(0.8 * bodyLv), Math.floor(1.2 * bodyLv)), 1, 12);
  const bodyRows = tableRows(ctx.deps.config, "lz_body").filter((r) => num(r.lv) === m);
  const bodyId = bodyRows.length > 0 ? num(bodyRows[randInt(rng, 0, bodyRows.length - 1)]?.id) : 1;
  const duelRow = tableRow(ctx.deps.config, "lz_duel", jinjie);
  if (!duelRow) return null;
  const stats = statsFromRow(rng, duelRow as Record<string, unknown>);
  const awardAmount = SPARRING_AWARD_AMOUNTS[randInt(rng, 0, SPARRING_AWARD_AMOUNTS.length - 1)] as number;
  const enemy: EnemyUnit = {
    name: enemyName, stats, anjiMax: num(duelRow.max), sourceId: num(duelRow.id), awardText: "",
  };
  const options: EventOption[] = [
    {
      id: "bt:fight16",
      label: "应下切磋（开战斗窗，逐手打完再结算）",
      detail: "胜利得仙晶 " + String(awardAmount) + " 并增声势 " + String(SPARRING_IMPETUS) + "；败北付同额仙晶、声势 -" + String(SPARRING_IMPETUS),
      rewardPreview: "彩头仙晶 " + String(awardAmount) + "，声势 " + String(SPARRING_IMPETUS),
      applySpec: { fight: true, awardAmount },
    },
    declineOption(),
  ];
  const payload: EventPayload = {
    title: "切磋",
    body: roleName(data, target.id) + " 向同道" + enemyName + "发出切磋之邀，对方约在" + String(jinjie) + "境上下，胜负都有彩头往来。",
    requiresPlayerChoice: true,
    options,
    successText: "切下这一场，彼此印证了修为。",
    failureText: "这一场未成，且待来日。",
    details: {
      roleId: target.id,
      enemyName, enemySex: sex, enemyAge: age, enemyZhuyan: zhuyan,
      enemyTianz: tianz, enemyJinjie: jinjie, enemyBody: bodyId, buwei,
      awardAmount, impetus: SPARRING_IMPETUS,
      enemies: [serializeEnemy(enemy)],
    },
  };
  return { type: 16, roleIds: [target.id], payload };
};

export const a16: DomainApplier = (ctx, packet, optionId) => settleBattle(ctx, packet, optionId, "duel", {
  anjiMode: "sparring",
  onWin(c, p) {
    const roleId = num(p.roleIds?.[0]);
    const role = getRole1(c.data, roleId);
    const amount = num(p.payload?.details?.awardAmount);
    if (role) addLifeRecord(c.data, roleId, [15, num(role.age)]);
    if (amount > 0) addConst(c.data, [2, amount]);
    addImpetus(c.data, SPARRING_IMPETUS, false);
    return "切磋获胜：仙晶 +" + String(amount) + "，声势 +" + String(SPARRING_IMPETUS) + "，并记下这场切磋的生平。";
  },
  onLose(c, p) {
    const amount = num(p.payload?.details?.awardAmount);
    if (amount > 0 && !useConst(c.data, [2, amount])) {
      // 本地仙晶不足时扣到零（原文 delConst 同样是减后钳 0 的单机等价面）。
      c.data.base.diamond = Math.max(0, num(c.data.base.diamond) - amount);
    }
    addImpetus(c.data, -SPARRING_IMPETUS, true);
    return "切磋败北：付出仙晶 " + String(amount) + "，声势 -" + String(SPARRING_IMPETUS) + "（不低于零），仍记四维小账。";
  },
});

// ---------------- 22 除恶 ----------------

export const h22: EventHandler = (ctx) => {
  const data = ctx.data;
  const rng = ctx.deps.rng;
  if (!passGate(ctx, RATE_EVIL_ID)) return null;
  const pool = huntCandidates(ctx);
  if (pool.length === 0) return null;
  const fighters = pickFighters(rng, pool);
  if (fighters.length === 0) return null;
  let sumAge = 0;
  let sumTianz = 0;
  let sumBodyLv = 0;
  let maxJinjie = 0;
  for (const id of fighters) {
    const r = getRole1(data, id);
    if (!r) continue;
    sumAge += num(r.age);
    sumTianz += num(r.tianz);
    if (num(r.jinjie) > maxJinjie) maxJinjie = num(r.jinjie);
    const brow = tableRow(ctx.deps.config, "lz_body", num(r.body));
    sumBodyLv += brow ? num(brow.lv) : 0;
  }
  const n = fighters.length;
  const avgAge = Math.floor(sumAge / n);
  const avgTianz = Math.floor(sumTianz / n);
  const avgBodyLv = Math.floor(sumBodyLv / n);
  const roll = randInt(rng, 1, 10000);
  const evilTypes = tableRows(ctx.deps.config, "lz_evil_type");
  const typeRow = evilTypes.find((r) => num(r.rate1) <= roll && roll <= num(r.rate2));
  if (!typeRow) return null;
  const evilType = num(typeRow.type);
  if (evilType <= 0) return null;
  const buwei = rollBuwei(rng);
  const sex = randInt(rng, 1, 2);
  const nameRows = tableRows(ctx.deps.config, "lz_name").filter((r) => num(r.sex) === sex);
  let xing = "";
  let ming = "";
  if (nameRows.length > 0) {
    const i1 = randInt(rng, 0, nameRows.length - 1);
    const i2 = randInt(rng, 0, nameRows.length - 1);
    xing = str(nameRows[i1]?.name1);
    ming = str(nameRows[i2]?.name2);
  }
  const enemyName = (xing + ming) || "恶修";
  const age = rollInt(rng, avgAge, avgAge * evilType);
  let zhuyan = 0;
  if (age >= 30) zhuyan = randInt(rng, 1, 100) >= 80 ? 1 : 0;
  const tianz = rollInt(rng, Math.floor(0.8 * avgTianz), Math.floor(avgTianz * (1 + evilType / 10)));
  // 平衡层：恶修境界区间整体下移 drop 境（默认 0 = 原作 [最高-1, 最高-1+危险级]；
  // PLAYABLE_BALANCE 下移 3 + 每 20 境再多 1，使危险等级与胜率对应，见 balance.ts evilRealmDrop）。
  const realmDrop = evilRealmDrop(maxJinjie);
  const jinjie = clampInt(rollInt(rng, maxJinjie - 1 - realmDrop, maxJinjie - 1 - realmDrop + evilType), 1, 88);
  const sLv = clampInt(rollInt(rng, avgBodyLv - 1, avgBodyLv - 1 + evilType), 1, 12);
  const bodyRows = tableRows(ctx.deps.config, "lz_body").filter((r) => num(r.lv) === sLv);
  const bodyId = bodyRows.length > 0 ? num(bodyRows[randInt(rng, 0, bodyRows.length - 1)]?.id) : 1;
  const evilRow = tableRows(ctx.deps.config, "lz_evil").find(
    (r) => num(r.type) === evilType && num(r.realm_id) === jinjie,
  );
  if (!evilRow) return null;
  const stats = statsFromRow(rng, evilRow as Record<string, unknown>);
  const enemy: EnemyUnit = {
    name: enemyName, stats, anjiMax: num(evilRow.max), sourceId: num(evilRow.id), awardText: str(evilRow.award),
  };
  // 选项说明写成可见的输赢账（原「胜利得资源奖励并增声势」太含糊，玩家无从判断值不值得打）：
  // award 串首段为资源类型、次段为数量；败北按原文照样加 impetus2。
  const awardSegs = parseAwardSegs(str(evilRow.award));
  const winGain = awardSegs.length >= 2 && awardSegs[0] > 0 && awardSegs[1] > 0
    ? resourceLabel(awardSegs[0]) + " " + String(awardSegs[1])
    : "资源奖励";
  const options: EventOption[] = [
    {
      id: "bt:fight22",
      label: "前往除恶（开战斗窗，逐手打完再结算）",
      detail: "胜得" + winGain + "、声势 +" + String(num(evilRow.impetus1))
        + "；败北声势 +" + String(num(evilRow.impetus2)) + "、暗伤 1~" + String(num(evilRow.max)),
      rewardPreview: str(typeRow.name) || ("恶型" + String(evilType)),
      applySpec: { fight: true },
    },
    declineOption(),
  ];
  const payload: EventPayload = {
    title: "除恶",
    body: "坊间传来恶修作祟的消息（" + (str(typeRow.name) || "危险") + "，约" + String(jinjie) + "境）：" + enemyName + "，可遣 " + namesOf(data, fighters) + " 前往。",
    requiresPlayerChoice: true,
    options,
    successText: "恶修伏诛，乡里安宁。",
    failureText: "此事未成，且待来日。",
    details: {
      evilType,
      evilTypeName: str(typeRow.name),
      enemyName, enemySex: sex, enemyAge: age, enemyZhuyan: zhuyan,
      enemyTianz: tianz, enemyJinjie: jinjie, enemyBody: bodyId, buwei,
      awardText: str(evilRow.award),
      impetus1: num(evilRow.impetus1),
      impetus2: num(evilRow.impetus2),
      enemies: [serializeEnemy(enemy)],
    },
  };
  return { type: 22, roleIds: fighters, payload };
};

export const a22: DomainApplier = (ctx, packet, optionId) => settleBattle(ctx, packet, optionId, "evil", {
  anjiMode: "evil",
  onWin(c, p) {
    const awardText = str(p.payload?.details?.awardText);
    const segs = parseAwardSegs(awardText);
    const rtype = segs[0] ?? 0;
    const ramt = segs.length === 2 ? (segs[1] ?? 0) : (segs[1] ?? 0);
    if (rtype > 0 && ramt !== 0) addConst(c.data, [rtype, ramt]);
    const imp = num(p.payload?.details?.impetus1);
    if (imp !== 0) addImpetus(c.data, imp, false);
    return "除恶得手：资源奖励入库，声势 " + (imp >= 0 ? "+" : "") + String(imp) + "。";
  },
  onLose(c, p) {
    // 原文败北同样把 impetus2 相加（不钳下限），本地照此口径。
    const imp = num(p.payload?.details?.impetus2);
    if (imp !== 0) addImpetus(c.data, imp, false);
    return "除恶未成：人且退回，无资源奖励，声势 " + (imp >= 0 ? "+" : "") + String(imp) + "，参战者记四维小账与暗伤。";
  },
});

// ---------------- 领域常量（与既有领域线同形） ----------------

export const domain: {
  line: string;
  handlers: Record<number, EventHandler>;
  appliers: Record<number, DomainApplier>;
} = {
  line: "战斗事件线",
  handlers: { 6: h6, 16: h16, 22: h22 },
  appliers: { 6: a6, 16: a16, 22: a22 },
};

export default domain;
