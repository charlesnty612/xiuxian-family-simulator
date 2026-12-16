/**
 * 邮件（P2-C）：youjian.arr1 系统邮件 / arr2 渠道公告 + yjIds 去重 + lz_gonggao 时间窗预置。
 *
 * 原文依据（APK分析中间产物/modules，只读，逐函数）：
 * - WYoujian1.load / showWYoujian1 / bindItem：两个 tab，topIdx 0→youjian.arr1、1→arr2；
 *   title + xxSysjTimeStr(create_time) + state==1 未读红点；点行开 WYoujian2，
 *   payload { type: topIdx+1, info: 行, _func }；空态文案按 tab 取 xxNolStrgt(2)/(3)。
 * - WYoujian1.redFunc：emailXXSJyOUJIAN(1/2) 给两个 tab 的未读标记。
 * - WYoujian2.showWYoujian2：enclosure 存在才显示附件区；btn_yes 仅 enclosure && state==1 可用；
 *   enclosure 按逗号拆成两对 [t0,a0]/[t2,a2]；content 与 xxSysjTimeStr(create_time) 展示；
 *   btn_no：state==1 && enclosure 先弹 WQueren 确认（tab2 换另一句），否则按 id 从 arr1/arr2 splice。
 * - WYoujian2.btn_yes：对两对各 addConst，置 state=2，回调(true) 返回列表。
 * - WYoujian1.bindItem 的 _func(false)：关闭无附件邮件时置 state=3（已读）。
 * - 报告 §9.2：arr2 渠道公告原靠远程下发，单机改为仅从本地 lz_gonggao 时间窗预置 + yjIds 去重。
 *
 * 单机化 / 判据差异（详见回传台账）：
 * - 原文以 enclosure 字符串 .length >= 2 / >= 4 判断两对；本模块按逗号解析并按对取，
 *   避免原文的串长误判，且只认正整数对（无效对忽略）。
 * - 公告时间窗 timeStart/timeEnd 的 0 表示不限（原文线索 + 分析 §9.2）。
 * - pushSystemMail 的 createTime 缺省落 0（UI 显示「—」），核心函数不读墙钟，保持纯函数。
 * - 新增导出 markMailRead（对应原文 _func(false) 的已读回写），不改变约定签名。
 * - 原作资源表 lz_gonggao 里夹带第三方公众号推广公告（原文对外导流），复刻版不播种该条，
 *   并在读档时按标记清掉老存档已播入的同一封（不动生成出的数据基线，重新生成数据也不会带回）。
 */
import { addConst } from "./settlement.js";
import type { GameConfig } from "./configRuntime.js";
import type { RandomSource } from "./random.js";
import type { SaveData } from "./types.js";

export const YOUJIAN_WINDOW_ID = "youjian.panel";
export const YOUJIAN_DETAIL_WINDOW_ID = "youjian.detail";

export interface YoujianDeps { config: GameConfig; rng: RandomSource }

/** 存档行（types.ts 里 arr1/arr2 是 unknown[]，本模块收窄视图）。 */
export interface MailRow {
  id: number;
  title: string;
  content: string;
  create_time: number;
  /** 1=未读未领，2=已领，3=无附件已读；其它值归一到 3。 */
  state: number;
  enclosure: string;
  [key: string]: unknown;
}

export interface MailPair { type: number; amount: number }
export interface MailSummary {
  id: number; title: string; createTime: number; state: number; hasEnclosure: boolean;
}
export interface MailDetailData {
  id: number; title: string; content: string; createTime: number; state: number;
  enclosurePairs: MailPair[];
}
export interface MailDetailResult { ok: boolean; mail?: MailDetailData }
export interface MailActionResult { ok: boolean; text: string }

function num(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return 0;
}

function stateOf(v: unknown): number {
  const n = num(v);
  return n === 1 || n === 2 || n === 3 ? n : 3;
}

/** 读档缺字段补默认（不新增分键）：youjian.arr1/arr2、yjIds.objs。 */
export function ensureYoujian(data: SaveData): void {
  if (!data.youjian || typeof data.youjian !== "object") {
    (data as unknown as { youjian: SaveData["youjian"] }).youjian = { arr1: [], arr2: [] };
  }
  if (!Array.isArray(data.youjian.arr1)) data.youjian.arr1 = [];
  if (!Array.isArray(data.youjian.arr2)) data.youjian.arr2 = [];
  if (!data.yjIds || typeof data.yjIds !== "object") {
    (data as unknown as { yjIds: SaveData["yjIds"] }).yjIds = { objs: {} };
  }
  if (!data.yjIds.objs || typeof data.yjIds.objs !== "object" || Array.isArray(data.yjIds.objs)) {
    data.yjIds.objs = {};
  }
  purgeLegacyMails(data);
}

/** 原作 APK 资源里夹带的第三方推广公告（公众号 SKY小肝 / 修仙世家礼包码）标记。 */
const LEGACY_MAIL_MARKERS = ["SKY小肝", "公众号关注邀请", "修仙世家礼包码"];

