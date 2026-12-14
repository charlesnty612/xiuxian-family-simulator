import { defaultGameConfig } from "../../../core/configRuntime.js";
import type { SaveData } from "../../../core/types.js";

/**
 * 事件结算前后的宝物库存差分（V2 §3.4 高光播报的数据源）。
 *
 * `ApplyEventResult` 只回 `{ ok/text/packet/next/wrote }`，不带奖励明细，
 * 因此「是否获得 4 品以上宝物」只能靠结算前后 `baowuInfo.objs` 的库存数差分得出。
 * 这里只读存档、不写存档，也不调用 core 里会补默认值的 `listBaowuStock`
 * （那会顺手改存档结构，不适合拿来做前后对比）。
 */

/** 高光播报的品阶门槛：4 品及以上才算「获得重宝」。 */
export const CELEBRATE_MIN_PIN = 4;

export interface BaowuGain {
  /** lz_bao 行 id。 */
  id: number;
  name: string;
  /** 品阶（lz_bao.pin，1–6；取不到按 1）。 */
  pin: number;
  /** 本次结算新增的件数。 */
  delta: number;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 宝物库存快照：baoId → num（只读；缺行/缺字段按 0）。 */
export function baowuStockOf(data: SaveData): Map<number, number> {
  const out = new Map<number, number>();
  const objs = data.baowuInfo?.objs ?? {};
  for (const key of Object.keys(objs)) {
    const row = objs[key];
    if (!row) continue;
    const id = num(row.id) || Number(key);
    if (!Number.isFinite(id)) continue;
    out.set(id, num(row.num));
  }
  return out;
}

/** 结算后比结算前多出来的宝物（delta>0 才算「获得」）。 */
export function diffBaowuGains(before: ReadonlyMap<number, number>, data: SaveData): BaowuGain[] {
  const after = baowuStockOf(data);
  const gains: BaowuGain[] = [];
  for (const [id, numAfter] of after) {
    const delta = numAfter - (before.get(id) ?? 0);
    if (!(delta > 0)) continue;
    const row = defaultGameConfig.row("lz_bao", id) as { name?: unknown; pin?: unknown } | undefined;
    const name = typeof row?.name === "string" && row.name !== "" ? row.name : "宝物 #" + id;
    const pin = Math.round(num(row?.pin));
    gains.push({ id, name, pin: pin >= 1 && pin <= 6 ? pin : 1, delta });
  }
  // 高品在前，方便播报时取最重的那件。
  gains.sort((a, b) => b.pin - a.pin || b.delta - a.delta || a.id - b.id);
  return gains;
}

/** 只留 4 品及以上的获得（V2 §3.4 的播报口径）。 */
export function highGradeGains(gains: readonly BaowuGain[], minPin: number = CELEBRATE_MIN_PIN): BaowuGain[] {
  return gains.filter((g) => g.pin >= minPin);
}
