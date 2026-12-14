/**
 * 节奏探针（可玩性重做 1/3 的基线测量）。
 * 两种玩家代理，同一存档起点（只有老祖），同一 30 日节奏：
 * - idle：只推进时间 + 事件一律点默认项（挂机玩家）
 * - active：idle + 每 30 日点一次「一键」按钮（功法分配 / 仙峰一键安排 / 产业一键安排）
 * 婚配与生育按原作概率门槛（yuanfenGate / fertilityGate）由代理触发，等同玩家在窗里点成婚、孕育默认项。
 *
 * 运行：npx vite-node tests/evidence/pace/pace.mts <idle|active> [天数]
 * 产出：tests/evidence/pace/pace-<mode>.json（不进正式测试套件）
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defaultGameConfig, createSeededRandom, MemoryStorage } from "../../../src/core/index.js";
import {
  rollAncestor, createAncestor, commitGeneration, completeOpening, rollGeneration, totemChoices,
} from "../../../src/core/roster.js";
import { getRole1 } from "../../../src/core/settlement.js";
import { applyEventOption } from "../../../src/core/events/index.js";
import { subscribeEvents } from "../../../src/ui/shell/eventBus.js";
import type { EventPacket } from "../../../src/core/events/types.js";
import { GameSession } from "../../../src/app/GameSession.js";
import {
  yuanfenGate, rollSpouse, settleWedding, fertilityGate, childIntervalsFor, conceiveChild,
} from "../../../src/core/marriage.js";
import { gongfaFenpei } from "../../../src/core/gongfa.js";
import { fenpeiXianfengSorted } from "../../../src/core/peak.js";
import { initEstateRoleset, unlockEstateSlot } from "../../../src/core/estate.js";
import { configureBalance } from "../../../src/core/balance.js";

if (process.env.PACE_BALANCE === "1") {
  configureBalance({
    expCurve: true,
    expSpeed: Number(process.env.PACE_SPEED ?? 0.15),
    familyCap: Number(process.env.PACE_CAP ?? 39),
    expBands: process.env.PACE_BANDS ? (JSON.parse(process.env.PACE_BANDS) as Array<[number, number]>) : [],
    useScale: Number(process.env.PACE_USE ?? 0.3),
    incomeScale: Number(process.env.PACE_INCOME ?? 1),
  });
}

const MODE = (process.argv[2] ?? "idle") as "idle" | "active";
const DAYS = Number(process.argv[3] ?? 36000);
const OUT = fileURLToPath(new URL("./pace-" + MODE + ".json", import.meta.url));

const storage = new MemoryStorage();
const session = new GameSession({ storage, rng: createSeededRandom(20261213) });
const data = session.data;
const deps = { config: defaultGameConfig, rng: createSeededRandom(777001) };
const preview = rollAncestor(defaultGameConfig, createSeededRandom(20261213));
createAncestor(data, deps, { ...preview, xing: "王", ming: "玄德" });
commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(778)));
const choices = totemChoices(defaultGameConfig);
completeOpening(data, deps, Number((choices[0] as { id?: unknown } | undefined)?.id ?? 201));

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const alive = () => Object.values(data.roleInfo1.objs).filter((r) => !num(r.death) && !num(r.embryonic));
const maxJinjie = () => alive().reduce((m, r) => Math.max(m, num(r.jinjie)), 0);

interface Sample {
  day: number; year: number; month: number; alive: number; maxJinjie: number;
  gold: number; shenyuan: number; diamond: number; embryo: number;
  events: number; weddings: number; conceptions: number; births: number; goldAdd: number;
  realMs: number;
}
const samples: Sample[] = [];
const key = ["firstWedding", "firstEmbryo", "firstBirth", "alive5", "alive10", "alive20", "alive39",
  "gold1e5", "gold1e6", "gold1e7", "gold1e8", "jinjie20", "jinjie40", "jinjie52"] as const;
const milestones: Record<(typeof key)[number], number | null> = {
  firstWedding: null, firstEmbryo: null, firstBirth: null, alive5: null, alive10: null,
  alive20: null, alive39: null, gold1e5: null, gold1e6: null, gold1e7: null, gold1e8: null,
  jinjie20: null, jinjie40: null, jinjie52: null,
};
const hit = (k: (typeof key)[number], cond: boolean, day: number) => {
  if (cond && milestones[k] === null) milestones[k] = day;
};

let events = 0; let weddings = 0; let conceptions = 0; let births = 0; let realMs = 0; let goldZeroDay = 0;
let prevEmbryo = new Set<string>();
const packets: EventPacket[] = [];
const unsub = subscribeEvents((p) => { packets.push(p as unknown as EventPacket); });

for (let day = 1; day <= DAYS; day++) {
  realMs += session.clock.currentDayStepCentiseconds() * 10;
  session.advanceDays(1);
  if (goldZeroDay === 0 && num(data.base.gold) <= 0) goldZeroDay = day;

  // 出生判定：胚胎表里消失且成员在世 → 真实出生（婚礼新建配偶不会走胚胎表）
  const embryoNow = new Set(Object.keys(data.embryonicRole.objs));
  for (const id of prevEmbryo) {
    if (embryoNow.has(id)) continue;
    const r = getRole1(data, Number(id));
    if (r && !num(r.death)) { births += 1; hit("firstBirth", true, day); }
  }
  prevEmbryo = embryoNow;

  const cand = packets.find((p) => {
    const pl = p.payload as { requiresPlayerChoice?: boolean; options?: Array<{ id: string; disabled?: boolean }> } | undefined;
    return !!pl && pl.requiresPlayerChoice === true && Array.isArray(pl.options) && pl.options.some((o) => !o.disabled);
  });
  if (cand) {
    const pl = cand.payload as { options: Array<{ id: string; disabled?: boolean }> };
    const opt = (pl.options.find((o) => !o.disabled) ?? pl.options[0]).id;
    applyEventOption({ data, deps, date: session.getDate() }, cand, opt);
    events += 1;
    packets.length = 0;
  }

  if (day % 30 === 0) {
    if (MODE === "active") {
      try { gongfaFenpei(data, deps); } catch { /* 代理动作失败不中止 */ }
      try { fenpeiXianfengSorted(data, deps); } catch {}
      // 真实玩家会点「扩建」：能扩就扩，扩不动就算了
      for (const eid of [101, 102, 103, 104, 105, 106, 107]) {
        for (let slot = 1; slot <= 6; slot++) {
          try { unlockEstateSlot(data, deps, eid, slot); } catch {}
        }
      }
      try { initEstateRoleset(data, deps); } catch {}
    }

    for (let guard = 0; guard < 3; guard++) {
      const gate = yuanfenGate(data, deps);
      if (!gate.hit || !gate.target) break;
      const proposer = gate.target;
      if (num(proposer.peiou) > 0) break;
      const spouse = rollSpouse(deps, proposer, 1);
      if (!spouse) break;
      const r = settleWedding(data, deps, num(proposer.id), spouse, 1);
      if (!r.married || !r.spouseId) break;
      weddings += 1;
      hit("firstWedding", true, day);
    }

    const fg = fertilityGate(data, deps);
    if (fg.hit && fg.target) {
      const motherId = num(fg.target.sex) === 2 ? num(fg.target.id) : num(fg.target.peiou);
      const iv = childIntervalsFor(data, deps, motherId);
      if (iv) {
        const r = conceiveChild(data, deps, {
          motherId, tianzMin: iv.tianz[0], tianzMax: iv.tianz[1], bodyLo: iv.body[0], bodyHi: iv.body[1],
        });
        if (r.ok) { conceptions += 1; hit("firstEmbryo", true, day); }
      }
    }

    const d = session.getDate();
    const a = alive().length;
    const mj = maxJinjie();
    samples.push({
      day, year: d.year, month: d.month, alive: a, maxJinjie: mj,
      gold: num(data.base.gold), shenyuan: num(data.base.shenyuan), diamond: num(data.base.diamond),
      embryo: Object.keys(data.embryonicRole.objs).length, events, weddings, conceptions, births,
      goldAdd: num(data.base.goldAdd), realMs,
    });
    hit("alive5", a >= 5, day); hit("alive10", a >= 10, day);
    hit("alive20", a >= 20, day); hit("alive39", a >= 39, day);
    hit("gold1e5", num(data.base.gold) >= 1e5, day);
    hit("gold1e6", num(data.base.gold) >= 1e6, day);
    hit("gold1e7", num(data.base.gold) >= 1e7, day);
    hit("gold1e8", num(data.base.gold) >= 1e8, day);
    hit("jinjie20", mj >= 20, day); hit("jinjie40", mj >= 40, day); hit("jinjie52", mj >= 52, day);
  }
}
unsub();

const last = samples[samples.length - 1];
const report = { mode: MODE, days: DAYS, seed: 20261213, milestones, weddings, conceptions, births, events, realMs, goldZeroDay, end: last, samples };
writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ mode: MODE, milestones, weddings, conceptions, births, events, end: last }, null, 2));
