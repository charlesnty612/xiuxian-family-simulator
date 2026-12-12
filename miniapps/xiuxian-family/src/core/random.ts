/**
 * 可注入随机数源：接口 + 确定性种子实现 + 默认实现。
 * 核心时钟/结算只依赖 RandomSource 接口，测试时注入种子源复现。
 */
export interface RandomSource {
  /** 返回 [0, 1) 的浮点数。 */
  next(): number;
}

/** mulberry32 确定性 PRNG：相同种子必定产生相同序列。 */
export function createSeededRandom(seed: number): RandomSource {
  let state = seed >>> 0;
  return {
    next(): number {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

export const mathRandomSource: RandomSource = {
  next(): number {
    return Math.random();
  },
};
