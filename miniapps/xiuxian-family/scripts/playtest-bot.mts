/**
 * 无头试玩机器人（Playtest Bot）—— M1 节奏与开局钩子的量化基线。
 *
 * 两种玩家代理，同一开局（只有老祖 + 族谱一代 + 图腾，与真实新档一致），跑 0→N 年（默认 150 年）：
 * - idle   ：只让时间流走 + 事件按界面首个可选项结清（不整理功法/仙峰/产业/丹道）；
 * - active ：idle + 玩家会做的例行管理：每月功法一键 / 仙峰一键 / 宝物自动装备 / 产业扩建与岗位，
 *            炼丹窗解锁后点「丹道入门」「免费晋一品」并选丹方结算；岁首迎请可负担的神物；
 *            每日探索祖地（真实自然日一次，长跑只触发一次）并用黑曜宝玉升大阵。
 *
 * 与真实 App 对齐的关键点（旧 pace 探针没有的）：
 * - 使用 main.tsx 同一份 PLAYABLE_BALANCE（configureBalance）；
 * - 每日按总月数跑 detectUnlocks 登记 openIcon（炼丹/制符/炼器/武比等解锁与真实 App 同口径）；
 * - 事件按包内 onApply 同一路径 applyEventOption 走完多步链（相遇→婚礼、孕育→刷新…）。
 *
 * 运行：
 *   npx vite-node scripts/playtest-bot.mts active 150
 *   npx vite-node scripts/playtest-bot.mts idle 150
 * 产出：tests/evidence/playtest/bot-<strategy>.json（可由 BOT_OUT 覆盖）。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  defaultGameConfig, createSeededRandom, MemoryStorage, getRole1,
} from "../src/core/index.js";
import { configureBalance, PLAYABLE_BALANCE } from "../src/core/balance.js";
import { GameSession } from "../src/app/GameSession.js";
import {
  rollAncestor, createAncestor, commitGeneration, completeOpening, rollGeneration, totemChoices,
} from "../src/core/roster.js";
import { applyEventOption } from "../src/core/events/index.js";
import type { EventPacket } from "../src/core/events/types.js";
import { subscribeEvents } from "../src/ui/shell/eventBus.js";
import { autoChoiceId, autoLeaveOptionId } from "../src/ui/shell/autoPick.js";
import { gongfaFenpei } from "../src/core/gongfa.js";
import { fenpeiXianfengSorted } from "../src/core/peak.js";
import { initEstateRoleset, unlockEstateSlot } from "../src/core/estate.js";
import { autoAssignBaowu } from "../src/core/baowu.js";
import { detectUnlocks } from "../src/ui/shell/unlock.js";
import { checkWubiInfoAdd } from "../src/core/wubi.js";
import { familyGoals } from "../src/core/goals.js";
import { ensureLiandanState, pillRows, settleLiandan, togglePill, liandanCandidates, liandanUpCandidates, beginLiandan, promoteLiandan } from "../src/core/liandan.js";
import { isShenwuUnlocked, receiveShenwu, shenwuOffers } from "../src/core/shenwu.js";
import { exploreBlockReason, exploreZudi, ZUDI_OPEN_ID } from "../src/core/zudi.js";
import { upgradeDazhen } from "../src/core/facility.js";
// 第 4 批 R20：可选志向探针（BOT_FACTION=wealth|dao；默认空 = 不选志向，四组基线逐字节不变）。
import { FACTION_OPEN_YEAR, factionChoose } from "../src/core/faction.js";
import {
  LILIAN_OPEN_ID, activeRuns, dispatchRecommendedBatchLilian, returnedRuns, settleAndRedispatchLilian,
} from "../src/core/lilian.js";

configureBalance(PLAYABLE_BALANCE);

const STRATEGY = (process.argv[2] ?? "active") as "idle" | "active";
const YEARS = Number(process.argv[3] ?? 150);
const DAYS = YEARS * 360;
const SEED = Number(process.env.BOT_SEED ?? 20261213);
const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.BOT_OUT
  ? resolve(process.env.BOT_OUT)
  : resolve(HERE, "../tests/evidence/playtest/bot-" + STRATEGY + ".json");

const storage = new MemoryStorage();
const session = new GameSession({ storage, rng: createSeededRandom(SEED) });
const data = session.data;
const config = defaultGameConfig;
const deps = { config, rng: createSeededRandom(777001) };
// 第 11 轮：历练批量调度代理分支（默认关闭，保证既有四组证据 0 diff）。
// 独立 rng，避免历练结算扰动事件随机序列，便于隔离观察历练奖励是否膨胀。
const LILIAN_ON = process.env.BOT_LILIAN === "1";
// 第 4 批 R20：家族志向遥测（BOT_FACTION=wealth|dao）。默认关闭；开启后模拟玩家在进入第 30 年第一天定志。
const FACTION = process.env.BOT_FACTION ?? "";
let factionChosen = false;
let factionPick: ReturnType<typeof factionChoose> | null = null;
const lilianDeps = { config, rng: createSeededRandom(Number(process.env.BOT_LILIAN_SEED ?? 990011)) };
const lilianStats = {
  activated: false, dispatchAttempts: 0, settleRedispatchAttempts: 0,
  teamsDispatched: 0, membersDispatched: 0, teamsSettled: 0, baoGained: 0,
};
const preview = rollAncestor(config, createSeededRandom(SEED));
createAncestor(data, deps, { ...preview, xing: "王", ming: "玄德" });
commitGeneration(data, rollGeneration(config, createSeededRandom(778)));
const choices = totemChoices(config);
completeOpening(data, deps, Number((choices[0] as { id?: unknown } | undefined)?.id ?? 201));

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const aliveRows = () => Object.values(data.roleInfo1.objs).filter((r) => !num(r.death) && !num(r.embryonic));
const aliveCount = () => aliveRows().length;
const maxJinjie = () => aliveRows().reduce((m, r) => Math.max(m, num(r.jinjie)), 0);
const roleName = (id: number) => {
  const r = getRole1(data, id);
  return r ? String(r.xing ?? "") + String(r.ming ?? "") : "#" + id;
};
const realmName = (jinjie: number) => String((config.row("lz_realm", jinjie) as { name?: unknown } | undefined)?.name ?? ("境界" + jinjie));
const totalBaowu = () => Object.values((data.baowuInfo?.objs ?? {}) as Record<string, { num?: unknown }>)
  .reduce((s, r) => s + num(r?.num), 0);

interface Milestone { day: number; year: number; min1x: number; min2x: number }
const MILESTONE_KEYS = [
  "firstEvent", "firstChoiceEvent", "firstBreakthrough", "firstRealm5", "firstRealm10",
  "firstRealm20", "firstRealm30", "firstRealm40",
  "firstMarriage", "firstEmbryoEvent", "firstBirth",
  "firstUnlockAlchemy", "firstAlchemyEvent", "firstUnlockTalisman", "firstTalismanEvent",
  "firstUnlockForging", "firstForgingEvent", "firstUnlockWubi", "firstWubiPair", "firstWubiBattle",
  "firstUnlockAdventure", "firstAdventureEvent", "firstBattle", "firstBattleWin",
  "alive5", "alive10", "alive20", "alive39",
  "gold1e5", "gold1e6", "gold1e7", "gold1e8",
  "firstEstateBuild", "firstGoalStage", "firstPillCraft", "firstAlchemyBegin",
  "firstShenwuEvent", "firstShenwuReceive", "firstZudiExplore", "firstDazhenUpgrade",
] as const;
type MilestoneKey = (typeof MILESTONE_KEYS)[number];
const milestones: Record<MilestoneKey, Milestone | null> = Object.fromEntries(
  MILESTONE_KEYS.map((k) => [k, null]),
) as Record<MilestoneKey, Milestone | null>;

let cumMs = 0; // 1x 名义真实时长（ms）：日步长表 ms/天，不含事件弹窗停表
let lastYear = 1;
let yearStartMs = 0;
let curYearStats = {
  year: 1, aliveStart: 0, maxJinjieStart: 0, openStart: 0, goldStart: 0,
  events: 0, choiceEvents: 0, breakthroughs: 0, births: 0, weddings: 0, unlocks: 0, builds: 0,
  battles: 0, battleWins: 0, pills: 0, beats: 0, goldAddEnd: 0, goldZeroDays: 0,
};
let eventsTotal = 0;
let choiceEventsTotal = 0;
let eventsByType: Record<string, number> = {};
let battles = { attempts: 0, wins: 0, losses: 0, byType: {} as Record<string, { attempts: number; wins: number }> };
const beats: Array<{ kind: string; day: number; min1x: number; min2x: number; text: string }> = [];
const perYear: Array<Record<string, unknown>> = [];
const unlockLog: Array<{ day: number; min1x: number; id: number; name: string }> = [];
const battleLog: Array<{ day: number; type: number; win: boolean; text: string }> = [];
const packets: EventPacket[] = [];
const unsub = subscribeEvents((p) => { packets.push(p as unknown as EventPacket); });

function hit(key: MilestoneKey, cond: boolean, day: number): void {
  if (cond && milestones[key] === null) {
    milestones[key] = { day, year: data.base.year, min1x: +(cumMs / 60000).toFixed(2), min2x: +(cumMs / 120000).toFixed(2) };
  }
}

function addBeat(kind: string, day: number, text: string): void {
  beats.push({ kind, day, min1x: +(cumMs / 60000).toFixed(2), min2x: +(cumMs / 120000).toFixed(2), text });
  curYearStats.beats += 1;
  if (kind === "breakthrough") curYearStats.breakthroughs += 1;
  if (kind === "birth") curYearStats.births += 1;
  if (kind === "wedding") curYearStats.weddings += 1;
  if (kind === "unlock") curYearStats.unlocks += 1;
  if (kind === "build") curYearStats.builds += 1;
  if (kind === "battleWin") curYearStats.battleWins += 1;
  if (kind === "pill") curYearStats.pills += 1;
}

let prevJinjie = new Map<number, number>();
let prevEmbryo = new Set<string>();
let goalDone = 0;
let wubiSeen = false;

function finalizeYear(nextYear: number): void {
  const dull = curYearStats.breakthroughs === 0 && curYearStats.births === 0 && curYearStats.weddings === 0
    && curYearStats.unlocks === 0 && curYearStats.builds === 0 && curYearStats.battles === 0 && curYearStats.beats === 0;
  const progressDull = curYearStats.breakthroughs === 0 && curYearStats.births === 0 && curYearStats.unlocks === 0
    && curYearStats.builds === 0;
  perYear.push({
    year: curYearStats.year,
    min1x: +(yearStartMs / 60000).toFixed(2),
    aliveStart: curYearStats.aliveStart,
    aliveEnd: aliveCount(),
    maxJinjieStart: curYearStats.maxJinjieStart,
    maxJinjieEnd: maxJinjie(),
    goldStart: curYearStats.goldStart,
    gold: num(data.base.gold),
    goldAdd: num(data.base.goldAdd),
    shenyuan: num(data.base.shenyuan),
    diamond: num(data.base.diamond),
    openCount: (data.base.openIcon as unknown[]).length,
    events: curYearStats.events,
    choiceEvents: curYearStats.choiceEvents,
    breakthroughs: curYearStats.breakthroughs,
    births: curYearStats.births,
    weddings: curYearStats.weddings,
    unlocks: curYearStats.unlocks,
    builds: curYearStats.builds,
    battles: curYearStats.battles,
    battleWins: curYearStats.battleWins,
    beats: curYearStats.beats,
    dull,
    progressDull,
  });
  lastYear = nextYear;
  yearStartMs = cumMs;
  curYearStats = {
    year: nextYear, aliveStart: aliveCount(), maxJinjieStart: maxJinjie(),
    openStart: (data.base.openIcon as unknown[]).length, goldStart: num(data.base.gold),
    events: 0, choiceEvents: 0, breakthroughs: 0, births: 0, weddings: 0, unlocks: 0, builds: 0,
    battles: 0, battleWins: 0, pills: 0, beats: 0, goldAddEnd: 0, goldZeroDays: 0,
  };
}

function runUnlocks(day: number): void {
  const base = data.base;
  const months = 12 * (num(base.year) - 1) + num(base.month);
  const det = detectUnlocks(data, months, config);
  for (const row of det.toRegister) {
    const list = base.openIcon as number[];
    if (list.includes(row.id)) continue;
    list.push(row.id);
    unlockLog.push({ day, min1x: +(cumMs / 60000).toFixed(2), id: row.id, name: String((row as { name?: unknown }).name ?? "") });
    addBeat("unlock", day, "解锁功能：" + String((row as { name?: unknown }).name ?? row.id));
    if (row.id === 100004) hit("firstUnlockAlchemy", true, day);
    if (row.id === 100006) hit("firstUnlockTalisman", true, day);
    if (row.id === 100008) hit("firstUnlockForging", true, day);
    if (row.id === 100011) hit("firstUnlockAdventure", true, day);
    if (row.id === 100015) {
      hit("firstUnlockWubi", true, day);
      checkWubiInfoAdd(data, deps);
    }
  }
}

/** 第 11 轮 opt-in 代理：历练解锁后，每月按推荐阵容一键派满；有归来队伍先结算并再派。 */
function lilianActions(): void {
  if (!LILIAN_ON || STRATEGY !== "active") return;
  try {
    if (!(data.base.openIcon as number[] | undefined)?.includes(LILIAN_OPEN_ID)) return;
    lilianStats.activated = true;
    if (returnedRuns(data).length > 0) {
      const baoBefore = totalBaowu();
      const res = settleAndRedispatchLilian(data, lilianDeps);
      lilianStats.settleRedispatchAttempts += 1;
      if (res.ok) {
        lilianStats.teamsSettled += res.settledCount;
        lilianStats.baoGained += Math.max(0, totalBaowu() - baoBefore);
        lilianStats.teamsDispatched += res.dispatched.length;
        lilianStats.membersDispatched += res.memberTotal;
      }
    } else {
      const res = dispatchRecommendedBatchLilian(data, lilianDeps);
      lilianStats.dispatchAttempts += 1;
      if (res.ok) {
        lilianStats.teamsDispatched += res.dispatched.length;
        lilianStats.membersDispatched += res.memberTotal;
      }
    }
  } catch { /* 代理动作失败不中止 */ }
}

