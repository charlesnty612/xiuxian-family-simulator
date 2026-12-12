/**
 * fixtures 执行测试共享脚手架：以 SaveData + 真实 GameConfig 构造被测场景。
 * 构造行均克隆默认模板后覆写字段，不引入第二份表值；数值期望由各 case 按原表/原文断言。
 */
import { createDefaultSave } from "../../src/core/defaultSave.js";
import { defaultGameConfig, type GameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom, type RandomSource } from "../../src/core/random.js";
import type { SaveData } from "../../src/core/types.js";

export function newSave(): SaveData { return createDefaultSave(1000); }

function cloneTemplate<T>(v: T): T { return JSON.parse(JSON.stringify(v)) as T; }

export function addMember(data: SaveData, over: Partial<SaveData["roleInfo1"]["obj"]> = {}, over3: Partial<SaveData["roleInfo3"]["obj"]> = {}, over2: Partial<SaveData["roleInfo2"]["obj"]> = {}): number {
  // sysId 在 P0 基座为数字聚合；行 id 取现有最大值与 sysId 的较大者 +1（createNewObj 口径）。
  const nextId = Math.max(Number(data.sysId ?? 0), ...Object.keys(data.roleInfo1.objs).map(Number), 0) + 1;
  const r1 = { ...cloneTemplate(data.roleInfo1.obj), id: nextId, ...over };
  const r3 = { ...cloneTemplate(data.roleInfo3.obj), id: nextId, ...over3 };
  const r2 = { ...cloneTemplate(data.roleInfo2.obj), id: nextId, ...over2 };
  data.roleInfo1.objs[String(nextId)] = r1;
  data.roleInfo3.objs[String(nextId)] = r3;
  data.roleInfo2.objs[String(nextId)] = r2;
  data.sysId = nextId;
  return nextId;
}

export function depsWith(seed = 42): { config: GameConfig; rng: RandomSource } {
  return { config: defaultGameConfig, rng: createSeededRandom(seed) };
}

/** 按序返回给定浮点数的随机源（供概率链精确命中分支）。 */
export function seqRandom(values: number[]): RandomSource {
  let i = 0;
  return { next: () => values[Math.min(i++, values.length - 1)] };
}
