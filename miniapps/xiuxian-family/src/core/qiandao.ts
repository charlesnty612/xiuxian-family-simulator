/**
 * 签到（福利）（P2-C）：七天循环签到礼 + 基础礼后的双倍礼。
 *
 * 原文依据（只读反编译 modules/，模块.函数）：
 * - `WqianWeek.shouWqiandao`：循环 t=0..6，节点 t+1 对应 `lz_qian.xxTablegt(t+1)`，逐节点调 `jiangLi`；
 * - `WqianWeek.jiangLi`：三态按钮显隐——
 *   btn（领取）：`!qiandaoInfo.award[day] && qiandaoInfo.dayy >= day`（基础礼可领）；
 *   btn2（双倍）：`award[day] && !award2[day]`（基础礼已领、双倍未领；原作点击先走激励视频 `ggPlayVido("qiandaogg")`）；
 *   btn3：`award[day] && award2[day]`（双领已满，无动作）。
 *   点领取：置 `award[day]=1` 后 `addConst([award[0],award[1]])` 与 `addConst([award[2],award[3]])` 各发一份，再开 `WqianWeek2` 小窗展示；
 *   点双倍：视频回调里置 `award2[day]=1` 后同样两份 `addConst`，再开 `WqianWeek2`；
 * - `WqianWeek.aaa`：通用发奖口（d=1 置 award、d=2 置 award2，其余同上），与上面两条同口径；
 * - `WqianWeek2.shouWqiandao`：按 day 查 `lz_qian` 展示两份奖励（本地改为窗内一行提示，不另开小窗）；
 * - 表 `lz_qian`：7 行 {id, day, award}，award 形如 "2|100|4|50" ＝ 资源1|数量1|资源2|数量2
 *   （2 仙晶、4 神源；7 天当前全同：仙晶 100 + 神源 50），资源名取 `resourceLabels`（原作 XXSJSonStr.xxGoldStrgt）；
 * - 跨日推进：原作 `XXSJTimefhF.eveDayCz` 在自然日变更时 `qiandaoInfo.dayy += 1`、`>=8` 回卷到 1 并清空两组标记；
 *   本仓 P0 已在 `src/core/timeSettlement.ts` 的 `eveDayCz` 实现（dayy 初值 1 见 defaultSave），本模块只读不推进。
 *
 * 单机化（登记台账）：btn2 原为激励视频双倍档，本地改为免费必成（无广告、无次数限制，仍须先领基础礼）；
 * 日期推进沿用原作自然日口径（读真实自然日、与原文一致，由 eveDayCz 落实）。
 *
 * 约定：纯函数 (data, deps, ...)，查表走 deps.config，随机走注入 rng（本系统无随机环节，deps 仅保持统一签名）；
 * 发奖走 settlement.addConst；不新增存档分键，缺字段由 ensureQiandao 就地补默认。
 */
import type { GameConfig } from "./configRuntime.js";
import type { RandomSource } from "./random.js";
import { resourceLabel } from "./resourceLabels.js";
import { addConst } from "./settlement.js";
import type { SaveData } from "./types.js";

export interface QiandaoDeps {
  config: GameConfig;
  rng: RandomSource;
}

/** 窗口 id（功能栏「系统」组）。 */
export const QIANDAO_WINDOW_ID = "qiandao.panel";
/** 签到解锁图标（原作 eveDayCz 以 openIcon 含 100002 为签到推进前提）。 */
export const QIANDAO_OPEN_ID = 100002;
/** 签到周期天数（lz_qian 7 行；qiandaoInfo 两组标记各 8 格，索引 0 不用）。 */
export const QIANDAO_DAYS = 7;
/** 标记数组长度（原作 8 格：0 号位闲置，1..7 为七天）。 */
export const QIANDAO_SLOTS = 8;

/** 单日状态：locked 未到达 / claimable 可领基础礼 / double 可领双倍礼 / done 双领已满。 */
export type QiandaoDayState = "locked" | "claimable" | "double" | "done";

export interface QiandaoDay {
  day: number;
  award1: { type: number; amount: number };
  award2: { type: number; amount: number };
  state: QiandaoDayState;
}

