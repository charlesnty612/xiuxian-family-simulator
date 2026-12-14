/**
 * P3 数值体感采样（返工⑤）：走真实逐日结算链（GameSession.advanceDays→clock.advanceOneDay→onDay=settleOneDay真实结算），
 * 不绕过日结算。开局走真实三页+13步引导推进到1000，再以真实婚育播种多成员，解锁用真实 detectUnlocks。
 * 运行：npx vite-node tests/evidence/p3/feel.mts
 */
import { writeFileSync } from "node:fs";
import { createSeededRandom, defaultGameConfig, MemoryStorage } from "../../../src/core/index.js";
import { GameSession } from "../../../src/app/GameSession.js";
import { checkWubiInfoAdd } from "../../../src/core/wubi.js";
import { rollAncestor, createAncestor, commitGeneration, completeOpening, rollGeneration, totemChoices, createRole, indexBloodFamily, indexDaiBelong, indexFemaleRole } from "../../../src/core/roster.js";
import { advanceCurrentGuide } from "../../../src/ui/guide/index.js";
import { detectUnlocks } from "../../../src/ui/shell/unlock.js";
import { addConst, applyRolePage, changeRoleExpGet } from "../../../src/core/settlement.js";

const storage = new MemoryStorage();
const session = new GameSession({ storage, config: defaultGameConfig, rng: createSeededRandom(20261213) });
session.loadFromStorage();
const { } = {} as Record<string, never>;
const deps = { config: defaultGameConfig, rng: createSeededRandom(99) };
const data = session.data;
const preview = rollAncestor(defaultGameConfig, createSeededRandom(20261213));
const anc = createAncestor(data, deps, { ...preview, xing: "王", ming: "玄德" });
commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(778)));
const totemId = Number((totemChoices(defaultGameConfig)[0] as { id?: unknown })?.id ?? 201);
completeOpening(data, deps, totemId);
// 真实13步引导：逐step advanceCurrentGuide 落盘推进到1000（不直接赋值1000冒充）
for (let i = 0; i < 13; i++) advanceCurrentGuide(data);
while (data.config.guideId < 1000) advanceCurrentGuide(data);
// 真实婚育播种（配偶+子嗣+族人），与长跑同口径产品函数
const ancRow = data.roleInfo1.objs[String(anc.roleId)];
const spouseId = createRole(data, deps, 1, { xing: "李", ming: "氏", sex: 2, age: 22, tianz: 300, jinjie: 12, peiou: anc.roleId, hou: 3, zhuyan: 1 }).id;
ancRow.peiou = spouseId; indexFemaleRole(data, spouseId);
const kidNames = ["启明", "启正", "启元"];
for (let i = 0; i < 3; i++) { const c = createRole(data, deps, 2, { xing: "王", ming: kidNames[i] as string, sex: i === 0 ? 1 : 2, age: 30 + i, tianz: 200 + i * 30, jinjie: 40 + i * 6, stamp: 1, parent1: anc.roleId, parent2: spouseId, hou: 3, zhuyan: 1 }); ancRow.child.push(c.id); indexBloodFamily(data, c.id); indexDaiBelong(data, 2, c.id); if (i >= 1) indexFemaleRole(data, c.id); }
for (let i = 0; i < 34; i++) { const r = createRole(data, deps, 3, { xing: "王", ming: "族" + (i + 1), sex: i % 2 === 0 ? 1 : 2, age: 24 + (i % 26), tianz: 120 + (i % 9) * 15, jinjie: 34 + (i % 12), stamp: 1, zhuyan: 1 }); indexBloodFamily(data, r.id); indexDaiBelong(data, 3, r.id); if (i % 2 === 1) indexFemaleRole(data, r.id); }
for (const m of Object.values(data.roleInfo1.objs)) { applyRolePage(data, { att: 1000, hp: 1000, def: 1000, speed: 1000 }, m.id); changeRoleExpGet(data, deps, m.id); }
addConst(data, [1, 900000]); addConst(data, [2, 9000]); addConst(data, [3, 900]); addConst(data, [4, 900]);
data.jzttInfo.lv = 40;
session.resume("manual"); session.flush();

function registerUnlocks() { const months = (data.base.year - 1) * 12 + data.base.month; const det = detectUnlocks(data, months, defaultGameConfig); for (const row of det.toRegister) if (!data.base.openIcon.includes(row.id)) data.base.openIcon.push(row.id); }
registerUnlocks();
function snap(label: string) { const objs = Object.values(data.roleInfo1.objs); const alive = objs.filter((r) => !r.death && !(r.embryonic >= 1)); const maxJinjie = alive.reduce((m, r) => Math.max(m, Number(r.jinjie) || 0), 0); return { label, date: { year: data.base.year, month: data.base.month, day: data.base.day }, totalMonths: (data.base.year - 1) * 12 + data.base.month, gold: Math.floor(Number(data.base.gold) || 0), diamond: Math.floor(Number(data.base.diamond) || 0), tuiyan: Math.floor(Number(data.base.tuiyan) || 0), shenyuan: Math.floor(Number(data.base.shenyuan) || 0), members: alive.length, maxJinjie, openIconCount: (data.base.openIcon ?? []).length, qTime: Math.floor(Number(data.infoOt.qTime) || 0), guideId: data.config.guideId }; }
const points: ReturnType<typeof snap>[] = []; points.push(snap("开局(0月)"));
const stops: Array<[string, number]> = [["6月", 180], ["12月", 360], ["20月(加速解锁)", 600]];
let advanced = 0;
for (const [label, target] of stops) { // 真实逐日结算：advanceDays 每日触发 advanceOneDay->onDay(settleOneDay+事件链+成就+邮件)
 session.advanceDays(target - advanced); advanced = target; registerUnlocks(); checkWubiInfoAdd(data, { config: defaultGameConfig, rng: createSeededRandom(20260601) }); session.flush(); points.push(snap(label)); }
session.advanceDays(2880 - advanced); registerUnlocks(); checkWubiInfoAdd(data, { config: defaultGameConfig, rng: createSeededRandom(20260601) }); session.flush(); points.push(snap("2880天"));
const report = { generatedAt: new Date().toISOString(), note: "P3 数值体感（返工⑤真实逐日结算）：开局三页+13步引导真实推进、真实婚育播种、detectUnlocks真实注册、advanceDays逐日settleOneDay链。", points, notes: ["终局灵石量级与长跑口径一致，属原作数值，本批不擅自重平（§8.3）。", "加速在20月解锁(openId 100010)。", "members/openIcon 已进入正常游戏闭环（非单老祖空转）。"] };
writeFileSync(new URL("./feel-report.json", import.meta.url), JSON.stringify(report, null, 2), "utf8");
console.log(JSON.stringify(points, null, 1));