function monthlyActions(day: number): void {
  if (STRATEGY !== "active") return;
  try { gongfaFenpei(data, deps); } catch { /* 代理动作失败不中止 */ }
  try { fenpeiXianfengSorted(data, deps); } catch { /* 同上 */ }
  try { autoAssignBaowu(data, deps); } catch { /* 同上 */ }
  // 真实玩家会点「扩建」：能扩就扩，扩不动就算了
  for (const eid of [101, 102, 103, 104, 105, 106, 107]) {
    for (let slot = 1; slot <= 6; slot++) {
      try {
        const r = unlockEstateSlot(data, deps, eid, slot);
        if (r.ok) {
          addBeat("build", day, "扩建产业：" + eid + " 槽 " + slot);
          hit("firstEstateBuild", true, day);
        }
      } catch { /* 同上 */ }
    }
  }
  try { initEstateRoleset(data, deps); } catch { /* 同上 */ }
  try {
    // 炼丹窗在解锁前打不开：只有 openIcon 登记了 100004 才做丹道操作
    if ((data.base.openIcon as number[] | undefined)?.includes(100004)) {
      const ld = ensureLiandanState(data);
      // 真实玩家打开炼丹窗：有人可晋品就点免费晋一品（点到不能再晋）；丹力不够时点「丹道入门」（免费，+1 丹力/人）
      for (const r of liandanUpCandidates(data, config)) {
        for (let i = 0; i < 12; i++) {
          if (!promoteLiandan(data, deps, r.id, { paid: false }).ok) break;
        }
      }
      if (ld.danli < 40) {
        for (const r of liandanCandidates(data)) {
          if (ld.danli >= 40) break;
          const res = beginLiandan(data, deps, r.id);
          if (res.ok) hit("firstAlchemyBegin", true, day);
        }
      }
      if (ld.danli > 0 && ld.pos.length === 0) {
        for (const p of pillRows(config)) {
          if (ld.pos.length >= 6) break;
          const t = togglePill(data, config, p.id);
          if (!t.ok) break;
        }
      }
      const r = settleLiandan(data, deps);
      if (r.ok && r.xlChanged) {
        addBeat("pill", day, "炼丹加成生效：" + r.text.slice(0, 40));
        hit("firstPillCraft", true, day);
      }
    }
    // 天降神物：解锁后每年显现 6 件，免费档必领、付费档仙晶够就领
    if (isShenwuUnlocked(data)) {
      for (const offer of shenwuOffers(data, deps)) {
        if (offer.you > 0) continue;
        const res = receiveShenwu(data, deps, offer.row.id);
        if (res.ok) {
          hit("firstShenwuReceive", true, day);
          addBeat("shenwu", day, "迎请神物：" + offer.row.name);
        }
      }
    }
    // 大阵：解锁后黑曜宝玉够就升阶
    if ((data.base.openIcon as number[] | undefined)?.includes(100013)) {
      for (const type of [1, 2, 3, 4]) {
        for (let i = 0; i < 20; i++) {
          const r = upgradeDazhen(data, deps, type);
          if (!r.ok) break;
          hit("firstDazhenUpgrade", true, day);
          addBeat("dazhen", day, "大阵升阶：第 " + type + " 阵 → " + r.lv + " 级");
        }
      }
    }
  } catch { /* 同上 */ }
  lilianActions();
}

