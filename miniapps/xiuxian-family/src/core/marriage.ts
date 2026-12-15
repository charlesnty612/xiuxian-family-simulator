/**
 * 婚育血脉（P1 第二批「婚育血脉」线）：缘分配偶生成、婚礼三档结算、生育门槛与孕育窗、
 * 胚胎建行与子女命名、出生处理、增进感情结算。
 *
 * 口径依据（APK 反编译原文 modules/，只读）：
 * - 缘分候选与门槛：SJHomeTufa.dealYuanfen（lz_event_rate 501；findFamilynoBaby().length==1 时升 5000）；
 *   候选见 XXSJUnclelFun.findYuanfenRen（P0 settlement.findYuanfenRen 已复刻，本文件直接复用）。
 * - 配偶参数：WTufashijian1.showWTufashijian1（lz_dx 按 kind 分组、按 rate1 累进命中；
 *   年龄/天资/境界/灵根等级/印记品阶五段区间 + 逐项钳界；lz_body 按 lv、lz_stamp 按 grade 抽行；
 *   lz_name 按 sex 独立两抽（允许抽到同一行；姓取首抽 name1、名取次抽 name2）；buwei 十抽；
 *   age>=30 时 40% 驻颜）。
 * - 相遇文案：lz_dx_event 按 sex 分组，骰点为 1..len-1；event/choice1/choice2/choice_ad 中
 *   xxx=当事人、yyy=对象；correct 为成婚选项号；answer{choice} 为婉拒文案。
 * - 婚礼三档：WTufashijian2（lz_nuptial 三行；普通=金 (境界和)^2*ratio、不办=0、盛大=仙晶 境界和*ratio 下限 10）
 *   + WTufashijian17（声势入 shijiaInfo.impetus、贺礼按 lz_award_bao[lv=titId] 逐条 rate 命中后取
 *   lz_bao 同 (step,pin) 行随机一件进 baowuInfo、insertRoleInfo 同 tabId 落籍、peiou 双向、
 *   hou 与 femaleRole 给女方、双方生平 sp9、initRolePageInfo）。
 *   **不办档（lz_nuptial id=2）在原文走 WTufashijian16：只关闭窗口，不 insertRoleInfo、不结连理**
 *   （WTufashijian2 的 1==n 分支直接开 16；16 无任何落盘），本文件照此实现：不办＝婚事作罢。
 * - 生育门槛：SJHomeTufa.inoculationMan（lz_event_rate 509；排除链与唯一首胎 ×10 见 P0
 *   settlement.fertilityCandidates / fertilityRate，本文件直接复用）。
 * - 孕育窗：WTufashijian6.showWTufashijian6（天资和查 lz_child type1、灵根等级和查 type2 →
 *   区间；刷新付 10 神源，区间两端 floor(*1.05) 钳 9999999、灵根两端 +2 钳 12；
 *   灵根候选 = lz_body 中 lo<=lv<=hi 的行，取 randInt(1,3) 与池长较小值后不重复抽若干行）。
 * - 建胚胎与命名：WTufashijian6.dealBaby（性别 randInt(1,2)，下代 daiBelong 恰 2 人时取首人性别的反面；
 *   天资区间抽；lz_name 两抽取次抽；有字辈 zibei[父代tabId]+name3、无字辈 name2；
 *   姓按 lz_frist[shijiaInfo.firstId].form 取父/母/老祖姓；buwei 十抽；insertRoleInfo(父tabId+1)；
 *   bloodFamily/embryonicRole/daiBelong 挂载；child[] 双向；parent1/2 按谁是血脉决定）。
 * - 出生公告：SJHomehMap.openBirthBaby / WTufashijian7（父母与新生儿同屏，窗口本身不写盘）。
 *   sp10「为人父母」按原文写在建胚胎时（dealBaby 开头），出生时不再补写。
 *   **有意偏离**：原文每个出生日只展示 sons[0] 一条并随即清空队列（x.cache.sons=[]），
 *   本实现把当日全部新生儿并入同一个公告包展示（info.packet 的 details.born），
 *   避免同日多胎时除首位外的孩子没有公告，属展示层聚合，不改变任何落盘数值。
 * - 增进感情：SJHomeTufa.enhanceEmotions（lz_event_rate 521；femaleRole 遍历夫妇取一对）
 *   + WTufashijian32/33（lz_promote 取 guard_lv_least<=图腾等级 的行，骰点下限=末个合格行的 rate1，
 *   单次内不重复抽 3 条、每条 num=randInt(num1,num2)，合计 n 次月修；夫妇双方 checkUpExp(id,n) 落修为。
 *   原文重载时局部去重表重置，故「换一批」允许与上一批重复，本实现照此不做跨次去重）。
 *
 * 复用而非重写：settlement 的 findYuanfenRen/findFamilyNoBaby/weddingQuote/getAfrerNum/
 * fertilityCandidates/fertilityRate/childInterval/childIntervalRefreshed/embryonicName、
 * randInt1/randDistinct/checkConst/useConst/initRolePageInfo/findFlairByTianz/xxGtStage/checkUpExp；
 * roster 的 createRole/indexFemaleRole/indexDaiBelong/indexBloodFamily/appendLifeRecord/readZibei/
 * surnameByForm/rollBuwei。
 *
 * 静态未知与本地兜底（不冒充原作已证实行为，逐条在回传里披露）：
 * 1) lz_dx kind=2（看完激励视频后的更优对象池）在单机无广告下不可达；缘分「换一位」按 kind=1 同池重掷。
 * 2) 无字辈时原文 ming=name2（姓另按 form 取）。P0 settlement.embryonicName 的无字辈回退仍是 name1+name2，
 *    那是 P0 助手的契约面（fixtures-settlement 的 MARR-006 断言它），产品路径不用该分支：
 *    本文件只在「有字辈」时复用 embryonicName（= zibei[父tabId]+name3，与原文一致），无字辈直接取 name2。
 *    MARR-006 基线已在 2026-12-12 按原文更正为「否则 name2」，依据见
 *    tests/fixtures/CORRECTIONS-2026-12-12.md（MARR-006 节）。
 * 3) 原文 lz_bao 以嵌套 objs[step][pin] 取子数组；本文件用「同 step 且同 pin 的行集合」等价替代
 *    （生成表按该组合恰 28 行/组，与原文子数组同集合）。
 * 4) lz_frist 缺行（firstId 无行）时 form 兜底 1（随父姓）；原文此处会抛错。
 * 5) 字辈字数不足该代（zibei[idx] 缺字）时按无字辈口径回落 name2；原文会拼出 undefined+name3。
 * 6) lz_dx_event 分组只有 1 行时，骰点 1..len-1 越界回落该行；原文会取到 undefined。
 * 7) 灵根候选池为空时回落母方 body 行；原文会取到 undefined 而中断建人。
 * 8) 三处门槛（501/509/521）的 num/guard_lv 当前均为 0；仍按原文顺序先掷骰再判，保持骰序。
 * 9) 自撰文案不抽骰：原文 showWTufashijian6 先用 xxSjNumLsitgt 抽一条 reasons 理由行，本实现不展示该理由，
 *    故骰序比原文少这一抽；单测按固定种子锚定实际骰位，不假设该抽存在。
 * 10) 神源刷新与仙晶换一批是即时扣费的小额交易（原文 useConst 即扣），不属于「半结算」；
 *     除该扣费外，多步事件的中间步不写盘。
 * 11) 原文两处引导期（yindao）免单分支已复刻（2026-12-13 Bunny 授权定点修改本文件）：
 *     a. WTufashijian2.showWTufashijian2：`yindao2<=2` 时接管 btn_3，`useConst([2,0])` 强制免费盛大婚礼，
 *        并隐藏 btn_1（普通）/btn_2（不办）⇒ 本文件 guideWeddingFree + settleWedding 只走盛大档、0 仙晶。
 *     b. WTufashijian6.showWTufashijian6：`yindao4<=1` 时把刷新费用 c 改为 `[4,0]` ⇒ conceiveRefreshCost 返回 0。
 *     引导完成后（yindao2=99 / yindao4=99）恢复常态收费，不是全局免费；选项价目与末步结算同源，
 *     不存在「界面显示 0、后端仍扣」的分叉。
 * 12) 原文驻颜骰用 Math.random，本实现改用注入 rng（契约禁 Math.random、要求可复现）；
 *     概率与钳界不变。
 * 13) 原文调试直通（cache.tufaCheck[n] 强制命中）与 GM 包降门槛（gmPack 时掷 1..750 / 1..278）不复刻：
 *     属调试/GM 功能，单机不做。
 * 14) 默认档 shijiaInfo.firstId=0 时 lz_frist 无行 → form 恒兜底 1（随父姓）；这不是罕见分支，
 *     而是默认存档下的常态（见兜底 4）。
 * 15) 未复用 roster.rollChildName 自建 nameChild，原因：rollChildName 只抽 1 次（原文两抽）、
 *     无字辈回退 name1+name2（原文 name2）、字辈按 generationCharOf(tabId-1) 取字；
 *     三者与原文 dealBaby 命名段不一致，故按原文在本文件内实现并复用 embryonicName 的字辈分支。
 * 16) 「付 10 神源刷新」每扇孕育窗只允许一次：原文 WTufashijian6 刷新成功后即 lay/btn_4.active=!1（整节点隐藏，
 *     刷新按钮消失）；而 WTufashijian32 的「换一批」是重绘整窗、按钮保留，可反复点（每次扣 25 仙晶）。
 *     本实现照此区分：孕育刷新一次后不再给该选项，感情换一批不限次。
 */
