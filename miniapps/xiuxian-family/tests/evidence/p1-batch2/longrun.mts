/**
 * P1 第二批长跑与路由验收脚本（集成层自检，不进正式测试套件）。
 * 用 vite-node 执行：`npx vite-node tests/evidence/p1-batch2/longrun.mts`
 *
 * 三件事：
 * 1) 真机路径长跑 2880 天（GameSession.advanceDays，走真实每日结算 + 事件链），统计异常与事件包；
 * 2) 领域路由体检：对 1/2/3/5/7/8/11/12/19/29 各造一个包走 applyEventOption，
 *    确认不再落到「该事件尚未实现结算」，并记录实际返回文案；
 * 3) 存档体检：43 分键、NaN/Infinity/undefined 泄漏扫描、体积读数。
 *
 * 产物：tests/evidence/p1-batch2/longrun-report.json（断言失败时进程非 0 退出）。
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createDefaultSave, defaultGameConfig, createSeededRandom, MemoryStorage, SAVE_KEYS } from "../../../src/core/index.js";
import { SAVE_GAME_KEY } from "../../../src/core/saveKeys.js";
import {
  rollAncestor, createAncestor, commitGeneration, completeOpening, rollGeneration, createRole, totemChoices,
} from "../../../src/core/roster.js";
import { getRole1, addConst } from "../../../src/core/settlement.js";
import { addProp } from "../../../src/core/propStore.js";
import { applyEventOption, getEventApplier, getEventHandler } from "../../../src/core/events/index.js";
import { subscribeEvents } from "../../../src/ui/shell/eventBus.js";
import type { EventPacket } from "../../../src/core/events/types.js";
import { GameSession } from "../../../src/app/GameSession.js";

const OUT_DIR = fileURLToPath(new URL("./", import.meta.url));
const problems: string[] = [];
const notes: string[] = [];
const check = (cond: boolean, label: string, detail = ""): void => {
  notes.push((cond ? "PASS " : "FAIL ") + label + (detail ? " :: " + detail : ""));
  if (!cond) problems.push(label + (detail ? " :: " + detail : ""));
};

// ---------- 1) 新档 + 开局三页 ----------
const storage = new MemoryStorage();
storage.setItem("xxsj-save", JSON.stringify(createDefaultSave(1730000000000)));
const session = new GameSession({ storage, rng: createSeededRandom(20261212) });
const data = session.data;
const deps = { config: defaultGameConfig, rng: createSeededRandom(777001) };
const preview = rollAncestor(defaultGameConfig, createSeededRandom(20261212));
const anc = createAncestor(data, deps, { ...preview, xing: "王", ming: "玄德" });
commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(777)));
const choices = totemChoices(defaultGameConfig);
const totemId = Number((choices[0] as { id?: unknown } | undefined)?.id ?? 201);
const opened = completeOpening(data, deps, totemId);
check(!!getRole1(data, anc.roleId), "开局:老祖落盘");
check(data.config.guideId === 1000, "开局:guideId=1000", "guideId=" + data.config.guideId);
check(opened.unlockedIds.length === 40, "开局:图腾专属功法预建 40 行", "ids=" + opened.unlockedIds.length);
check(Object.keys(data.gfInfo.objs).length === 40, "开局:gfInfo 行数", "rows=" + Object.keys(data.gfInfo.objs).length);

// 图腾等级拉高（让 lv 门与守护门槛可达），资源垫底
data.jzttInfo.lv = 40;
addConst(data, [1, 5000000]);
addConst(data, [2, 50000]);
addConst(data, [3, 5000]);
addConst(data, [4, 5000]);
data.dazhenInfo.num = (data.dazhenInfo.num || 0) + 200;
addProp(data, 4101, 10);
addProp(data, 4102, 10);

// 婚育面人口：配偶 + 三代子嗣（让 1/3/12 有候选）
const ancRow = getRole1(data, anc.roleId)!;
const spouseId = createRole(data, deps, 1, {
  xing: "李", ming: "氏", sex: 2, age: 20, tianz: 300, jinjie: 3, peiou: anc.roleId, hou: 3,
}).id;
ancRow.peiou = spouseId;
data.femaleRole.objs[String(spouseId)] = {} as never;
for (let i = 0; i < 2; i++) {
  const c = createRole(data, deps, 2, {
    xing: "王", ming: ["启明", "启正"][i] as string, sex: i === 0 ? 1 : 2, age: 8 + i,
    tianz: 120, jinjie: 2, stamp: 1, parent1: anc.roleId, parent2: spouseId, hou: i === 0 ? 3 : 3,
  });
  ancRow.child.push(c.id);
  if (i === 1) data.femaleRole.objs[String(c.id)] = {} as never;
}
check(Object.keys(data.roleInfo1.objs).length === 4, "建族:老祖+配偶+二子", "count=" + Object.keys(data.roleInfo1.objs).length);

// ---------- 2) 2880 天长跑 ----------
const packets: EventPacket[] = [];
// 壳层总线的包是 ui/shell 的同形类型（payload: unknown），此处按 core 契约断言后使用。
const unsub = subscribeEvents((p) => { packets.push(p as unknown as EventPacket); });
const applied: Array<{ type: number; kind?: number; optionId: string; ok: boolean; text: string }> = [];
let errorCount = 0;
const errMsgs: string[] = [];
for (let day = 1; day <= 2880; day++) {
  try {
    session.advanceDays(1);
  } catch (e) {
    errorCount++;
    if (errMsgs.length < 5) errMsgs.push("day " + day + ": " + String(e));
    break;
  }
  // 真实结算：对当日选择型包选第一个可选项（模拟玩家），验证领域结算器被路由到
  const cand = packets.find((p) => {
    const pl = p.payload as { requiresPlayerChoice?: boolean; options?: Array<{ id: string; disabled?: boolean }> } | undefined;
    return !!pl && pl.requiresPlayerChoice === true && Array.isArray(pl.options) && pl.options.some((o) => !o.disabled);
  });
  if (cand) {
    const pl = cand.payload as { options: Array<{ id: string; disabled?: boolean }> };
    const optId = (pl.options.find((o) => !o.disabled) ?? pl.options[0]).id;
    const before = JSON.stringify(data);
    const r = applyEventOption({ data, deps, date: session.getDate() }, cand, optId);
    applied.push({ type: cand.type, kind: cand.kind, optionId: optId, ok: r.ok, text: r.text });
    if (String(r.text).includes("尚未实现结算")) problems.push("事件未实现结算: type=" + cand.type);
    if (before === JSON.stringify(data) && r.ok) notes.push("INFO type " + cand.type + " 结算成功但存档无变化（可能为婉拒/无副作用档）");
    packets.length = 0;
  }
}
unsub();
check(errorCount === 0, "长跑:2880 天零异常", errMsgs.join(" | "));
check(packets.length >= 0, "长跑:完成", "applied=" + applied.length);

// ---------- 3) 领域路由体检（逐类型） ----------
const routeReport: Array<{ type: number; hasHandler: boolean; hasApplier: boolean; text: string; routed: boolean }> = [];
const routeTypes = [1, 2, 3, 5, 7, 8, 11, 12, 19, 29];
for (const type of routeTypes) {
  const handler = getEventHandler(type);
  const applier = getEventApplier(type);
  const probe: EventPacket = {
    type,
    payload: {
      title: "probe", body: "probe", requiresPlayerChoice: true,
      options: [{ id: "probe", label: "probe", applySpec: {} }],
    },
  };
  const r = applyEventOption({ data, deps, date: { year: 1, month: 1, day: 2 } }, probe, "probe");
  const routed = !String(r.text).includes("尚未实现结算");
  routeReport.push({ type, hasHandler: !!handler, hasApplier: !!applier, text: r.text, routed });
  check(!!handler, "路由:type " + type + " 有处理器");
  check(routed, "路由:type " + type + " 不走未实现兜底", r.text);
}
// 自动结算型 7 不需要 applier（处理期落盘），其余均有
for (const type of routeTypes.filter((t) => t !== 7)) check(!!getEventApplier(type), "路由:type " + type + " 有领域结算器");

// ---------- 4) 存档体检 ----------
session.flush();
const dump = storage.dump();
let totalBytes = 0;
const perKey: Record<string, number> = {};
for (const k of SAVE_KEYS) {
  const s = JSON.stringify({ [k]: (data as unknown as Record<string, unknown>)[k] });
  perKey[k] = Buffer.byteLength(s, "utf8");
  totalBytes += perKey[k];
}
check(SAVE_KEYS.length === 43, "存档:43 个分键", "keys=" + SAVE_KEYS.length);
// 落盘键必须恰好是 43 个「xxsj_+分键名」；"xxsj-save" 是本探针为触发 GameSession.load 自己预置的引导键，
// 不是产品分键（前缀不同：分键用下划线 xxsj_，引导键用连字符），故按前缀精确断言，避免 44 这个读数被误读。
const SUB = SAVE_GAME_KEY;
const subKeys = Object.keys(dump).filter((k) => k.startsWith(SUB));
const strayKeys = Object.keys(dump).filter((k) => !k.startsWith(SUB));
check(subKeys.length === 43, "存档:落盘分键恰好 43 个", "subkeys=" + subKeys.length + " stray=" + JSON.stringify(strayKeys));
const badHits: string[] = [];
function scan(v: unknown, path: string): void {
  if (v === undefined) { badHits.push(path + "=undefined"); return; }
  if (typeof v === "number" && !Number.isFinite(v)) { badHits.push(path + "=" + String(v)); return; }
  if (v && typeof v === "object") {
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) scan(val, path + "." + k);
  }
}
for (const k of SAVE_KEYS) scan((data as unknown as Record<string, unknown>)[k], k);
check(badHits.length === 0, "存档:NaN/Infinity/undefined 零泄漏", badHits.slice(0, 5).join(", "));

const eventTypeHits: Record<number, number> = {};
for (const a of applied) eventTypeHits[a.type] = (eventTypeHits[a.type] ?? 0) + 1;

const report = {
  generatedAt: new Date().toISOString(),
  days: 2880,
  errorCount,
  errMsgs,
  saveKeys: SAVE_KEYS.length,
  totalBytes,
  topKeys: Object.entries(perKey).sort((a, b) => b[1] - a[1]).slice(0, 8),
  packetsApplied: applied.length,
  eventTypeHits,
  appliedSample: applied.slice(0, 12),
  routeReport,
  domainRegistration: { totemId, prebuiltGongfa: Object.keys(data.gfInfo.objs).length },
  notes,
  problems,
};
writeFileSync(new URL("./longrun-report.json", import.meta.url), JSON.stringify(report, null, 2), "utf8");
console.log("notes:\n" + notes.join("\n"));
console.log("problems:", problems.length);
console.log("out:", OUT_DIR);
if (problems.length > 0) process.exit(1);