function isLegacyPromo(text: string): boolean {
  return LEGACY_MAIL_MARKERS.some((m) => text.includes(m));
}

/**
 * 过渡版遗留：首版清理时曾把替代文案“游戏公告”播种进 arr2，这封也要清掉。
 * 只认「标题 + 正文开头」这一组合，不按标题泛删同名公告。
 */
function isTransitionalPromo(title: string, content: string): boolean {
  return title === "游戏公告" && content.startsWith("感谢体验《修仙家族模拟器》单机复刻版");
}

/**
 * 历史遗留清理：老存档已把原版推广公告播进 arr1/arr2，改表只对新档有效；
 * 这里在每次 ensureYoujian 时按标记移除并解除 yjIds 去重键，令本地正式公告可重新播种。
 */
function purgeLegacyMails(data: SaveData): number {
  const seen = data.yjIds.objs as Record<string, { id: number }>;
  const removedIds = new Set<number>();
  for (const tab of [1, 2] as const) {
    const rows = rowsFor(data, tab);
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const row = rows[i];
      const title = typeof row?.title === "string" ? row.title : "";
      const content = typeof row?.content === "string" ? row.content : "";
      if (!(isLegacyPromo(title + "\n" + content) || isTransitionalPromo(title, content))) continue;
      removedIds.add(num(row?.id));
      rows.splice(i, 1);
    }
  }
  if (removedIds.size === 0) return 0;
  for (const [key, entry] of Object.entries(seen)) {
    if (entry && removedIds.has(num(entry.id))) delete seen[key];
  }
  return removedIds.size;
}

/** 返回 tab 对应的真实数组引用（splice/push 直接生效）。调用前需 ensureYoujian。 */
function rowsFor(data: SaveData, tab: 1 | 2): MailRow[] {
  return (tab === 1 ? data.youjian.arr1 : data.youjian.arr2) as MailRow[];
}

function hasEnclosure(row: MailRow): boolean {
  return typeof row.enclosure === "string" && row.enclosure.trim().length > 0;
}

/** 取 arr1/arr2/yjIds 现有最大 id + 1（原文 id 自增口径）。 */
function nextId(data: SaveData): number {
  let max = 0;
  for (const row of [...data.youjian.arr1, ...data.youjian.arr2]) {
    const id = num((row as MailRow | undefined)?.id);
    if (id > max) max = id;
  }
  for (const entry of Object.values(data.yjIds.objs as Record<string, { id: number }>)) {
    const id = num(entry?.id);
    if (id > max) max = id;
  }
  return max + 1;
}

/** enclosure 串 → 最多两组 {type, amount}；忽略无效/非正整数对。 */
export function parseEnclosure(enclosure: unknown): MailPair[] {
  if (typeof enclosure !== "string" || enclosure.trim() === "") return [];
  const parts = enclosure.split(",").map((s) => Number(s.trim()));
  const pairs: MailPair[] = [];
  for (let i = 0; i + 1 < parts.length && pairs.length < 2; i += 2) {
    const type = parts[i];
    const amount = parts[i + 1];
    if (Number.isFinite(type) && Number.isFinite(amount) && type > 0 && amount > 0) {
      pairs.push({ type: Math.floor(type), amount: Math.floor(amount) });
    }
  }
  return pairs;
}

export const SHENYUAN_GIFT_MAIL_KEY = "gift_shenyuan_100000";
export const SHENYUAN_GIFT_AMOUNT = 100000;

/**
 * 一次性神源补给系统邮件：向 arr1 投递附件「神源 100000」（type 4），
 * yjIds 去重保证同一存档只发一封；返回 1 表示本次新增、0 表示已发过。
 */
export function seedShenyuanGiftMail(data: SaveData, createTime = 0): number {
  ensureYoujian(data);
  const seen = data.yjIds.objs as Record<string, { id: number }>;
  if (seen[SHENYUAN_GIFT_MAIL_KEY]) return 0;
  const id = nextId(data);
  seen[SHENYUAN_GIFT_MAIL_KEY] = { id };
  rowsFor(data, 1).push({
    id,
    title: "神源补给",
    content: "家族发展补给：神源 100,000 已送达，请领取附件。",
    create_time: createTime,
    state: 1,
    enclosure: "4," + SHENYUAN_GIFT_AMOUNT,
  });
  return 1;
}

/**
 * 按 lz_gonggao 的 timeStart/timeEnd 时间窗（0 不限）把公告推入 arr2，
 * yjIds.objs["gonggao_<表id>"] 去重（同一公告只推一次），返回本次新增条数。
 */
