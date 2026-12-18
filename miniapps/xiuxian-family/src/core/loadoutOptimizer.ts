/**
 * 选配最优化（丹方 / 符箓共用）：0/1 组合，在「件数 <= maxSlots、总成本 <= budget」下求总价值最大。
 *
 * 口径（窗口帮助与操作文案同步说明）：
 * - 主目标：所选行 value 合计最大；
 * - 同分时优先件数少（少占槽位），再优先成本低（少占丹力 / 符力）；
 * - 仍并列则按调用方给的展示序（order、id 升序）字典序靠前者优先，保证结果稳定可复现。
 *
 * 纯函数：不读存档、不掷随机；候选行由调用方按各自表的有效类型过滤后传入。
 */

export interface LoadoutCandidate {
  id: number;
  cost: number;
  value: number;
  order: number;
}

export interface LoadoutPick {
  ids: number[];
  cost: number;
  value: number;
}

export function bestLoadout(candidates: readonly LoadoutCandidate[], budget: number, maxSlots: number): LoadoutPick {
  const cap = Number.isFinite(budget) ? Math.max(0, Math.floor(budget)) : 0;
  const slots = Number.isFinite(maxSlots) ? Math.max(0, Math.floor(maxSlots)) : 0;
  const seen = new Set<number>();
  const items: LoadoutCandidate[] = [];
  for (const raw of candidates) {
    if (!raw || !Number.isFinite(raw.id) || !Number.isFinite(raw.cost) || !Number.isFinite(raw.value)) continue;
    if (raw.value <= 0 || raw.cost < 0 || raw.cost > cap) continue;
    if (seen.has(raw.id)) continue;
    seen.add(raw.id);
    items.push(raw);
  }
  items.sort((a, b) => (a.order - b.order) || (a.id - b.id));

  const chosen: number[] = [];
  let bestIdx: number[] = [];
  let bestValue = 0;
  let bestCost = 0;
  let bestLen = 0;
  let hasBest = false;

  const lexLess = (a: readonly number[], b: readonly number[]): boolean => {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
      if (a[i]! !== b[i]!) return a[i]! < b[i]!;
    }
    return a.length < b.length;
  };

  const consider = (cost: number, value: number): void => {
    const len = chosen.length;
    let better = false;
    if (!hasBest) better = true;
    else if (value !== bestValue) better = value > bestValue;
    else if (len !== bestLen) better = len < bestLen;
    else if (cost !== bestCost) better = cost < bestCost;
    else better = lexLess(chosen, bestIdx);
    if (!better) return;
    hasBest = true;
    bestIdx = chosen.slice();
    bestValue = value;
    bestCost = cost;
    bestLen = len;
  };

  const dfs = (start: number, cost: number, value: number): void => {
    consider(cost, value);
    if (chosen.length >= slots) return;
    for (let i = start; i < items.length; i++) {
      const it = items[i]!;
      const nextCost = cost + it.cost;
      if (nextCost > cap) continue;
      chosen.push(i);
      dfs(i + 1, nextCost, value + it.value);
      chosen.pop();
    }
  };

  dfs(0, 0, 0);
  return {
    ids: bestIdx.map((i) => items[i]!.id),
    cost: bestCost,
    value: bestValue,
  };
}