export interface QiandaoState {
  dayy: number;
  award: number[];
  award2: number[];
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function flags8(v: unknown): number[] {
  const arr = Array.isArray(v) ? v : [];
  const out: number[] = [];
  for (let i = 0; i < QIANDAO_SLOTS; i += 1) out.push(num(arr[i]) !== 0 ? 1 : 0);
  return out;
}

/**
 * 读档补默认（qiandaoInfo 属 43 键内既有容器，不新增分键）：
 * 缺容器/字段时补 {dayy:1, award:[0×8], award2:[0×8]}（首日初值 1 与 defaultSave 一致）；
 * dayy 非法（非数/<1）回落 1，>7 按 eveDayCz 回卷口径回到 1（不清空标记，清零仍归 eveDayCz）；
 * 两组标记统一规整为长 8 的 0/1 数组（已领值原样保留）。
 */
export function ensureQiandao(data: SaveData): void {
  const raw = data.qiandaoInfo as unknown as { dayy?: unknown; award?: unknown; award2?: unknown } | undefined;
  const info = raw && typeof raw === "object" ? raw : ({} as { dayy?: unknown; award?: unknown; award2?: unknown });
  let dayy = Math.floor(num(info.dayy));
  if (dayy < 1) dayy = 1;
  if (dayy > QIANDAO_DAYS) dayy = 1;
  info.dayy = dayy;
  info.award = flags8(info.award);
  info.award2 = flags8(info.award2);
  data.qiandaoInfo = info as SaveData["qiandaoInfo"];
}

/** 解析某天奖励行：lz_qian[id=day].award "类型1|数量1|类型2|数量2"；缺行返回 null。 */
export function qiandaoAwardRow(
  deps: QiandaoDeps,
  day: number,
): { award1: { type: number; amount: number }; award2: { type: number; amount: number } } | null {
  const row = deps.config.row("lz_qian", day) as { award?: unknown } | undefined;
  if (!row) return null;
  const parts = typeof row.award === "string" ? row.award.split("|").map((s) => parseInt(s, 10)) : [];
  return {
    award1: { type: num(parts[0]), amount: num(parts[1]) },
    award2: { type: num(parts[2]), amount: num(parts[3]) },
  };
}

/**
 * 福利领取计数（P2-C 跨线数据约定，不是新增存档分键）：
 * 成就 type1「致谢」在原文计的是「获得广告奖励次数」（SJHomeh.checkChengjiuxx 的 playCount），
 * 单机没有广告，本批把它改绑为「本地累计领取福利次数」。累计量必须跨 8 天回卷存活，
 * 因此记在既有分键 cjInfo 内（cjInfo.counters.welfare），由成就线读取高水位。
 * 这里只写字段、不 import 成就模块，保持两线解耦；qiandaoInfo.award 会回卷，不能当累计量。
 */
function countWelfareClaim(data: SaveData): void {
  const cj = data.cjInfo as unknown as { counters?: Record<string, number> } | undefined;
  if (!cj) return;
  const counters = cj.counters ?? (cj.counters = { welfare: 0, day: 0, members: 0, years: 0 });
  counters.welfare = Math.max(0, Math.floor(Number(counters.welfare) || 0)) + 1;
}

/** 三态判定（原作 WqianWeek.jiangLi 的 btn/btn2/btn3 显隐式）。 */
function stateOf(dayy: number, award: number[], award2: number[], day: number): QiandaoDayState {
  if (award[day]) return award2[day] ? "done" : "double";
  return dayy >= day ? "claimable" : "locked";
}

/** 七天签到格（纯读；内部先 ensureQiandao 补默认，幂等）。 */
export function qiandaoDays(data: SaveData, deps: QiandaoDeps): QiandaoDay[] {
  ensureQiandao(data);
  const info = data.qiandaoInfo;
  const out: QiandaoDay[] = [];
  for (let day = 1; day <= QIANDAO_DAYS; day += 1) {
    const parsed = qiandaoAwardRow(deps, day);
    out.push({
      day,
      award1: parsed?.award1 ?? { type: 0, amount: 0 },
      award2: parsed?.award2 ?? { type: 0, amount: 0 },
      state: stateOf(info.dayy, info.award, info.award2, day),
    });
  }
  return out;
}

/** 两份奖励的本地文案（类型名取 resourceLabels 单点；自撰短句）。 */
export function qiandaoAwardText(award1: { type: number; amount: number }, award2: { type: number; amount: number }): string {
  const parts: string[] = [];
  if (award1.amount > 0) parts.push(resourceLabel(award1.type) + " " + award1.amount);
  if (award2.amount > 0) parts.push(resourceLabel(award2.type) + " " + award2.amount);
  return parts.length > 0 ? parts.join("、") : "奖励尚未配定";
}

export interface QiandaoResult {
  ok: boolean;
  text: string;
}

/**
 * 领取（原作 WqianWeek.jiangLi / aaa）：
 * - doubled=false：day 须 1..7、有奖励行、状态 claimable → 置 award[day]=1 并按表两份 addConst；
 * - doubled=true：状态须 double（已领基础礼、双倍未领）→ 置 award2[day]=1 并再发同样两份（本地免费，无激励视频）；
 * 校验失败返回 ok=false 与原因，不改标记、不发奖；重复领取幂等拦截，不重复发奖。
 */
export function claimQiandao(data: SaveData, deps: QiandaoDeps, day: number, doubled = false): QiandaoResult {
  ensureQiandao(data);
  if (!Number.isInteger(day) || day < 1 || day > QIANDAO_DAYS) {
    return { ok: false, text: "第 " + day + " 天不在七天签到周期内，无法领取。" };
  }
  const parsed = qiandaoAwardRow(deps, day);
  if (!parsed) {
    return { ok: false, text: "签到表缺少第 " + day + " 天的奖励行，本日暂时无法领取。" };
  }
  const info = data.qiandaoInfo;
  const state = stateOf(info.dayy, info.award, info.award2, day);
  const gift = qiandaoAwardText(parsed.award1, parsed.award2);

  if (!doubled) {
    if (state === "locked") return { ok: false, text: "第 " + day + " 天尚未到达，签到还未开到这一天。" };
    if (state === "double") return { ok: false, text: "第 " + day + " 天基础奖励已领取，可再领一份双倍礼。" };
    if (state === "done") return { ok: false, text: "第 " + day + " 天奖励已经领满，本日不重复发放。" };
    info.award[day] = 1;
    addConst(data, [parsed.award1.type, parsed.award1.amount]);
    addConst(data, [parsed.award2.type, parsed.award2.amount]);
    countWelfareClaim(data);
    return { ok: true, text: "第 " + day + " 日签到礼领到手：" + gift + " 已入账。" };
  }

  if (state === "locked") return { ok: false, text: "第 " + day + " 天尚未到达，双倍礼无从领取。" };
  if (state === "claimable") return { ok: false, text: "请先领取第 " + day + " 天基础奖励，再来领取双倍礼。" };
  if (state === "done") return { ok: false, text: "第 " + day + " 天双倍奖励已经领取，本日不重复发放。" };
  info.award2[day] = 1;
  addConst(data, [parsed.award1.type, parsed.award1.amount]);
  addConst(data, [parsed.award2.type, parsed.award2.amount]);
  countWelfareClaim(data);
  return { ok: true, text: "第 " + day + " 日双倍礼已入账：" + gift + "（与基础礼相同一份）" };
}

/** 本轮汇总：当前天序 dayy、已领基础礼天数、已领双倍礼天数、周期总天数。 */
export function qiandaoSummary(data: SaveData, deps: QiandaoDeps): { dayy: number; claimed: number; doubled: number; total: number } {
  void deps;
  ensureQiandao(data);
  const info = data.qiandaoInfo;
  let claimed = 0;
  let doubled = 0;
  for (let day = 1; day <= QIANDAO_DAYS; day += 1) {
    if (info.award[day]) claimed += 1;
    if (info.award2[day]) doubled += 1;
  }
  return { dayy: info.dayy, claimed, doubled, total: QIANDAO_DAYS };
}