export function seedSystemMails(data: SaveData, deps: YoujianDeps, nowMs: number): number {
  ensureYoujian(data);
  const seen = data.yjIds.objs as Record<string, { id: number }>;
  const table = deps.config.rows("lz_gonggao") as Array<{
    id: number; title?: unknown; content?: unknown; timeStart?: unknown; timeEnd?: unknown;
  }>;
  let added = 0;
  for (const row of table) {
    // 原作资源表夹带的第三方公众号推广公告不播种（见文件头判据差异）。
    const rowText = (typeof row.title === "string" ? row.title : "") + "\n" + (typeof row.content === "string" ? row.content : "");
    if (isLegacyPromo(rowText)) continue;
    const start = num(row.timeStart);
    const end = num(row.timeEnd);
    if (start > 0 && nowMs < start) continue;
    if (end > 0 && nowMs > end) continue;
    const key = "gonggao_" + num(row.id);
    if (seen[key]) continue;
    const id = nextId(data);
    seen[key] = { id };
    rowsFor(data, 2).push({
      id,
      title: typeof row.title === "string" ? row.title : "公告",
      content: typeof row.content === "string" ? row.content : "",
      create_time: nowMs,
      state: 1,
      enclosure: "",
    });
    added += 1;
  }
  return added;
}

/** 给本地其它系统投递系统邮件到 arr1，id 自增；createTime 缺省 0（核心不读墙钟）。 */
export function pushSystemMail(
  data: SaveData,
  _deps: YoujianDeps,
  mail: { title: string; content: string; enclosure?: string; createTime?: number },
): { id: number } {
  ensureYoujian(data);
  const id = nextId(data);
  rowsFor(data, 1).push({
    id,
    title: mail.title,
    content: mail.content,
    create_time: typeof mail.createTime === "number" && Number.isFinite(mail.createTime) ? mail.createTime : 0,
    state: 1,
    enclosure: typeof mail.enclosure === "string" ? mail.enclosure : "",
  });
  return { id };
}

export function mailList(data: SaveData, tab: 1 | 2): MailSummary[] {
  ensureYoujian(data);
  return rowsFor(data, tab).map((row) => ({
    id: num(row.id),
    title: typeof row.title === "string" ? row.title : "",
    createTime: num(row.create_time),
    state: stateOf(row.state),
    hasEnclosure: hasEnclosure(row),
  }));
}

export function mailDetail(data: SaveData, tab: 1 | 2, id: number): MailDetailResult {
  ensureYoujian(data);
  const row = rowsFor(data, tab).find((r) => num(r.id) === id);
  if (!row) return { ok: false };
  return {
    ok: true,
    mail: {
      id: num(row.id),
      title: typeof row.title === "string" ? row.title : "",
      content: typeof row.content === "string" ? row.content : "",
      createTime: num(row.create_time),
      state: stateOf(row.state),
      enclosurePairs: parseEnclosure(row.enclosure),
    },
  };
}

/** 仅 state==1 且有附件可领；两组 addConst 后 state=2；重复领取失败且不重复发奖。 */
export function claimMail(data: SaveData, _deps: YoujianDeps, tab: 1 | 2, id: number): MailActionResult {
  ensureYoujian(data);
  const row = rowsFor(data, tab).find((r) => num(r.id) === id);
  if (!row) return { ok: false, text: "邮件不存在或已被删除。" };
  const pairs = parseEnclosure(row.enclosure);
  if (stateOf(row.state) !== 1 || pairs.length === 0) {
    return {
      ok: false,
      text: stateOf(row.state) === 2 ? "该附件已经领取过了。" : "这封邮件没有可领取的附件。",
    };
  }
  for (const pair of pairs) addConst(data, [pair.type, pair.amount]);
  row.state = 2;
  return { ok: true, text: "附件已领取。" };
}

/** 按 tab 与 id 删除邮件（原文 btn_no 的 splice 口径）。 */
export function deleteMail(data: SaveData, tab: 1 | 2, id: number): MailActionResult {
  ensureYoujian(data);
  const rows = rowsFor(data, tab);
  const idx = rows.findIndex((r) => num(r.id) === id);
  if (idx < 0) return { ok: false, text: "邮件不存在或已被删除。" };
  rows.splice(idx, 1);
  return { ok: true, text: "邮件已删除。" };
}

/** 关闭无附件未读邮件时回填 state=3（WYoujian1.bindItem._func(false)）。 */
export function markMailRead(data: SaveData, tab: 1 | 2, id: number): void {
  ensureYoujian(data);
  const row = rowsFor(data, tab).find((r) => num(r.id) === id);
  if (row && stateOf(row.state) === 1 && !hasEnclosure(row)) row.state = 3;
}

export function unreadCount(data: SaveData): { tab1: number; tab2: number } {
  ensureYoujian(data);
  let tab1 = 0;
  let tab2 = 0;
  for (const row of rowsFor(data, 1)) if (stateOf(row.state) === 1) tab1 += 1;
  for (const row of rowsFor(data, 2)) if (stateOf(row.state) === 1) tab2 += 1;
  return { tab1, tab2 };
}