/** 每日动作（active）：祖地每日可探索一次，解锁且有人达到境界门槛就出发。 */
function dailyActions(day: number): void {
  if (STRATEGY !== "active") return;
  try {
    if (!(data.base.openIcon as number[] | undefined)?.includes(ZUDI_OPEN_ID)) return;
    if (exploreBlockReason(data, deps) !== null) return;
    const r = exploreZudi(data, deps);
    if (r.ok) {
      hit("firstZudiExplore", true, day);
      if (!milestones.firstZudiExplore || milestones.firstZudiExplore.day === day) {
        addBeat("zudi", day, "探索祖地，得黑曜宝玉 " + r.gain);
      }
    }
  } catch { /* 同上 */ }
}

let packetsHandled = 0;
for (let day = 1; day <= DAYS; day++) {
  const stepMs = session.clock.currentDayStepCentiseconds() * 10;
  cumMs += stepMs;
  session.advanceDays(1);

  // 第 4 批 R20：志向探针（BOT_FACTION 为空时不触发；定志会即时重算全族 expDay 与月收）。
  if (FACTION && !factionChosen && data.base.year >= FACTION_OPEN_YEAR) {
    factionChosen = true;
    factionPick = factionChoose(data, FACTION, config);
  }

  if (data.base.year !== lastYear) finalizeYear(num(data.base.year));
  if (day % 30 === 0) monthlyActions(day);

  runUnlocks(day);
  dailyActions(day);

  // 角色境界突破检测（按天快照比对，含新生儿/配偶入表）
  const aliveNow = new Set<number>();
  for (const r of aliveRows()) {
    const id = num(r.id);
    aliveNow.add(id);
    const j = num(r.jinjie);
    const prev = prevJinjie.get(id);
    if (prev !== undefined && j > prev && j > 0) {
      hit("firstBreakthrough", true, day);
      addBeat("breakthrough", day, roleName(id) + " → " + realmName(j));
    }
    if (prev === undefined || j > prev) prevJinjie.set(id, j);
  }
  for (const id of [...prevJinjie.keys()]) if (!aliveNow.has(id)) prevJinjie.delete(id);

  // 出生检测：胚胎离表且成员在世
  const embryoNow = new Set(Object.keys(data.embryonicRole.objs));
  for (const id of prevEmbryo) {
    if (embryoNow.has(id)) continue;
    const r = getRole1(data, Number(id));
    if (r && !num(r.death)) {
      hit("firstBirth", true, day);
      addBeat("birth", day, roleName(Number(id)) + " 出世");
      // 新生儿初始境界也记入 prev，防止把出生自带境界误计为突破
      prevJinjie.set(Number(id), num(r.jinjie));
    }
  }
  prevEmbryo = embryoNow;

  // 事件处理（出生公告包 + 当日链可能同一天多包）
  while (packets.length > 0) {
    const packet = packets.shift()!;
    packetsHandled += 1;
    const type = num(packet.type);
    eventsTotal += 1;
    curYearStats.events += 1;
    eventsByType[String(type)] = (eventsByType[String(type)] ?? 0) + 1;
    hit("firstEvent", true, day);
    if (type === 14) hit("firstAlchemyEvent", true, day);
    if (type === 17) hit("firstTalismanEvent", true, day);
    if (type === 31) hit("firstForgingEvent", true, day);
    if (type === 21) hit("firstAdventureEvent", true, day);
    if (type === 3 && packet.payload?.requiresPlayerChoice !== false) hit("firstEmbryoEvent", true, day);
    if (type === 33) hit("firstShenwuEvent", true, day);

    const pl0 = packet.payload;
    if (!pl0) continue;
    if (pl0.requiresPlayerChoice === false) continue;
    choiceEventsTotal += 1;
    curYearStats.choiceEvents += 1;
    hit("firstChoiceEvent", true, day);

    let cur: EventPacket = packet;
    let lastRes: ReturnType<typeof applyEventOption> | null = null;
    let pickedId = "";
    for (let guard = 0; guard < 10; guard++) {
      const pl = cur.payload;
      if (!pl || pl.requiresPlayerChoice === false) break;
      const opts = pl.options.filter((o) => o && !o.disabled);
      if (opts.length === 0) break;
      const autoLeave = autoLeaveOptionId(cur as unknown as Parameters<typeof autoLeaveOptionId>[0]);
      const auto = autoChoiceId(cur as unknown as Parameters<typeof autoChoiceId>[0]);
      const optId = autoLeave && opts.some((o) => o.id === autoLeave)
        ? autoLeave
        : STRATEGY === "active" ? (auto && opts.some((o) => o.id === auto) ? auto : opts[0]!.id) : opts[0]!.id;
      const chosen = pl.options.find((o) => o.id === optId);
      pickedId = optId;
      const res = applyEventOption({ data, deps, date: session.getDate() }, cur, optId);
      lastRes = res;
      if (res.next) { cur = res.packet; continue; }
      // 战斗类：6/16/22/30 的「出手档」结算 ok=胜、wrote=true
      if ([6, 16, 22, 30].includes(type) && chosen && chosen.applySpec?.decline !== true) {
        const win = res.ok === true && res.wrote === true;
        battles.attempts += 1;
        if (!battles.byType[String(type)]) battles.byType[String(type)] = { attempts: 0, wins: 0 };
        battles.byType[String(type)]!.attempts += 1;
        curYearStats.battles += 1;
        hit("firstBattle", true, day);
        if (win) {
          battles.wins += 1;
          battles.byType[String(type)]!.wins += 1;
          curYearStats.battleWins += 1;
          hit("firstBattleWin", true, day);
          addBeat("battleWin", day, "战斗胜利（" + type + "）：" + res.text.slice(0, 40));
        } else {
          battles.losses += 1;
        }
        battleLog.push({ day, type, win, text: res.text });
        break;
      }
      // 缘分末步：成婚档（tier 1 普通 / 3 盛大）且成功
      if (type === 1 && optId.startsWith("wed:")) {
        const tier = num(chosen?.applySpec?.tier);
        if ((tier === 1 || tier === 3) && res.ok) {
          hit("firstMarriage", true, day);
          addBeat("wedding", day, "婚事已定（档 " + tier + "）");
        }
      }
      break;
    }
    void pickedId; void lastRes; void packetsHandled;
  }

  // 阶段目标推进
  const goals = familyGoals(data);
  if (goals.doneCount > goalDone) {
    goalDone = goals.doneCount;
    hit("firstGoalStage", true, day);
    addBeat("stage", day, "家族阶段推进至 " + (goals.current ? goals.current.title : "全部达成"));
  }
  // 武比配对（6/1、12/1 补配对；首次有配对记里程碑）
  if (!wubiSeen) {
    const st = data.wubiInfo as unknown as { wubirole?: unknown[] } | undefined;
    const pairs = Array.isArray(st?.wubirole) ? st.wubirole.length : 0;
    if (pairs > 0) { wubiSeen = true; hit("firstWubiPair", true, day); }
  }

  const a = aliveCount();
  const mj = maxJinjie();
  hit("alive5", a >= 5, day); hit("alive10", a >= 10, day);
  hit("alive20", a >= 20, day); hit("alive39", a >= 39, day);
  hit("firstRealm5", mj >= 5, day); hit("firstRealm10", mj >= 10, day);
  hit("firstRealm20", mj >= 20, day); hit("firstRealm30", mj >= 30, day);
  hit("firstRealm40", mj >= 40, day);
  const gold = num(data.base.gold);
  hit("gold1e5", gold >= 1e5, day); hit("gold1e6", gold >= 1e6, day);
  hit("gold1e7", gold >= 1e7, day); hit("gold1e8", gold >= 1e8, day);
  if (day > 60 && gold <= 0) curYearStats.goldZeroDays += 1;
}
unsub();
// 若最后一天正好跨年，年表已在循环内收口；否则把残年补进年表。
if (curYearStats.events > 0 || curYearStats.beats > 0 || aliveCount() !== curYearStats.aliveStart) {
  finalizeYear(lastYear + 1);
}
// 第 YEARS*360 天正好跨到次年第 1 天：丢掉 >YEARS 的残年行，统计口径固定为 1..YEARS 整年。
while (perYear.length > 0 && num(perYear[perYear.length - 1]!.year) > YEARS) perYear.pop();

