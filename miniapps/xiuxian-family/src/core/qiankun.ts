/**
 * 乾坤宝箱（P2-C，纯本地单机复刻）。
 *
 * 原文出处（APK分析中间产物/modules/，只读复核 2026-12-13）：
 * - WPinlun.ts init / btn_3：teXing.count=4; teXing.state=2; qdTapPL(); sendDati()（广告/评论入口）。
 * - WPinlun1.ts init / 选项回调：lz_dati.xxTablegt(teXing.id) 取 problem/respond1/respond2；
 *   选对开 WPinlun2，选错 msg 202「您的选择不对哦，请想清楚了再继续选择」（不消耗、可重选）。
 * - WPinlun2.ts init / btn_1 / dedaoGodsType：count=4; state=2; endTime=Date.now()+1000*cd;
 *   award=g[dedaoGodsType()]；奖品表 g={1:"1,1000,2,20",2:"1,2500,2,50",3:"1,5000,2,100"}；
 *   dedaoGodsType 掷 xxSjNumgt(1,10000)：t>1000→1、t>50→2、t>0→3。
 * - SJHomeh.ts shiguanli（每秒检查）：teXing.open && !teXing.state && getTotalMonth()>=teXing.yuefen
 *   时随机写 teXing.id=lz_dati 行.id 并置 teXing.state=1（发题）。
 * - SJHomeh.ts gongnnengHX（每秒图标）：state==1 且 (count==0 || count==1&&now>time ||
 *   (count==2||count==3)&&!time) 时显示 spr_box。
 * - SJHomeh.ts updateShowOpenIcon：spr_box 点击 → openComment ? WPinlun : WPinlun1。
 * - SJHomeh.ts upHqRed：!state2 && award && now>endTime → 发邮件(enclosure=award)，置 state2=1。
 *
 * 单机化差异（见回传台账）：广告/评论入口 qdTapPL、cache.huanqitype 覆盖、邮件发奖整段剔除；
 * 91 月本地解锁；奖励由 answerQiankun 经 settlement.addConst 直接落地本地资源；
 * state2 直接置 1 表示「奖励已发」；冷却沿用 cd=7200 秒真实墙钟，但核心函数只读传入的
 * nowMs / teXing.time，不直接调用 Date.now（墙钟由 UI 事件回调注入）。
 *
 * 状态机口径（state）：0=待发题可开箱；1=答题中；2=已领奖/冷却中。
 * count：发题保持，领奖置 4；time：发题记 nowMs（作为冷却起点基准）；endTime=time+cd*1000。
 */
import { addConst, randInt } from "./settlement.js";
import type { GameConfig } from "./configRuntime.js";
import type { RandomSource } from "./random.js";
import type { SaveData } from "./types.js";

export const QIANKUN_WINDOW_ID = "qiankun.panel";
export const QIANKUN_UNLOCK_MONTHS = 91;

export interface QiankunDeps {
  config: GameConfig;
  rng: RandomSource;
}

export type QiankunPhase = "locked" | "ready" | "question" | "cooling";

export interface QiankunStatus {
  unlocked: boolean;
  remainMonths: number;
  phase: QiankunPhase;
  cooldownRemainMs: number;
  currentQuestionId: number;
  lastAward: string;
}

export interface QiankunAnswerRow {
  id: number;
  problem: string;
  respond1: string;
  respond2: string;
  /** 正确选项 1|2，内部校验用，不要求窗口回传。 */
  right: number;
}

export interface QiankunOpenResult { ok: boolean; text: string }
export interface QiankunAnswerResult {
  ok: boolean;
  text: string;
  correct: boolean;
  awardText?: string;
}

/** 原作 WPinlun2 硬编码奖品表（非生成表，故为本模块常量；1=灵石 2=仙晶）。 */
const AWARD_TABLE: Record<number, string> = {
  1: "1,1000,2,20",
  2: "1,2500,2,50",
  3: "1,5000,2,100",
};

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 读档缺字段补齐（不改 defaultSave）：幂等，只写缺省字段，不覆盖已有存档值。 */
export function ensureQiankun(data: SaveData): void {
  const defaults: Record<string, unknown> = {
    open: 0,
    yuefen: QIANKUN_UNLOCK_MONTHS,
    state: 0,
    count: 0,
    cd1: 300,
    cd: 7200,
    time: 0,
    endTime: 0,
    award: "",
    state2: 0,
    id: 0,
    openComment: 0,
  };
  const bag = data.teXing as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(defaults)) {
    if (bag[k] === undefined || bag[k] === null) bag[k] = v;
  }
}

/** 奖品串 "1,1000,2,20" → [[1,1000],[2,20]]，奇数尾项忽略。 */
function parseAward(raw: string): Array<[number, number]> {
  const p = raw.split(",").map((s) => parseInt(s, 10)).filter((n) => Number.isFinite(n));
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < p.length; i += 2) out.push([p[i] as number, p[i + 1] as number]);
  return out;
}

function awardTextOf(raw: string): string {
  const names: Record<number, string> = { 1: "灵石", 2: "仙晶", 3: "推演点", 4: "神源", 5: "黑曜宝玉" };
  return parseAward(raw).map(([t, c]) => (names[t] ?? ("资源" + t)) + "×" + c).join("、");
}