import { populationCap } from "./balance.js";
import type { GameConfig, ConfigRow } from "./configRuntime.js";
import type { RandomSource } from "./random.js";
import type { RoleInfo1Row, SaveData } from "./types.js";
import {
  checkConst,
  checkUpExp,
  childInterval,
  childIntervalRefreshed,
  embryonicName,
  fertilityCandidates,
  fertilityRate,
  findFamilyNoBaby,
  findFlairByTianz,
  findYuanfenRen,
  getAfrerNum,
  getRole1,
  initRolePageInfo,
  randDistinct,
  randInt1,
  useConst,
  weddingQuote,
  xxGtStage,
} from "./settlement.js";
import {
  appendLifeRecord,
  createRole,
  indexBloodFamily,
  indexDaiBelong,
  indexFemaleRole,
  readZibei,
  rollBuwei,
  surnameByForm,
} from "./roster.js";
import lzDxJson from "../data/generated/tables/lz_dx.json";
import lzDxEventJson from "../data/generated/tables/lz_dx_event.json";
import lzAwardBaoJson from "../data/generated/tables/lz_award_bao.json";

export interface MarriageDeps {
  config: GameConfig;
  rng: RandomSource;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
/** id / 分组键取值：JSON 与对象键可能是字符串，统一转数值（非法值退 0）。 */
function idNum(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** 姓名拼接（不用模板串：本仓库 tsconfig 无额外限制，但保持与本文件其余拼接写法一致）。 */
function nameOf(r: { xing: unknown; ming: unknown } | undefined): string {
  return r ? str(r.xing) + str(r.ming) : "";
}

// ===================== 表读取层（未登记表回落生成表，只读基线） =====================

function jsonRows(json: unknown): Record<string, unknown>[] {
  const t = json as { rows?: unknown };
  return Array.isArray(t.rows) ? (t.rows as Record<string, unknown>[]) : [];
}

/** configRuntime 尚未登记的三张婚育表：同一份生成表 JSON 回落（登记后自然失效）。 */
const FALLBACK_TABLES: Record<string, Record<string, unknown>[]> = {
  lz_dx: jsonRows(lzDxJson),
  lz_dx_event: jsonRows(lzDxEventJson),
  lz_award_bao: jsonRows(lzAwardBaoJson),
};

/** 表是否已在 configRuntime 登记（登记后一律走正道，空组不再回落静态表，避免掩蔽真实空集）。 */
function isRegistered(config: GameConfig, table: string): boolean {
  try {
    return config.tableNames().includes(table);
  } catch {
    return false;
  }
}

/** 优先走注入 config（已登记即走正道），未登记才回落生成表。 */
export function marriageRows(config: GameConfig, table: string): Record<string, unknown>[] {
  if (isRegistered(config, table)) return config.rows(table) as unknown as Record<string, unknown>[];
  return FALLBACK_TABLES[table] ?? [];
}

export function marriageRow(config: GameConfig, table: string, id: number): Record<string, unknown> | undefined {
  if (isRegistered(config, table)) return config.row(table, id) as unknown as Record<string, unknown> | undefined;
  return (FALLBACK_TABLES[table] ?? []).find((r) => num(r.id) === id);
}

/** 按字段分组（等价原作 objs[key]）；未登记表走回落。 */
export function marriageGroup(config: GameConfig, table: string, key: string | number, field: string): Record<string, unknown>[] {
  if (isRegistered(config, table)) return config.group(table, key, field) as unknown as Record<string, unknown>[];
  return (FALLBACK_TABLES[table] ?? []).filter((r) => String(r[field]) === String(key));
}

/** 单行抽取（闭区间，复刻 xxSjNumLsitgt 的 Math.round 口径，见 settlement.randInt1）。 */
function pickRow<T>(rng: RandomSource, rows: readonly T[]): T | undefined {
  if (rows.length === 0) return undefined;
  return rows[clamp(randInt1(rng, 0, rows.length - 1), 0, rows.length - 1)];
}

/** 按 rate1 累进命中：原作先取首行，再逐行「rate1<=roll 才覆盖」直到首个不满足。 */
function pickByRateAccum<T extends { rate1?: unknown }>(rows: readonly T[], roll: number): T | undefined {
  if (rows.length === 0) return undefined;
  let pick = rows[0];
  for (const row of rows) {
    if (!(num(row.rate1) <= roll)) break;
    pick = row;
  }
  return pick;
}

// ===================== 缘分：配偶生成 =====================

export interface SpouseSpec {
  xing: string;
  ming: string;
  sex: number;
  age: number;
  tianz: number;
  body: number;
  jinjie: number;
  flairId: number;
  stage: number;
  buwei: Record<string, number>;
  stamp: number;
  zhuyan: number;
  /** 命中的 lz_dx 行 id 与骰点（测试与排查用） */
  dxId: number;
  dxRoll: number;
}

/**
 * 按 WTufashijian1.showWTufashijian1 生成配偶参数（纯读，不落盘）。
 * 骰序严格复刻原文：dx 命中 → 年龄 → 天资 → 境界 → 灵根等级 → 灵根行 → 印记品阶 → 印记行 →
 * 姓名两抽 → 部位十抽 → 驻颜（仅 age>=30）。tier 为 lz_dx.kind（1=普通档；2=原文激励视频档，单机不可达）。
 */
export function rollSpouse(deps: MarriageDeps, proposer: RoleInfo1Row, tier = 1): SpouseSpec | null {
  const dxRows = marriageGroup(deps.config, "lz_dx", tier, "kind");
  if (dxRows.length === 0) return null;
  const dxRoll = randInt1(deps.rng, 1, 10000);
  const dx = pickByRateAccum(dxRows, dxRoll);
  if (!dx) return null;

  const sex = num(proposer.sex) === 1 ? 2 : 1;
  const bodyRow = marriageRow(deps.config, "lz_body", num(proposer.body));
  const stampRow = marriageRow(deps.config, "lz_stamp", num(proposer.stamp));

  const age = Math.max(18, randInt1(deps.rng, num(proposer.age) + num(dx.age1), num(proposer.age) + num(dx.age2)));
  const tianz = clamp(randInt1(deps.rng, num(proposer.tianz) + num(dx.flair1), num(proposer.tianz) + num(dx.flair2)), 1, 5000);
  const jinjie = clamp(randInt1(deps.rng, num(proposer.jinjie) + num(dx.realm1), num(proposer.jinjie) + num(dx.realm2)), 1, 88);
  const bodyLv = clamp(randInt1(deps.rng, num(bodyRow?.lv) + num(dx.body_lv1), num(bodyRow?.lv) + num(dx.body_lv2)), 1, 12);
  const pickedBody = pickRow(deps.rng, marriageGroup(deps.config, "lz_body", bodyLv, "lv"));
  const stampGrade = clamp(
    randInt1(deps.rng, num(stampRow?.grade) + num(dx.stamp_grade1), num(stampRow?.grade) + num(dx.stamp_grade2)),
    1,
    6,
  );
  const pickedStamp = pickRow(deps.rng, marriageGroup(deps.config, "lz_stamp", stampGrade, "grade"));

  const namePool = marriageGroup(deps.config, "lz_name", sex, "sex");
  let xing = "";
  let ming = "";
  if (namePool.length > 0) {
    // 原文 WTufashijian1：X=xxSjNumLsitgt(0,len-1,2)、F=B[X[0]].name1、R=B[X[1]].name2
    // —— 两次独立抽取（允许抽到同一行），姓取首抽 name1、名取次抽 name2。不用 randDistinct。
    const last = namePool.length - 1;
    const firstRow = namePool[clamp(randInt1(deps.rng, 0, last), 0, last)];
    const secondRow = namePool[clamp(randInt1(deps.rng, 0, last), 0, last)];
    xing = str(firstRow?.name1);
    ming = str(secondRow?.name2);
  }

  const buwei = rollBuwei(deps.rng);
  let zhuyan = 0;
  let stage = xxGtStage(age, false);
  if (age >= 30 && 100 * deps.rng.next() <= 40) {
    zhuyan = 1;
    stage = xxGtStage(age, true);
  }

  return {
    xing,
    ming,
    sex,
    age,
    tianz,
    body: num(pickedBody?.id),
    jinjie,
    flairId: num(findFlairByTianz(deps.config, tianz)?.id),
    stage,
    buwei,
    stamp: num(pickedStamp?.id),
    zhuyan,
    dxId: num(dx.id),
    dxRoll,
  };
}

export interface YuanfenGate {
  /** P0 findYuanfenRen 的返回形（仅带 id），命中后由 getRole1 取整行 */
  candidates: Array<{ id: number }>;
  target?: RoleInfo1Row;
  rate: number;
  roll: number;
  hit: boolean;
}

/**
 * 缘分门槛（SJHomeTufa.dealYuanfen）：先取候选并抽一人，再掷 1..10000 与 rate 比较；
 * 全族可生育成员（findFamilynoBaby）恰 1 人时 rate 升为 5000。骰序：候选 → 门槛骰。
 */
export function yuanfenGate(data: SaveData, deps: MarriageDeps): YuanfenGate {
  // 平衡层：成婚会新增一名配偶，达到上限前留一个名额。
  const cap = populationCap();
  if (cap > 0) {
    let alive = 0;
    for (const r of Object.values(data.roleInfo1.objs)) {
      if (!num(r.death) && !num(r.embryonic)) alive += 1;
    }
    alive += Object.keys(data.embryonicRole.objs).length;
    if (alive + 1 > cap) return { candidates: [], rate: 0, roll: 0, hit: false };
  }
  const candidates = findYuanfenRen(data);
  if (candidates.length === 0) return { candidates, rate: 0, roll: 0, hit: false };
  const picked = pickRow(deps.rng, candidates);
  const target = picked ? getRole1(data, picked.id) : undefined;
  const row = marriageRow(deps.config, "lz_event_rate", 501);
  let rate = num(row?.rate);
  if (findFamilyNoBaby(data).length === 1) rate = 5000;
  const roll = randInt1(deps.rng, 1, 10000);
  return { candidates, target, rate, roll, hit: roll <= rate };
}

export interface EncounterRow {
  id: number;
  event: string;
  choice1: string;
  choice2: string;
  choiceAd: string;
  answer1: string;
  answer2: string;
  correct: number;
  emoteF: number;
}

/**
 * 相遇内容（WTufashijian1）：lz_dx_event 按 sex 分组，骰点 1..len-1（原文即从 1 起，跳过首行）。
 * 分组仅 1 行时回落该行（见头注兜底 6）。
 */
export function pickEncounter(deps: MarriageDeps, sex: number): EncounterRow | null {
  const rows = marriageGroup(deps.config, "lz_dx_event", sex, "sex");
  if (rows.length === 0) return null;
  const idx = rows.length === 1 ? 0 : clamp(randInt1(deps.rng, 1, rows.length - 1), 0, rows.length - 1);
  const r = rows[idx];
  return {
    id: num(r.id),
    event: str(r.event),
    choice1: str(r.choice1),
    choice2: str(r.choice2),
    choiceAd: str(r.choice_ad),
    answer1: str(r.answer1),
    answer2: str(r.answer2),
    correct: num(r.correct),
    emoteF: num(r.emote_f),
  };
}

/** 文案占位替换：xxx=当事人、yyy=对象（原文逐条 replace）。 */
export function formatEncounter(text: string, selfName: string, otherName: string): string {
  return text.replace(/xxx/g, selfName).replace(/yyy/g, otherName);
}

// ===================== 婚礼三档 =====================

export interface WeddingTier {
  id: number;
  /** 1=普通 2=不办 3=盛大（lz_nuptial.type） */
  type: number;
  quote: { costType: number; cost: number; impetus: number };
}

/** 三档价目（WTufashijian2 + lz_nuptial + P0 weddingQuote）。境界和取双方 jinjie 之和。 */
export function weddingTiers(deps: MarriageDeps, proposer: RoleInfo1Row, spouse: { jinjie: number }): WeddingTier[] {
  const sum = num(proposer.jinjie) + num(spouse.jinjie);
  const out: WeddingTier[] = [];
  for (const id of [1, 2, 3]) {
    const row = marriageRow(deps.config, "lz_nuptial", id);
    if (!row) continue;
    out.push({ id, type: num(row.type), quote: weddingQuote(deps, sum, id as 1 | 2 | 3) });
  }
  return out;
}

// ===================== 缘分：换人费用（第 14 轮） =====================

/** 缘分换人基准费用（每次相遇首次免费，之后每次 10 仙晶）。 */
export const YUANFEN_REROLL_COST = 10;

/**
 * 本步换人费用：单次相遇内 `details.rerolls === 0` 时首次免费，之后每次 10 仙晶。
 * 选项价签（encounterPacket）与结算扣费（yuanfenApplier）共用此入口，避免两处口径分叉。
 * 注意不按引导期（yindao2<=2）全免：换人不挂引导锚点也不推进 yindao2，全免会变成无限刷配偶；
 * 首次免费本身已给新手留了缓冲。
 */
export function yuanfenRerollCost(rerolls: number): number {
  return rerolls <= 0 ? 0 : YUANFEN_REROLL_COST;
}

/**
 * 引导期婚礼（原文 WTufashijian2 的 `yindao2<=2` 分支）：只开放盛大婚礼（tier 3）、0 仙晶、实际不扣。
 * 该分支下 btn_1/btn_2 被隐藏 ⇒ 不是「三档里有一档免费」，而是只剩盛大档可选。
 */
export function guideWeddingFree(data: Pick<SaveData, "yindao">): boolean {
  return num(data.yindao?.yindao2) <= 2;
}

export interface WeddingOutcome {
  ok: boolean;
  /** 是否真的结为连理（不办档为 false） */
  married: boolean;
  text: string;
  spouseId?: number;
  impetusGain: number;
  baoIds: number[];
  tier: number;
}

/** 贺礼：按 lz_award_bao[lv=titId] 逐条累进命中，取 lz_bao 同 (step,pin) 行随机一件进 baowuInfo。 */
export function weddingGifts(data: SaveData, deps: MarriageDeps, tierRow: Record<string, unknown>): number[] {
  const n = randInt1(deps.rng, num(tierRow.award_bao_num1), num(tierRow.award_bao_num2));
  if (n <= 0) return [];
  const pool = marriageGroup(deps.config, "lz_award_bao", num(data.shijiaInfo.titId), "lv");
  if (pool.length === 0) return [];
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const roll = randInt1(deps.rng, 1, 10000);
    const hit = pickByRateAccum(pool, roll);
    if (!hit) continue;
    const step = num(hit.bao_step);
    const pin = num(hit.bao_pin);
    const items = deps.config.where("lz_bao", (r) => num(r.step) === step && num(r.pin) === pin) as ConfigRow[];
    const item = pickRow(deps.rng, items);
    if (!item) continue;
    addBaowu(data, num(item.id), 1);
    out.push(num(item.id));
  }
  return out;
}

/** 宝物入仓（addBWInfoById 数值面）：只写既有 baowuInfo 数据面，装备与分配界面属 P2。 */
export function addBaowu(data: SaveData, baoId: number, n = 1): number {
  if (baoId <= 0) return 0;
  const key = String(baoId);
  let row = data.baowuInfo.objs[key];
  if (!row) {
    row = { ...(data.baowuInfo.obj as { id: number; num: number; roleid: number[] }), id: baoId, num: 0, roleid: [] };
    data.baowuInfo.objs[key] = row;
  }
  if (!Array.isArray(row.roleid)) row.roleid = [];
  row.num = num(row.num) + n;
  return row.num;
}

/**
 * 婚礼末步结算（WTufashijian17；不办档见 WTufashijian16，只作罢不落盘）。
 * 落盘内容：扣费（普通=灵石、盛大=仙晶，走 checkConst/useConst）→ 声势 → 配偶 insertRoleInfo（同 tabId）
 * → peiou 双向 → 子嗣预算 hou 与 femaleRole 给女方 → initRolePageInfo → 双方生平 sp9 → 贺礼入 baowuInfo。
 * 资源不足时不落盘（原文 useConst 失败即不开窗）。
 */
export function settleWedding(data: SaveData, deps: MarriageDeps, proposerId: number, spouse: SpouseSpec, tier: number): WeddingOutcome {
  const proposer = getRole1(data, proposerId);
  const tierRow = marriageRow(deps.config, "lz_nuptial", tier);
  const empty: WeddingOutcome = { ok: false, married: false, text: "婚礼筹备失败：对象或档位不可用。", impetusGain: 0, baoIds: [], tier };
  if (!proposer || !tierRow) return empty;

  const quote = weddingQuote(deps, num(proposer.jinjie) + num(spouse.jinjie), tier as 1 | 2 | 3);
  if (tier === 2) {
    // 原文 WTufashijian2 的 1==n 分支直接开 WTufashijian16（只关闭窗口）：不结连理、无扣费、无声势。
    return { ok: true, married: false, text: "两情相悦即可，婚事就此作罢。", impetusGain: 0, baoIds: [], tier };
  }
  // 引导期免单（原文 useConst([2,0])）：不校验也不扣，且只可能是盛大档（见 weddingTiers / settleWedding 入口）。
  const free = guideWeddingFree(data);
  if (!free && quote.costType > 0 && quote.cost > 0) {
    if (!checkConst(data, [quote.costType, quote.cost])) {
      return { ok: false, married: false, text: "资源不足，婚事只好作罢。", impetusGain: 0, baoIds: [], tier };
    }
    useConst(data, [quote.costType, quote.cost]);
  }

  data.shijiaInfo.impetus = num(data.shijiaInfo.impetus) + quote.impetus;

  // 骰序复刻 WTufashijian17：impetus → 贺礼（数量 → 逐件 rate → 逐件取件）→ insertRoleInfo
  //（无骰）→ getAfrerNum → sp9。同种子下与原文可对齐。
  const baoIds = weddingGifts(data, deps, tierRow);

  const spouseRow = createRole(data, deps, num(proposer.tabId), {
    xing: spouse.xing,
    ming: spouse.ming,
    sex: spouse.sex,
    age: spouse.age,
    tianz: spouse.tianz,
    body: spouse.body,
    jinjie: spouse.jinjie,
    flairId: spouse.flairId,
    stage: spouse.stage,
    buwei: { ...spouse.buwei },
    stamp: spouse.stamp,
    zhuyan: spouse.zhuyan,
  });
  proposer.peiou = spouseRow.id;
  spouseRow.peiou = proposer.id;

  const budget = getAfrerNum(deps, num(proposer.tabId));
  if (num(proposer.sex) === 2) {
    proposer.hou = budget;
    indexFemaleRole(data, proposer.id);
  } else {
    spouseRow.hou = budget;
    indexFemaleRole(data, spouseRow.id);
  }
  initRolePageInfo(data, deps, spouseRow.id);

  appendLifeRecord(data, proposer.id, [9, num(proposer.age), spouseRow.id]);
  appendLifeRecord(data, spouseRow.id, [9, num(spouseRow.age), proposer.id]);

  // 结果句与实际扣费同源：引导期免单写「本次免费，不耗资源」，不写任何价目。
  const costText = free
    ? "本次免费，不耗资源，"
    : quote.costType === 0 || quote.cost <= 0
      ? ""
      : quote.costType === 1 ? "耗灵石 " + quote.cost + "，" : "耗仙晶 " + quote.cost + "，";
  const giftText = baoIds.length > 0 ? "，收贺礼 " + baoIds.length + " 件" : "";
  const couple = nameOf(spouse) + " 自此归入 " + str(proposer.xing) + "家，与 " + nameOf(proposer) + " 结为道侣";
  return {
    ok: true,
    married: true,
    text: costText + "声势 +" + quote.impetus + "。" + couple + giftText + "。",
    spouseId: spouseRow.id,
    impetusGain: quote.impetus,
    baoIds,
    tier,
  };
}

// ===================== 生育 =====================

/** 孕育刷新基准费用（WTufashijian6 的 [4,10]：10 神源）。 */
export const CONCEIVE_REFRESH_COST = 10;

/**
 * 本窗实际刷新费用：原文 WTufashijian6 在引导期（yindao4<=1）把 c 改成 [4,0]，即 0 神源且不校验余额。
 * UI 价目与 fertilityApplier 的扣费都只认这一个入口，避免两处口径分叉。
 */
export function conceiveRefreshCost(data: Pick<SaveData, "yindao">): number {
  return num(data.yindao?.yindao4) <= 1 ? 0 : CONCEIVE_REFRESH_COST;
}

export interface FertilityGate {
  candidates: RoleInfo1Row[];
  target?: RoleInfo1Row;
  rate: number;
  roll: number;
  hit: boolean;
}

/**
 * 生育门槛（SJHomeTufa.inoculationMan）：先掷 1..10000，再与 rate（唯一首胎 ×10 已由
 * settlement.fertilityRate 折算）比较，通过后再判 num/guard_lv，最后从候选抽一人。
 * 骰序与原文一致：门槛骰在取候选之前消耗。
 */
export function fertilityGate(data: SaveData, deps: MarriageDeps): FertilityGate {
  // 平衡层：家族在世人数达到上限后不再生育（0 = 不限，默认）。
  const cap = populationCap();
  if (cap > 0) {
    let alive = 0;
    for (const r of Object.values(data.roleInfo1.objs)) {
      if (!num(r.death) && !num(r.embryonic)) alive += 1;
    }
    // 胚胎也占名额：到上限后不再孕育，避免出生后超出上限
    if (alive + Object.keys(data.embryonicRole.objs).length >= cap) {
      return { candidates: [], rate: 0, roll: 0, hit: false };
    }
  }
  const rate = fertilityRate(data, deps);
  const roll = randInt1(deps.rng, 1, 10000);
  const candidates = fertilityCandidates(data);
  const row = marriageRow(deps.config, "lz_event_rate", 509);
  const months = 12 * (Math.max(1, num(data.base.year)) - 1) + Math.max(1, num(data.base.month));
  const off = !row ? true : months < num(row.num) || num(data.jzttInfo.lv) < num(row.guard_lv);
  if (candidates.length === 0 || off || roll > rate) {
    return { candidates, rate, roll, hit: false };
  }
  return { candidates, rate, roll, hit: true, target: pickRow(deps.rng, candidates) };
}

export interface ChildIntervals {
  tianz: [number, number];
  body: [number, number];
  tianzSum: number;
  bodySum: number;
}

/** 孕育区间（WTufashijian6 查询面）：父母天资和查 lz_child type1、灵根等级和查 type2。 */
export function childIntervalsFor(data: SaveData, deps: MarriageDeps, motherId: number): ChildIntervals | null {
  const mother = getRole1(data, motherId);
  const father = mother ? getRole1(data, idNum(mother.peiou)) : undefined;
  if (!mother || !father) return null;
  const tianzSum = num(mother.tianz) + num(father.tianz);
  const motherLv = num(marriageRow(deps.config, "lz_body", num(mother.body))?.lv);
  const fatherLv = num(marriageRow(deps.config, "lz_body", num(father.body))?.lv);
  const bodySum = motherLv + fatherLv;
  const iv = childInterval(deps, tianzSum, bodySum);
  return { tianz: iv.tianz, body: iv.body, tianzSum, bodySum };
}

/** 刷新区间（付 10 神源后）：复用 P0 childIntervalRefreshed（floor(*1.05) 钳 9999999、+2 钳 12）。 */
export function refreshChildIntervals(iv: { tianz: [number, number]; body: [number, number] }): ChildIntervals {
  const rf = childIntervalRefreshed(iv);
  return { tianz: rf.tianz, body: rf.body, tianzSum: 0, bodySum: 0 };
}

/**
 * 灵根候选展示（WTufashijian6.bindCon2）：lz_body 中 lo<=lv<=hi 的行，取 randInt(1,3) 与池长较小值，
 * 再不重复抽同样多行。池空回落母方 body 行（见头注兜底 7）。
 */
export function rollBodyCandidates(deps: MarriageDeps, lo: number, hi: number, fallbackBodyId = 0): Record<string, unknown>[] {
  const all = deps.config.rows("lz_body") as unknown as Array<Record<string, unknown>>;
  const pool = all.filter((r) => lo <= num(r.lv) && num(r.lv) <= hi);
  if (pool.length === 0) {
    const fb = marriageRow(deps.config, "lz_body", fallbackBodyId);
    return fb ? [fb] : [];
  }
  const want = Math.min(randInt1(deps.rng, 1, 3), pool.length);
  const picks = randDistinct(deps.rng, 0, pool.length - 1, want);
  const out: Record<string, unknown>[] = [];
  for (const ix of picks) {
    const row = pool[clamp(ix, 0, pool.length - 1)];
    if (row && !out.includes(row)) out.push(row);
  }
  return out.length > 0 ? out : [pool[0]];
}

export interface ChildNameOptions {
  sex: number;
  /** 父代 tabId：字辈取 zibei[父代tabId]（= 子代 zibei[childTabId-1]，与 P0 generationCharOf 同源） */
  parentTabId: number;
  /** lz_frist.form：1 随父姓 / 2 随母姓 / 3 随老祖姓 */
  form: number;
  fatherXing: string;
  motherXing: string;
}

/**
 * 子女取名（WTufashijian6.dealBaby 命名段）：lz_name[sex] 两抽（次抽用于取字），
 * 有字辈 zibei[父代tabId]+name3（复用 embryonicName），无字辈取 name2（见头注兜底 2）；
 * 姓按 form 取父/母/老祖姓（复用 roster.surnameByForm）。
 */
export function nameChild(data: SaveData, config: GameConfig, rng: RandomSource, opts: ChildNameOptions): { xing: string; ming: string } {
  const selfXing = str(getRole1(data, num(data.shijiaInfo.jzId))?.xing);
  const xing = surnameByForm(opts.form, opts.fatherXing, opts.motherXing, selfXing);
  const pool = marriageGroup(config, "lz_name", opts.sex, "sex");
  if (pool.length === 0) return { xing, ming: "" };
  // 原文 dealBaby：g=xxSjNumLsitgt(0,len-1,2)、u=(f[g[0]],f[g[1]])（逗号运算符取后者）
  // —— 两次独立抽取、以次抽行取名（首抽只消耗骰点），name2 与 name3 同取该行。
  const last = pool.length - 1;
  randInt1(rng, 0, last); // 首抽（原文被丢弃，但仍消耗一次随机）
  const second = pool[clamp(randInt1(rng, 0, last), 0, last)];
  const zibei = readZibei(data);
  // 先取该代字辈字：缺字/非字符串时不拼 name3（否则会得到单字名），显式回落无字辈口径 name2。
  const ziChar = zibei.length > 0 ? zibei[opts.parentTabId] ?? "" : "";
  const ziMing = ziChar ? embryonicName(zibei, opts.parentTabId, second) : "";
  const ming = ziMing || str(second.name2);
  return { xing, ming };
}

export interface ConceiveInput {
  motherId: number;
  tianzMin: number;
  tianzMax: number;
  /** 孕育窗展示的灵根候选行 id（lz_body.id）；缺省按 bodyLo/bodyHi 现抽 */
  bodyIds?: number[];
  bodyLo?: number;
  bodyHi?: number;
}

export interface ConceiveOutcome {
  ok: boolean;
  text: string;
  childId?: number;
  xing?: string;
  ming?: string;
  sex?: number;
  tianz?: number;
  body?: number;
}

/**
 * 建胚胎（WTufashijian6.dealBaby）：末步落盘。
 * 骰序：性别 → 天资 → 姓名两抽 → 灵根行 → 部位十抽（自撰文案不抽骰，见头注兜底 9）。
 * 落盘：createRole（tabId=父代+1、embryonic=1、age=1、stage=1）→ bloodFamily / embryonicRole(300 天) /
 * daiBelong → 父母 child[] 双向 → parent1/parent2 按血脉方决定 → 双方 sp10 生平。
 */
export function conceiveChild(data: SaveData, deps: MarriageDeps, input: ConceiveInput): ConceiveOutcome {
  const mother = getRole1(data, input.motherId);
  const father = mother ? getRole1(data, idNum(mother.peiou)) : undefined;
  if (!mother || !father) return { ok: false, text: "孕育失败：父母信息不完整。" };
  const childTabId = num(mother.tabId) + 1;

  // 性别：先掷 1..2；下代 daiBelong 恰 2 人时取首人反面（原文 dealBaby 口径）。
  let sex = randInt1(deps.rng, 1, 2);
  const siblings = data.daiBelong.objs[String(childTabId)] ?? [];
  if (siblings.length === 2) {
    const first = getRole1(data, siblings[0]);
    if (first) sex = num(first.sex) === 1 ? 2 : 1;
  }

  const tianz = randInt1(deps.rng, input.tianzMin, input.tianzMax);

  const firstRow = marriageRow(deps.config, "lz_frist", num(data.shijiaInfo.firstId));
  const form = num(firstRow?.form) || 1; // 兜底 4：缺 lz_frist 行时随父姓
  const named = nameChild(data, deps.config, deps.rng, {
    sex,
    parentTabId: num(mother.tabId),
    form,
    fatherXing: str(father.xing),
    motherXing: str(mother.xing),
  });

  let bodyRow: Record<string, unknown> | undefined;
  const bodyIds = (input.bodyIds ?? []).filter((id) => id > 0);
  if (bodyIds.length > 0) {
    const pickedId = pickRow(deps.rng, bodyIds) ?? bodyIds[0];
    bodyRow = marriageRow(deps.config, "lz_body", pickedId);
  }
  if (!bodyRow) {
    const cands = rollBodyCandidates(deps, num(input.bodyLo), num(input.bodyHi), num(mother.body));
    bodyRow = pickRow(deps.rng, cands);
  }
  const body = num(bodyRow?.id) || num(mother.body) || 1;

  const flairId = num(findFlairByTianz(deps.config, tianz)?.id);
  const buwei = rollBuwei(deps.rng);

  const bloodIsMother = !!data.bloodFamily.objs[String(mother.id)];
  const child = createRole(data, deps, childTabId, {
    xing: named.xing,
    ming: named.ming,
    sex,
    age: 1,
    tianz,
    body,
    jinjie: 0,
    flairId,
    stage: 1,
    buwei,
    embryonic: 1,
    parent1: bloodIsMother ? mother.id : father.id,
    parent2: bloodIsMother ? father.id : mother.id,
  });

  indexBloodFamily(data, child.id);
  const embryo = { ...(data.embryonicRole.obj as { id: number; day: number; [key: string]: unknown }) };
  embryo.id = child.id;
  if (!(num(embryo.day) > 0)) embryo.day = 300;
  data.embryonicRole.objs[String(child.id)] = embryo;
  indexDaiBelong(data, childTabId, child.id);

  if (!Array.isArray(mother.child)) mother.child = [];
  if (!Array.isArray(father.child)) father.child = [];
  mother.child.push(child.id);
  father.child.push(child.id);

  appendLifeRecord(data, mother.id, [10, num(mother.age)]);
  appendLifeRecord(data, father.id, [10, num(father.age)]);

  return {
    ok: true,
    text: nameOf(mother) + " 与 " + nameOf(father) + " 有了骨肉：" + named.xing + named.ming + "（" + num(embryo.day) + " 天后出世）。",
    childId: child.id,
    xing: named.xing,
    ming: named.ming,
    sex,
    tianz,
    body,
  };
}

export interface BirthEntry {
  childId: number;
  childName: string;
  parentIds: number[];
  parentNames: string[];
  fatherName: string;
  motherName: string;
}

/**
 * 出生公告（SJHomehMap.openBirthBaby / WTufashijian7 的可复刻面）：只整理当日新生儿与父母的展示数据。
 * **不写生平**：原文 sp10「为人父母」写在建胚胎时（WTufashijian6.dealBaby 开头
 * `addNewRoleInfoSp(i.id,[10,i.age])` / `addNewRoleInfoSp(s.id,[10,s.age])`），
 * 出生窗 WTufashijian7 只做展示与关闭回调（pohuiPage 仅发 1108/1120）。
 * 旧实现把 sp10 也补在出生公告里，会在 300 天后按当时的年龄再写一条（时点与年龄都不对）；
 * 现按原文只在 conceiveChild 写一次。
 */
export function birthAnnounce(data: SaveData, bornIds: number[]): BirthEntry[] {
  const out: BirthEntry[] = [];
  for (const id of bornIds) {
    const child = getRole1(data, id);
    if (!child) continue;
    const p1 = getRole1(data, idNum(child.parent1));
    const p2 = getRole1(data, idNum(child.parent2));
    const father = p1 && num(p1.sex) === 1 ? p1 : p2 && num(p2.sex) === 1 ? p2 : undefined;
    const mother = p1 && num(p1.sex) === 2 ? p1 : p2 && num(p2.sex) === 2 ? p2 : undefined;
    out.push({
      childId: child.id,
      childName: nameOf(child),
      parentIds: [p1, p2].filter((p): p is RoleInfo1Row => !!p).map((p) => p.id),
      parentNames: [p1, p2].filter((p): p is RoleInfo1Row => !!p).map((p) => nameOf(p)),
      fatherName: nameOf(father),
      motherName: nameOf(mother),
    });
  }
  return out;
}

// ===================== 增进感情 =====================

/** 换一批的花费（WTufashijian32 的 [2,25]：25 仙晶）。 */
export const EMOTION_REFRESH_COST = 25;
/** 每次展示的增进感情条目数（原文循环 f.length<3）。 */
export const EMOTION_ITEM_COUNT = 3;

export interface CoupleRef {
  leftId: number;
  rightId: number;
}

export interface EmotionGate {
  couples: CoupleRef[];
  couple?: CoupleRef;
  rate: number;
  roll: number;
  hit: boolean;
}

/**
 * 增进感情门槛（SJHomeTufa.enhanceEmotions）：先掷 1..10000，通过后再遍历 femaleRole 取夫妇
 * （女方为 left、其配偶为 right；任一方死亡或无配偶行则跳过），最后抽一对。
 */
export function emotionGate(data: SaveData, deps: MarriageDeps): EmotionGate {
  const row = marriageRow(deps.config, "lz_event_rate", 521);
  const rate = num(row?.rate);
  const roll = randInt1(deps.rng, 1, 10000);
  const months = 12 * (Math.max(1, num(data.base.year)) - 1) + Math.max(1, num(data.base.month));
  const off = !row ? true : months < num(row.num) || num(data.jzttInfo.lv) < num(row.guard_lv);
  const couples: CoupleRef[] = [];
  for (const key of Object.keys(data.femaleRole.objs)) {
    const female = getRole1(data, idNum(key));
    if (!female || female.death) continue;
    const mate = getRole1(data, idNum(female.peiou));
    if (!mate || mate.death) continue;
    couples.push({ leftId: female.id, rightId: mate.id });
  }
  if (off || roll > rate || couples.length === 0) return { couples, rate, roll, hit: false };
  return { couples, rate, roll, hit: true, couple: pickRow(deps.rng, couples) };
}

export interface EmotionItem {
  id: number;
  name: string;
  grade: number;
  num: number;
}

/**
 * 抽增进感情条目（WTufashijian32）：候选 = lz_promote 中 guard_lv_least<=图腾等级 的行；
 * 骰点下限 = 末个合格行的 rate1（原文该变量被逐行覆盖的结果，表按 rate1 降序故等于最小 rate1）；
 * 落在 rate1..rate2 且未抽过的行入选，num=randInt(num1,num2)；抽满 3 条为止。
 * 原文该循环无次数上限（候选不足 3 条会挂死），本实现加 200 次上限兜底。
 */
export function drawEmotionItems(data: SaveData, deps: MarriageDeps): EmotionItem[] {
  const lv = num(data.jzttInfo.lv);
  const all = deps.config.rows("lz_promote") as unknown as Array<Record<string, unknown>>;
  const eligible = all.filter((r) => num(r.guard_lv_least) <= lv);
  if (eligible.length === 0) return [];
  const floorRate = num(eligible[eligible.length - 1].rate1);
  const lo = floorRate > 0 ? floorRate : 1;
  const out: EmotionItem[] = [];
  // 单次抽取内不重复（原文 g 逐条登记）；跨次刷新不保留排除集（原文重载时 g 重置，可重复命中）。
  const taken = new Set<number>();
  for (let guard = 0; guard < 200 && out.length < EMOTION_ITEM_COUNT; guard++) {
    // 候选已全部抽过即停：原文此处会空转到死循环（真表 18 行且 rate 区间铺满，实际到不了），
    // 本实现提前收口，避免空耗随机骰导致下游骰序漂移。
    if (taken.size >= eligible.length) break;
    const roll = randInt1(deps.rng, lo, 10000);
    for (const row of eligible) {
      const id = num(row.id);
      if (!(num(row.rate1) <= roll && roll <= num(row.rate2))) continue;
      // 原文命中已抽过的行时内层循环继续扫下一行（取反的已抽标记只跳过本行），不是跳出。
      if (taken.has(id)) continue;
      taken.add(id);
      out.push({ id, name: str(row.name), grade: num(row.grade), num: randInt1(deps.rng, num(row.num1), num(row.num2)) });
      break;
    }
  }
  return out;
}

export interface EmotionOutcome {
  ok: boolean;
  text: string;
  total: number;
  gains: Array<{ id: number; gained: number; upNum: number }>;
}

/**
 * 增进感情末步（WTufashijian33）：合计 n 次月修，夫妇各 checkUpExp(id, n) 落修为（含升境）。
 * 原文在结果窗展示时即以 checkUpExp(id,n,true) 直写（其第三参语义为「写正式数据」，
 * 与 P0 settlement.checkUpExp 的 dry 语义相反），故本实现按 dry=false 落盘。
 */
export function applyEmotion(data: SaveData, deps: MarriageDeps, couple: CoupleRef, items: EmotionItem[]): EmotionOutcome {
  const total = items.reduce((s, i) => s + num(i.num), 0);
  const gains: Array<{ id: number; gained: number; upNum: number }> = [];
  for (const id of [couple.leftId, couple.rightId]) {
    if (!getRole1(data, id)) continue;
    const r = checkUpExp(data, deps, id, total, false);
    gains.push({ id, gained: r.gained, upNum: r.up.upNum });
  }
  const parts = gains.map((g) => nameOf(getRole1(data, g.id)) + " 修为 +" + g.gained + (g.upNum > 0 ? "（升 " + g.upNum + " 层）" : ""));
  return { ok: true, text: total + " 次月修的相处：" + parts.join("；") + "。", total, gains };
}
