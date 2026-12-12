/**
 * 神秘祖地（P2-B）：每日一次的探索与黑曜宝玉产出。
 *
 * 原文依据（只读反编译 modules/）：
 * - `WZudi1.showWZudi1`：`t = zudiInfo.state ? zudiInfo.arr : findSuitArr(1)`；
 *   点「出发」即 `zudiInfo.state = 1; zudiInfo.arr = t`，再开 `WZudi2`（`{arr:t}`）；
 *   `btn_3`（出发）仅 `!state` 显示、`btn_4` 仅 `state` 显示 —— 即 **state 0=未探索 / 1=已出发**；
 * - `XXSJTimefhF.eveDayCz`：自然日变更时 `zudiInfo.state=0; zudiInfo.arr=[]`（P0 已实现）；
 * - `WZudi2` 产出：按人数查 `lz_smzd_award`（`num=n`，`award1..award2` = 3n..5n）掷区间整数，
 *   **直加 `dazhenInfo.num`**（黑曜宝玉 = 资源 5，只作用于大阵升级）；
 * - 门槛与人数：`settlement.findSuitArr(data, deps, 1)`（`jinjie>=34` 全收、超 30 随机 30）；
 *   无消耗、无失败、无惩罚。
 *
 * 本地口径：`exploreZudi` 一次完成「置位 + 抽取 + 产玉」（原文是两窗两步），登记为窗口合并差异。
 */
import type { GameConfig } from "./configRuntime.js";
import { findSuitArr, zudiAward, zudiGain, type SettlementDeps } from "./settlement.js";
import type { SaveData } from "./types.js";

/** 宽松数值（与 gongfa.ts / peak.ts 同款本地小工具）。 */
function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export const ZUDI_WINDOW_ID = "zudi.panel";
export const ZUDI_OPEN_ID = 100014;
/** 祖地境界门槛（原作 findSuitArr 的 `jinjie>=34`）。 */
export const ZUDI_REALM_GATE = 34;
/** 单次最多前往人数（原作超 30 随机 30）。 */
export const ZUDI_MAX_MEMBERS = 30;

export interface ZudiState {
  state: number;
  arr: number[];
}

/** 读档补默认（zudiInfo 属于 43 键内既有容器）。 */
export function ensureZudiState(data: SaveData): ZudiState {
  const raw = data.zudiInfo as unknown as { state?: unknown; arr?: unknown };
  if (typeof raw.state !== "number") raw.state = 0;
  if (!Array.isArray(raw.arr)) raw.arr = [];
  return raw as ZudiState;
}

/** 合格人数（jinjie>=34 的在世非胚胎族人；与 findSuitArr 同口径，不消耗随机）。 */
export function qualifiedCount(data: SaveData): number {
  let n = 0;
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (r.death || r.embryonic) continue;
    if (num(r.jinjie) >= ZUDI_REALM_GATE) n += 1;
  }
  return n;
}

/** 本次若出发会前往的名单（未探索时按 findSuitArr 抽取；不写盘、不消耗随机）。 */
export function previewSuitIds(data: SaveData, deps: SettlementDeps): number[] {
  const st = ensureZudiState(data);
  if (st.state !== 0 && st.arr.length > 0) return [...st.arr];
  return findSuitArr(data, deps, 1);
}

/** 产出区间：人数 n 查 lz_smzd_award 的 [award1,award2]（缺行按 3n..5n 兜底）。 */
export function zudiRange(deps: SettlementDeps, n: number): { lo: number; hi: number } {
  return zudiAward(deps, n);
}

/** 探索被拒原因（null＝可探索）。 */
export function exploreBlockReason(data: SaveData, deps: SettlementDeps): string | null {
  const st = ensureZudiState(data);
  if (st.state !== 0) return "今日已派族人前往，明日再来。";
  const n = previewSuitIds(data, deps).length;
  if (n <= 0) return "族中无人达到祖地门槛（境界 " + ZUDI_REALM_GATE + " 层及以上）。";
  return null;
}

export interface ZudiResult {
  ok: boolean;
  text: string;
  ids: number[];
  gain: number;
  lo: number;
  hi: number;
  total: number;
}

/**
 * 探索：置 `state=1`、`arr=名单`，按人数产玉直加 `dazhenInfo.num`。
 * 每日一次由 `zudiInfo.state` 守卫（跨自然日重置在 `timeSettlement.eveDayCz`）。
 */
export function exploreZudi(data: SaveData, deps: SettlementDeps): ZudiResult {
  const st = ensureZudiState(data);
  const blocked = exploreBlockReason(data, deps);
  if (blocked) return { ok: false, text: blocked, ids: [], gain: 0, lo: 0, hi: 0, total: num(data.dazhenInfo.num) };
  const ids = previewSuitIds(data, deps);
  st.state = 1;
  st.arr = [...ids];
  const { lo, hi } = zudiRange(deps, ids.length);
  const gain = zudiGain(data, deps, ids.length);
  return {
    ok: true,
    text: ids.length + " 人前往神秘祖地，携回黑曜宝玉 " + gain + "（当前 " + num(data.dazhenInfo.num) + "）。",
    ids,
    gain,
    lo,
    hi,
    total: num(data.dazhenInfo.num),
  };
}

/**
 * 大阵升级所需宝玉（读 `lz_dz` 下一档 need，供窗口展示「还差多少」；不改大阵实现）。
 *
 * 口径与 `facility.dazhenView` 完全一致：`lz_dz` 每型从 lv=0 起排，第 i 行就是 lv=i，
 * 故「下一档」是 `groupRow(type, lv+1)`（不是 `rows[lv]`；后者会恒取到当前档）。
 */
export function dazhenNextNeed(config: GameConfig, data: SaveData, type: number): { need: number; ready: boolean } {
  const lv = num(data.dazhenInfo.lvArr[type - 1]);
  const next = config.groupRow("lz_dz", type, "type", lv + 1);
  if (!next) return { need: 0, ready: true };
  const need = num(next.need);
  return { need, ready: num(data.dazhenInfo.num) >= need };
}
