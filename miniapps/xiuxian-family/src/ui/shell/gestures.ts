/**
 * 家谱触控手势的纯函数（B 壳层 / 移动适配）。
 *
 * 缩放口径与存档一致：只有 shijiaInfo.sfbl 一个事实源（0–100 整数），
 * 缩放域对齐原作 SJHomehMap 的 minNum=50 / maxNum=100，即节点 scale 0.5..1.0。
 * 捏合、滚轮、滑杆、−／＋ 四个入口都只换算成 sfbl 档位。
 * 这里只做数字计算，不碰 DOM，便于 Node 下单测。
 */

/** 缩放上下限：对齐原作 sjbl 映射域（minNum=50 / maxNum=100），超出即 clamp 而不是拒绝。 */
export const MIN_SCALE = 0.5;
export const MAX_SCALE = 1.0;

/** 滚轮每一格的缩放倍率；向上滚（deltaY<0）放大。 */
export const WHEEL_ZOOM_RATIO = 1.0015;

export function clampScale(scale: number): number {
  if (typeof scale !== "number" || !Number.isFinite(scale)) return MIN_SCALE;
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));
}

/**
 * sfbl 归一：缺失/非有限数按默认 100（原作默认档），其余向下取整并 clamp 到 0..100。
 * 与 FamilyMap.clampSfbl 同口径，用于把外部传入的档位收进合法域。
 */
function normalizeSfbl(sfbl: number): number {
  const n = typeof sfbl === "number" && Number.isFinite(sfbl) ? Math.floor(sfbl) : 100;
  return Math.min(100, Math.max(0, n));
}

/** 存档档位 → 节点缩放：sfbl 0..100 映射到 0.5..1.0（原作 updatePMHSlide 的换算）。 */
export function scaleFromSfbl(sfbl: number): number {
  return 0.5 + (normalizeSfbl(sfbl) / 100) * 0.5;
}

/** 节点缩放 → 存档档位：反算并四舍五入成 0..100 的整数（0.5→0、0.71→42、1.0→100）。 */
export function sfblFromScale(scale: number): number {
  const s = clampScale(scale);
  return Math.min(100, Math.max(0, Math.round((s - 0.5) * 200)));
}

/** 两点距离；坐标非法时返回 0（调用方按 0 处理为「无法起捏」）。 */
export function pointerDistance(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  if (![dx, dy].every((v) => Number.isFinite(v))) return 0;
  const dist = Math.sqrt(dx * dx + dy * dy);
  return Number.isFinite(dist) ? dist : 0;
}

/**
 * 捏合缩放：按两指距离比更新 scale。
 * startDist<=0（起捏时两指重合/坐标缺失）时返回 baseScale 的 clamp 值，不产生 NaN。
 */
export function pinchScale(startDist: number, currentDist: number, baseScale: number): number {
  const base = clampScale(baseScale);
  if (!Number.isFinite(startDist) || startDist <= 0) return base;
  if (!Number.isFinite(currentDist) || currentDist <= 0) return base;
  return clampScale(base * (currentDist / startDist));
}

/** 滚轮缩放：deltaY<0 放大、>0 缩小；结果同样 clamp 到 0.5..1.0。 */
export function wheelScale(baseScale: number, deltaY: number): number {
  const base = clampScale(baseScale);
  if (!Number.isFinite(deltaY) || deltaY === 0) return base;
  return clampScale(base * Math.pow(WHEEL_ZOOM_RATIO, -deltaY));
}

/** 捏合结束要落的档位：以起捏档位 baseSfbl 为基准按距离比换算，结果 0..100 整数。 */
export function pinchSfbl(baseSfbl: number, startDist: number, currentDist: number): number {
  const base = normalizeSfbl(baseSfbl);
  if (!Number.isFinite(startDist) || startDist <= 0) return base;
  if (!Number.isFinite(currentDist) || currentDist <= 0) return base;
  return sfblFromScale(pinchScale(startDist, currentDist, scaleFromSfbl(base)));
}

/** 滚轮滚动要落的档位：在当前档位对应缩放上滚一格，再换算回 0..100 整数。 */
export function wheelSfbl(currentSfbl: number, deltaY: number): number {
  return sfblFromScale(wheelScale(scaleFromSfbl(currentSfbl), deltaY));
}
