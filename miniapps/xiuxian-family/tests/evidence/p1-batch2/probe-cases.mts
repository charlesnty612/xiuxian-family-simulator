import { createDefaultSave } from "../../../src/core/defaultSave.js";
import { defaultGameConfig } from "../../../src/core/configRuntime.js";
import { createSeededRandom } from "../../../src/core/random.js";
import { commitGeneration, completeOpening, createAncestor, createRole, indexBloodFamily, indexDaiBelong, indexFemaleRole, rollAncestor, rollGeneration, totemChoices } from "../../../src/core/roster.js";
import { addConst, getRole1, fertilityCandidates, fertilityRate, findFamilyNoBaby, findYuanfenRen } from "../../../src/core/settlement.js";
import { domain as marriage } from "../../../src/core/events/domain/marriage.js";
import { domain as roster } from "../../../src/core/events/domain/roster.js";
import { domain as economy } from "../../../src/core/events/domain/economy.js";
import { domain as cult } from "../../../src/core/events/domain/cultivation.js";

const data = createDefaultSave(1730000000000);
const deps = { config: defaultGameConfig, rng: createSeededRandom(20261212) };
const anc = createAncestor(data, deps, { ...rollAncestor(defaultGameConfig, createSeededRandom(20261212)), xing: "王", ming: "玄德" });
commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(777)));
completeOpening(data, deps, Number((totemChoices(defaultGameConfig)[0] as { id?: unknown }).id ?? 201));
data.base.year = 16; data.base.month = 1; data.base.day = 11;
data.jzttInfo.lv = 40; data.shijiaInfo.titId = 8;
addConst(data, [1, 5000000]); addConst(data, [2, 20000]); addConst(data, [3, 5000]); addConst(data, [4, 2000]);
const ancRow = getRole1(data, anc.roleId)!;
const wife = createRole(data, deps, 1, { xing: "李", ming: "婉", sex: 2, age: 21, tianz: 320, jinjie: 6, body: 3, stamp: 2, hou: 5, peiou: ancRow.id });
ancRow.peiou = wife.id;
indexBloodFamily(data, wife.id); indexDaiBelong(data, 1, wife.id); indexFemaleRole(data, wife.id);
for (let i = 0; i < 3; i++) {
  const kid = createRole(data, deps, 2, { xing: "王", ming: ["承明","承正","承华"][i] as string, sex: i === 1 ? 2 : 1, age: 20 + i * 4, tianz: 160, jinjie: 4 + i, body: 4, stamp: 1, hou: 3 });
  ancRow.child.push(kid.id);
  const wr = getRole1(data, wife.id)!; wr.child.push(kid.id);
  const kr = getRole1(data, kid.id)!; kr.parent1 = ancRow.id; kr.parent2 = wife.id;
  indexBloodFamily(data, kid.id); indexDaiBelong(data, 2, kid.id);
  if (i === 1) indexFemaleRole(data, kid.id);
}
const single = createRole(data, deps, 2, { xing: "王", ming: "承志", sex: 1, age: 24, tianz: 200, jinjie: 5, body: 5, stamp: 1 });
indexBloodFamily(data, single.id); indexDaiBelong(data, 2, single.id);

const ctx = (seed: number) => ({ data, deps: { config: defaultGameConfig, rng: createSeededRandom(seed) }, date: { year: 16, month: 1, day: 11 } });
console.log("members", Object.keys(data.roleInfo1.objs).length, "blood", Object.keys(data.bloodFamily.objs).length, "female", Object.keys(data.femaleRole.objs).length);
console.log("findFamilyNoBaby", findFamilyNoBaby(data).length, "yuanfen", findYuanfenRen(data).length);
console.log("fertilityCands", fertilityCandidates(data).map((r) => r.id), "rate", fertilityRate(data, deps));
for (const [line, h] of [["marriage1", marriage.handlers[1]], ["marriage3", marriage.handlers[3]], ["marriage12", marriage.handlers[12]], ["roster19", roster.handlers[19]], ["cult29", cult.handlers[29]], ["eco2", economy.handlers[2]], ["eco5", economy.handlers[5]], ["eco8", economy.handlers[8]], ["eco11", economy.handlers[11]]] as Array<[string, (c: never) => unknown]>) {
  let hits = 0; let first: unknown = null;
  for (let seed = 1; seed <= 400; seed++) { const p = h(ctx(seed) as never); if (p) { hits++; if (!first) first = (p as { type: number; kind?: number }).type + (typeof first === "number" ? "" : ""); } }
  console.log(line, "hits/400 =", hits, "firstType", first);
}
