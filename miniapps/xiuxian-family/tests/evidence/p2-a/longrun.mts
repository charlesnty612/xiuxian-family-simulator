/**
 * P2-A 长跑与路由验收（集成层自检，不进正式测试套件）。
 * 运行：npx vite-node tests/evidence/p2-a/longrun.mts
 *
 * 五件事：
 * 1) 真机路径长跑 2880 天（GameSession.advanceDays，真实每日结算 + 事件链），统计异常与事件包；
 * 2) 本批 9 类事件（4/14/15/17/18/25/26/31/32）路由体检：handler/applier 齐全、不再回落「尚未实现结算」；
 * 3) 存档 43 分键、NaN/Infinity/undefined 零泄漏；
 * 4) 本批新增数值面抽样读数（宝物/炼丹/制符/地脉/灵纹/大阵）；
 * 5) 落 tests/evidence/p2-a/longrun-report.json（有问题时进程非 0）。
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createDefaultSave, defaultGameConfig, createSeededRandom, MemoryStorage, SAVE_KEYS } from "../../../src/core/index.js";
import { SAVE_GAME_KEY } from "../../../src/core/saveKeys.js";
import {
  rollAncestor, createAncestor, commitGeneration, completeOpening, rollGeneration, createRole, totemChoices,
} from "../../../src/core/roster.js";
import { getRole1, addConst, applyRolePage, changeRoleExpGet } from "../../../src/core/settlement.js";
import { addProp } from "../../../src/core/propStore.js";
import { addBaowu } from "../../../src/core/marriage.js";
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
const session = new GameSession({ storage, rng: createSeededRandom(20261213) });
const data = session.data;
const deps = { config: defaultGameConfig, rng: createSeededRandom(777001) };
const preview = rollAncestor(defaultGameConfig, createSeededRandom(20261213));
const anc = createAncestor(data, deps, { ...preview, xing: "王", ming: "玄德" });
commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(778)));
const choices = totemChoices(defaultGameConfig);
const totemId = Number((choices[0] as { id?: unknown } | undefined)?.id ?? 201);
const opened = completeOpening(data, deps, totemId);
check(!!getRole1(data, anc.roleId), "开局:老祖落盘");
check(opened.unlockedIds.length === 40, "开局:图腾专属功法预建 40 行", "ids=" + opened.unlockedIds.length);

// 资源垫底 + 图腾拉高（让门槛可达）
data.jzttInfo.lv = 40;
addConst(data, [1, 50000000]);
addConst(data, [2, 500000]);
addConst(data, [3, 50000]);
addConst(data, [4, 50000]);
data.dazhenInfo.num = (data.dazhenInfo.num || 0) + 2000;
addProp(data, 4101, 10);
addProp(data, 4102, 10);

// 本批 9 类事件的门槛需要 openIcon 里的功能位（14/15 100004、17/18 100006、31/32 100008）
for (const id of [100004, 100006, 100008, 100009, 100013, 100012]) {
  if (!data.base.openIcon.includes(id)) data.base.openIcon.push(id);
}

// 人口：配偶 + 三代子嗣；并造足本批各系统的候选
const ancRow = getRole1(data, anc.roleId)!;
const spouseId = createRole(data, deps, 1, {
  xing: "李", ming: "氏", sex: 2, age: 20, tianz: 300, jinjie: 12, peiou: anc.roleId, hou: 3,
}).id;
ancRow.peiou = spouseId;
data.femaleRole.objs[String(spouseId)] = {} as never;
for (let i = 0; i < 3; i++) {
  const c = createRole(data, deps, 2, {
    xing: "王", ming: ["启明", "启正", "启元"][i] as string, sex: i === 0 ? 1 : 2, age: 18 + i,
    tianz: 120 + i * 10, jinjie: 30 + i * 10, stamp: 1, parent1: anc.roleId, parent2: spouseId, hou: 3,
  });
  ancRow.child.push(c.id);
  if (i >= 1) data.femaleRole.objs[String(c.id)] = {} as never;
}
const members = Object.values(data.roleInfo1.objs);
check(members.length === 5, "建族:老祖+配偶+三子", "count=" + members.length);

// 给每位成员初始四维，便于观察宝物/设施加成
for (const m of members) {
  applyRolePage(data, { att: 1000, hp: 1000, def: 1000, speed: 1000 }, m.id);
  changeRoleExpGet(data, deps, m.id);
}

// 本批系统播种：宝物库存 + 丹池/符池 + 地脉/灵纹/大阵
for (const baoId of [210101, 210102, 220101, 230101, 240101]) addBaowu(data, baoId, 3);
data.liandan.danNum = 2;
data.liandan.danli = 30;
data.zhifu.fuNum = 2;
data.zhifu.fuli = 30;
data.diMaiInfo.id = 3;
data.diMaiInfo.lwid = 10;
data.dazhenInfo.lvArr = [2, 1, 0, 0];
data.dazhenInfo.addArr = [4, 2, 0, 0];

// 三职业：至少各一名已入门/可晋升者，保证 15/18/32 与 25/26 有候选
const alch = members[1];
alch.liandan = 3;
const smith = members[2];
smith.lianqi = 3;
const fu = members[3];
fu.zhifu = 3;

// ---------- 2) 2880 天长跑 ----------
const packets: EventPacket[] = [];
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
  const cand = packets.find((p) => {
    const pl = p.payload as { requiresPlayerChoice?: boolean; options?: Array<{ id: string; disabled?: boolean }> } | undefined;
    return !!pl && pl.requiresPlayerChoice === true && Array.isArray(pl.options) && pl.options.some((o) => !o.disabled);
  });
  if (cand) {
    const pl = cand.payload as { options: Array<{ id: string; disabled?: boolean }> };
    const optId = (pl.options.find((o) => !o.disabled) ?? pl.options[0]).id;
    const r = applyEventOption({ data, deps, date: session.getDate() }, cand, optId);
    applied.push({ type: cand.type, kind: cand.kind, optionId: optId, ok: r.ok, text: r.text });
    if (String(r.text).includes("尚未实现结算")) problems.push("事件未实现结算: type=" + cand.type);
    packets.length = 0;
  }
}
unsub();
check(errorCount === 0, "长跑:2880 天零异常", errMsgs.join(" | "));

// ---------- 3) 本批 9 类事件路由体检 ----------
const routeTypes = [4, 14, 15, 17, 18, 25, 26, 31, 32];
const routeReport: Array<{ type: number; hasHandler: boolean; hasApplier: boolean; text: string; routed: boolean }> = [];
for (const type of routeTypes) {
  const handler = getEventHandler(type);
  const applier = getEventApplier(type);
  const probe: EventPacket = {
    type,
    payload: { title: "probe", body: "probe", requiresPlayerChoice: true, options: [{ id: "probe", label: "probe", applySpec: {} }] },
  };
  const r = applyEventOption({ data, deps, date: { year: 1, month: 1, day: 2 } }, probe, "probe");
  const routed = !String(r.text).includes("尚未实现结算");
  routeReport.push({ type, hasHandler: !!handler, hasApplier: !!applier, text: r.text, routed });
  check(!!handler, "路由:type " + type + " 有处理器");
  check(!!applier, "路由:type " + type + " 有领域结算器");
  check(routed, "路由:type " + type + " 不走未实现兜底", r.text);
}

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
const SUB = SAVE_GAME_KEY;
const subKeys = Object.keys(dump).filter((k) => k.startsWith(SUB));
check(subKeys.length === 43, "存档:落盘分键恰好 43 个", "subkeys=" + subKeys.length);
const badHits: string[] = [];
function scan(v: unknown, path: string): void {
  if (v === undefined) { badHits.push(path + "=undefined"); return; }
  if (typeof v === "number" && !Number.isFinite(v)) { badHits.push(path + "=" + String(v)); return; }
  if (v && typeof v === "object") for (const [k, val] of Object.entries(v as Record<string, unknown>)) scan(val, path + "." + k);
}
for (const k of SAVE_KEYS) scan((data as unknown as Record<string, unknown>)[k], k);
check(badHits.length === 0, "存档:NaN/Infinity/undefined 零泄漏", badHits.slice(0, 5).join(", "));

// ---------- 5) 读数 ----------
const sampleMember = members[0];
const readings = {
  members: members.length,
  baowuRows: Object.keys(data.baowuInfo.objs).length,
  liandanPool: { danNum: data.liandan.danNum, danli: data.liandan.danli, pos: [...data.liandan.pos] },
  zhifuPool: { fuNum: data.zhifu.fuNum, fuli: data.zhifu.fuli, pos: [...data.zhifu.pos] },
  diMaiId: data.diMaiInfo.id,
  lingwenId: data.diMaiInfo.lwid,
  dazhen: { lvArr: [...data.dazhenInfo.lvArr], addArr: [...data.dazhenInfo.addArr], num: data.dazhenInfo.num },
  sampleExpDay: Number((data.roleInfo3.objs[String(sampleMember.id)] as { expDay?: number } | undefined)?.expDay ?? 0),
  gold: data.base.gold,
};
for (const [k, v] of Object.entries(readings)) notes.push("READ " + k + " = " + JSON.stringify(v));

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
  appliedSample: applied.slice(0, 15),
  routeReport,
  readings,
  notes,
  problems,
};
writeFileSync(new URL("./longrun-report.json", import.meta.url), JSON.stringify(report, null, 2), "utf8");
console.log("problems:", problems.length);
console.log("applied events:", applied.length, "types:", JSON.stringify(eventTypeHits));
console.log("out:", OUT_DIR);
if (problems.length > 0) process.exit(1);
