/** 定点探针：老祖装功法后 360 天，exp/jinjie/峰值是否推进；并打印月度结算对 exp 的贡献来源。 */
import { defaultGameConfig, createSeededRandom, MemoryStorage } from "../../../src/core/index.js";
import { rollAncestor, createAncestor, commitGeneration, completeOpening, rollGeneration, totemChoices } from "../../../src/core/roster.js";
import { getRole1, getRole3 } from "../../../src/core/settlement.js";
import { gongfaFenpei } from "../../../src/core/gongfa.js";
import { GameSession } from "../../../src/app/GameSession.js";

const storage = new MemoryStorage();
const session = new GameSession({ storage, rng: createSeededRandom(20261213) });
const data = session.data;
const deps = { config: defaultGameConfig, rng: createSeededRandom(777001) };
const preview = rollAncestor(defaultGameConfig, createSeededRandom(20261213));
const anc = createAncestor(data, deps, { ...preview, xing: "王", ming: "玄德" });
commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(778)));
const choices = totemChoices(defaultGameConfig);
completeOpening(data, deps, Number((choices[0] as { id?: unknown } | undefined)?.id ?? 201));
gongfaFenpei(data, deps);

const id = anc.roleId;
const snap = () => {
  const r1 = getRole1(data, id)!;
  const r3 = getRole3(data, id);
  return { day: data.base.day, month: data.base.month, jinjie: r1.jinjie, exp: r1.exp, expDay: r3?.expDay ?? null, gongfa: (r3?.gongfa ?? []).length };
};
const out: unknown[] = [snap()];
for (let d = 1; d <= 360; d++) {
  session.advanceDays(1);
  if (d % 60 === 0) out.push(snap());
}
console.log(JSON.stringify(out, null, 2));