/** 总月数门槛与阶段展示；nowMs 由调用方注入（render 路径可传固定值，事件回调取 Date.now()）。 */
export function qiankunStatus(data: SaveData, months: number, nowMs: number): QiankunStatus {
  ensureQiankun(data);
  const t = data.teXing;
  const unlocked = months >= QIANKUN_UNLOCK_MONTHS;
  const remainMonths = Math.max(0, QIANKUN_UNLOCK_MONTHS - months);
  const cooling = t.state === 2 && nowMs < t.endTime;
  let phase: QiankunPhase;
  if (!unlocked) phase = "locked";
  else if (cooling) phase = "cooling";
  else if (t.state === 1) phase = "question";
  else phase = "ready";
  return {
    unlocked,
    remainMonths,
    phase,
    cooldownRemainMs: cooling ? Math.ceil(t.endTime - nowMs) : 0,
    currentQuestionId: num(t.id),
    lastAward: typeof t.award === "string" ? t.award : "",
  };
}

/** 当前题目行（供 UI 展示 / 答题校验）；题 id 不在表内返回 null（老档兜底）。 */
export function qiankunAnswerRow(data: SaveData, deps: QiankunDeps): QiankunAnswerRow | null {
  ensureQiankun(data);
  const id = num(data.teXing.id);
  const row = deps.config.row("lz_dati", id) as unknown as {
    id: number; problem?: string; respond1?: string; respond2?: string; right?: number;
  } | undefined;
  if (!row) return null;
  return {
    id: num(row.id),
    problem: String(row.problem ?? ""),
    respond1: String(row.respond1 ?? ""),
    respond2: String(row.respond2 ?? ""),
    right: num(row.right),
  };
}

/**
 * 开箱发题：校验解锁与冷却，随机挑一行 lz_dati 写入 teXing.id 并置 state=1。
 * 幂等：state===1（题已发）时不再掷 rng、不改数据，返回 ok=false 与提示；
 * 冷却中（state===2 && nowMs<endTime）同样拒绝。发题记 time=nowMs 作为后续冷却起点。
 */
export function openQiankun(data: SaveData, deps: QiankunDeps, months: number, nowMs: number): QiankunOpenResult {
  ensureQiankun(data);
  const t = data.teXing;
  if (months < QIANKUN_UNLOCK_MONTHS) {
    return { ok: false, text: "乾坤宝箱尚未现世，还差 " + (QIANKUN_UNLOCK_MONTHS - months) + " 个月。" };
  }
  if (num(t.state) === 1) {
    return { ok: false, text: "宝箱已开启，请先作答当前题目。" };
  }
  if (num(t.state) === 2 && nowMs < num(t.endTime)) {
    const sec = Math.ceil((num(t.endTime) - nowMs) / 1000);
    return { ok: false, text: "宝箱闭关蓄势中，还需 " + sec + " 秒。" };
  }
  const rows = deps.config.rows("lz_dati") as unknown as Array<{ id: number }>;
  if (rows.length === 0) return { ok: false, text: "题库为空，宝箱暂不可开启。" };
  const ix = randInt(deps.rng, 0, rows.length - 1);
  const picked = rows[ix];
  if (!picked) return { ok: false, text: "题库为空，宝箱暂不可开启。" };
  t.open = 1;
  t.id = num(picked.id);
  t.state = 1;
  t.time = nowMs;
  return { ok: true, text: "宝箱开启，一道谜题浮现，请作答。" };
}

/**
 * 答题：对 lz_dati[id].right。
 * - 答对：掷奖品档（dedaoGodsType 口径，t∈[1,10000]：>1000→1、>50→2、否则 3），
 *   addConst 直接发本地资源；count=4、state=2、endTime=teXing.time+cd*1000、award=奖品串、state2=1、
 *   id=0（清题）。awardText 返回可读奖励文案。
 * - 答错：按原文 WPinlun1（仅 msg 202 提示，窗口不关、题不消耗、可重选）返回 correct=false 提示，
 *   不改 data（state 仍为 question）——登记台账：与任务书「状态回 ready」建议不同，以原文为准。
 */
export function answerQiankun(data: SaveData, deps: QiankunDeps, pick: 1 | 2): QiankunAnswerResult {
  ensureQiankun(data);
  const t = data.teXing;
  if (num(t.state) !== 1) {
    return { ok: false, text: "当前没有待答题目，请先开启宝箱。", correct: false };
  }
  const row = qiankunAnswerRow(data, deps);
  if (!row) {
    // 老档题 id 失效：清回可开箱态，避免死窗。
    t.state = 0;
    t.id = 0;
    return { ok: false, text: "题目已失效，请重新开启宝箱。", correct: false };
  }
  if (pick !== 1 && pick !== 2) {
    return { ok: false, text: "无效选项。", correct: false };
  }
  if (pick !== row.right) {
    return { ok: false, text: "您的选择不对哦，请想清楚了再继续选择。", correct: false };
  }
  const roll = randInt(deps.rng, 1, 10000);
  const tier = roll > 1000 ? 1 : roll > 50 ? 2 : 3;
  const awardRaw = AWARD_TABLE[tier] ?? AWARD_TABLE[3] as string;
  for (const [type, count] of parseAward(awardRaw)) addConst(data, [type, count]);
  const cooldownMs = num(t.cd) * 1000;
  t.count = 4;
  t.state = 2;
  t.endTime = num(t.time) + cooldownMs;
  t.award = awardRaw;
  t.state2 = 1;
  t.id = 0;
  const awardText = awardTextOf(awardRaw);
  return { ok: true, text: "谜题解开，宝箱奖励已入库：" + awardText + "。", correct: true, awardText };
}

/** 冷却剩余秒（供 UI 文案；非核心判定，判定统一走 qiankunStatus）。 */
export function qiankunCooldownSeconds(data: SaveData, nowMs: number): number {
  ensureQiankun(data);
  const t = data.teXing;
  return Math.ceil(Math.max(0, num(t.endTime) - nowMs) / 1000);
}