// ---- 长草/节奏统计 ----
const sortedBeats = [...beats].sort((x, y) => x.min1x - y.min1x);
const beatsExBattle = sortedBeats.filter((b) => b.kind !== "battleWin");
const first30ExBattle = beatsExBattle.filter((b) => b.min1x <= 30);
const gaps = (arr: typeof sortedBeats): number[] => {
  const out: number[] = [];
  for (let i = 1; i < arr.length; i++) out.push(+(arr[i]!.min1x - arr[i - 1]!.min1x).toFixed(2));
  return out;
};
const allGaps = gaps(sortedBeats);
const first30 = sortedBeats.filter((b) => b.min1x <= 30);
const first30Gaps = gaps(first30);
const pct = (arr: number[], p: number): number => {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((s.length - 1) * p))]!;
};
const dullCount = perYear.filter((y) => y.dull === true).length;
const progressDullCount = perYear.filter((y) => y.progressDull === true).length;
const eventsPer10Min = eventsTotal / Math.max(0.001, cumMs / 600000);
const beatsPer10MinFirst30 = first30.length / 3; // 前 30 分钟折算每 10 分钟
const beatsTotal = sortedBeats.length;

const report = {
  strategy: STRATEGY,
  years: YEARS,
  days: DAYS,
  seed: SEED,
  balance: PLAYABLE_BALANCE,
  realMinutes: { at1x: +(cumMs / 60000).toFixed(2), at2x: +(cumMs / 120000).toFixed(2) },
  milestones,
  end: {
    day: DAYS, year: data.base.year, alive: aliveCount(), maxJinjie: maxJinjie(),
    gold: num(data.base.gold), goldAdd: num(data.base.goldAdd),
    shenyuan: num(data.base.shenyuan), diamond: num(data.base.diamond),
    totemLv: num(data.jzttInfo.lv), tuiyan: num(data.base.tuiyan), liesou: num(data.base.liesou),
    openIcon: [...(data.base.openIcon as unknown[])],
    dazhen: {
      lv: [...((data.dazhenInfo?.lvArr ?? []) as number[])],
      add: [...((data.dazhenInfo?.addArr ?? []) as number[])],
      num: num(data.dazhenInfo?.num),
    },
    eventsTotal, choiceEventsTotal, battles,
  },
  eventFrequency: {
    eventsTotal, choiceEventsTotal, eventsPer10RealMin: +eventsPer10Min.toFixed(2),
    byType: eventsByType,
  },
  battles,
  dull: {
    yearsCounted: perYear.length,
    dullYears: dullCount,
    dullYearPct: +(dullCount / Math.max(1, perYear.length) * 100).toFixed(1),
    progressDullYears: progressDullCount,
    progressDullYearPct: +(progressDullCount / Math.max(1, perYear.length) * 100).toFixed(1),
    dullYearList: perYear.filter((y) => y.dull === true).map((y) => y.year),
    progressDullYearList: perYear.filter((y) => y.progressDull === true).map((y) => y.year),
  },
  beats: {
    total: beatsTotal,
    per10MinOverall: +(beatsTotal / Math.max(0.001, cumMs / 600000)).toFixed(2),
    totalExBattle: beatsExBattle.length,
    per10MinOverallExBattle: +(beatsExBattle.length / Math.max(0.001, cumMs / 600000)).toFixed(2),
    first30MinCount: first30.length,
    per10MinFirst30: +beatsPer10MinFirst30.toFixed(2),
    first30MinExBattleCount: first30ExBattle.length,
    per10MinFirst30ExBattle: +(first30ExBattle.length / 3).toFixed(2),
    gapsAllMin: { p50: pct(allGaps, 0.5), p90: pct(allGaps, 0.9), max: allGaps.length ? Math.max(...allGaps) : 0 },
    gapsFirst30Min: { p50: pct(first30Gaps, 0.5), p90: pct(first30Gaps, 0.9), max: first30Gaps.length ? Math.max(...first30Gaps) : 0 },
    gapsOver2Min: allGaps.filter((g) => g > 2).length,
    gapsOver5Min: allGaps.filter((g) => g > 5).length,
    first30MinByKind: first30.reduce<Record<string, number>>((m, b) => { m[b.kind] = (m[b.kind] ?? 0) + 1; return m; }, {}),
    byKind: sortedBeats.reduce<Record<string, number>>((m, b) => { m[b.kind] = (m[b.kind] ?? 0) + 1; return m; }, {}),
  },
  unlockLog,
  battleLog,
  perYear,
  ...(LILIAN_ON ? {
    lilian: {
      ...lilianStats,
      endTeams: Object.keys(data.lilianInfo?.objs ?? {}).length,
      endActive: activeRuns(data).length,
      endReturned: returnedRuns(data).length,
      endBaowuStored: totalBaowu(),
      endRoleTianzTotal: aliveRows().reduce((s, r) => s + num(r.tianz), 0),
    },
  } : {}),
  ...(FACTION ? {
    faction: {
      id: FACTION,
      ok: factionPick?.ok === true,
      text: factionPick?.text ?? "",
      chosenYear: num(data.base.factionYear),
    },
  } : {}),
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(report, null, 2));

// 可选：把模拟结束时的存档原样导出给只读视图离线验收复用（设置 BOT_SAVE_OUT 才写，不影响 report 输出）。
const SAVE_OUT = process.env.BOT_SAVE_OUT ? resolve(process.env.BOT_SAVE_OUT) : "";
if (SAVE_OUT) {
  mkdirSync(dirname(SAVE_OUT), { recursive: true });
  writeFileSync(SAVE_OUT, JSON.stringify(session.data));
}

const brief = {
  strategy: STRATEGY, years: YEARS,
  realMinutes1x: report.realMinutes.at1x,
  milestones: Object.fromEntries(Object.entries(milestones).filter(([, v]) => v !== null).map(([k, v]) => [k, `${v!.min1x}min/y${v!.year}/d${v!.day}`])),
  end: report.end,
  dull: report.dull,
  beats: report.beats,
  ...(LILIAN_ON ? { lilian: (report as { lilian?: unknown }).lilian } : {}),
};
console.log(JSON.stringify(brief, null, 2));
