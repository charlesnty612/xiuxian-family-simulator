/**
 * P1 集成长跑验收脚本（任务 9）。纯 Node 执行（tsx 跑 TS），不进正式测试套件。
 * 流程：新档开局三页（rollAncestor->createAncestor->commitGeneration->completeOpening）
 * -> 补配偶与子女 -> 给予资源 -> 逐年推进（session.advanceDays，走真实每日结算+事件链）
 * -> 期间真实触发产业解锁/派人、仙峰派人/升级、功法装备、图腾奇物祭、家族评价晋升、库房买卖、事件选项结算
 * -> 存档体检：43 分键 JSON 体积、NaN/Infinity/undefined 泄漏扫描、资源读数。
 * 产物：tests/evidence/p1-integration/longrun-report.json（注意 tests/evidence 在 tsconfig include 内，
 * 本脚本为 .mts 不被 typecheck 收集；断言失败时进程以非 0 退出并打印原因）。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createDefaultSave, defaultGameConfig, createSeededRandom, MemoryStorage, SAVE_KEYS } from "../../../src/core/index.js";
import {
  rollAncestor, createAncestor, commitGeneration, completeOpening, createRole, rollGeneration, readZibei, ensurePeakRow,
} from "../../../src/core/roster.js";
import { assignPeakMember, upgradePeak, peakCapacityFor } from "../../../src/core/peak.js";
import { equipGongfa, gongfaPool } from "../../../src/core/gongfa.js";
import { ensureEstateRow, unlockEstateSlot, assignEstateRole, listEstates } from "../../../src/core/estate.js";
import { addProp, listProps } from "../../../src/core/propStore.js";
import { listQiwuProps, settleQiwuSacrifice, resetQiwuCooldown } from "../../../src/core/totem.js";
import { canPromotePrestige, promotePrestige, addImpetus, currentTitleRow } from "../../../src/core/prestige.js";
import { getRole1, addConst } from "../../../src/core/settlement.js";
import { applyEventOption } from "../../../src/core/events/index.js";
import { subscribeEvents } from "../../../src/ui/shell/eventBus.js";
import type { EventPacket } from "../../../src/ui/shell/types.js";
import { GameSession } from "../../../src/app/GameSession.js";

const OUT_DIR = fileURLToPath(new URL("./", import.meta.url));
const problems: string[] = [];
const notes: string[] = [];
const check = (cond: boolean, label: string, detail = ""): void => {
  notes.push((cond ? "PASS " : "FAIL ") + label + (detail ? " :: " + detail : ""));
  if (!cond) problems.push(label + (detail ? " :: " + detail : ""));
};
const finite = (v: unknown): boolean => typeof v === "number" && Number.isFinite(v);

// ---------- 1) 新档开局三页 ----------
const storage = new MemoryStorage();
storage.setItem("xxsj-save", JSON.stringify(createDefaultSave(1730000000000)));
const session = new GameSession({ storage, rng: createSeededRandom(20261212) });
const data = session.data;
const deps = { config: defaultGameConfig, rng: createSeededRandom(777001) };
const preview = rollAncestor(defaultGameConfig, createSeededRandom(20261212));
const zibeiRoll = rollGeneration(defaultGameConfig, createSeededRandom(777));
const anc = createAncestor(data, deps, { ...preview, xing: "王", ming: "玄德" });
commitGeneration(data, ["承", "启", "云", "深"]);
const choices = (await import("../../../src/core/roster.js")).totemChoices(defaultGameConfig);
const totemId = Number((choices[0] as { id?: unknown } | undefined)?.id ?? 1);
completeOpening(data, deps, totemId);
const ancRow = getRole1(data, anc.roleId);
check(ancRow !== undefined, "开局:老祖落盘", ancRow ? ancRow.xing + ancRow.ming : "missing");
check(data.config.guideId === 1000, "开局:guideId=1000", "guideId=" + data.config.guideId);
check(JSON.stringify(readZibei(data)) === JSON.stringify(["承", "启", "云", "深"]), "开局:字辈四代落盘", JSON.stringify(readZibei(data)));
check(zibeiRoll.length > 0, "开局:lz_generation 抽字辈可用", "len=" + zibeiRoll.length);

// ---------- 2) 配偶与子女（婚育经济面由结算/成员线承载，P1 集成只造可推进的人口） ----------
const spouseId = createRole(data, deps, 1, { xing: "李", ming: "氏", sex: 2, age: 21, tianz: 55, jinjie: 1, peiou: anc.roleId }).id;
if (ancRow) ancRow.peiou = spouseId;
const childIds: number[] = [];
for (let i = 0; i < 3; i++) {
  const c = createRole(data, deps, 2, {
    xing: "王", ming: ["启明", "启正", "启华"][i], sex: i % 2 === 0 ? 1 : 2, age: 4 + i * 2,
    tianz: 40 + i * 8, jinjie: 1, parent1: anc.roleId, parent2: spouseId, peiou: 0,
  });
  childIds.push(c.id);
  if (ancRow) { if (!Array.isArray(ancRow.child)) ancRow.child = []; ancRow.child.push(c.id); }
}
check(Object.keys(data.roleInfo1.objs).length === 5, "建族:老祖+配偶+三子共5人", "count=" + Object.keys(data.roleInfo1.objs).length);

// ---------- 3) 资源垫底（长跑可达性；真实业务仍走各模块入口） ----------
addConst(data, [1, 5000000]);
addConst(data, [2, 50000]);
addConst(data, [3, 5000]);
addConst(data, [4, 500]);
data.dazhenInfo.num = (data.dazhenInfo.num || 0) + 200;
addProp(data, 4101, 5);
addProp(data, 4102, 5);

// ---------- 4) 事件链订阅记录（真实 onDay 挂载路径） ----------
const packets: EventPacket[] = [];
const unsub = subscribeEvents((p) => { packets.push(p); });
const choiceEvents: Array<{ packet: EventPacket; picked: string; ok: boolean; text: string }> = [];

// ---------- 5) 逐年推进（约 8 年 = 2880 天） ----------
const YEARS = 8;
let estateDone = false, peakDone = false, gongfaDone = false, totemDone = false, prestigeDone = false, propDone = false;
let errorCount = 0;
const errMsgs: string[] = [];
for (let day = 0; day < YEARS * 360; day++) {
  try {
    session.advanceDays(1);
  } catch (e) {
    errorCount++;
    if (errMsgs.length < 5) errMsgs.push("day " + day + ": " + String(e));
    break;
  }
  const y = data.base.year;
  if (!estateDone && y >= 1) {
    const r0 = ensureEstateRow(data, deps, 101);
    r0.count = 1; // 获得场所（原作购得/解锁产业后 count>0；P1 无购买入口，集成脚本直置）
    const u = unlockEstateSlot(data, deps, 101, 2); // slot2 对应表 num=3, need=2|20
    const a = assignEstateRole(data, deps, 101, 2, anc.roleId);
    check(u.ok === true && a.ok === true && r0.id === 101, "产业:解锁并派人", "unlock=" + JSON.stringify(u) + " assign=" + JSON.stringify(a) + " lock=" + JSON.stringify(r0.lock) + " add=" + r0.add);
    estateDone = true;
  }
  if (!peakDone && y >= 1) {
    ensurePeakRow(data, anc.peakId, 1);
    const cap = peakCapacityFor(data, deps, anc.peakId);
    const asg = cap > 0 ? assignPeakMember(data, deps, anc.peakId, 0, anc.roleId) : "full";
    const up = upgradePeak(data, deps, anc.peakId);
    check(asg === "ok", "仙峰:派人入峰", "assign=" + asg + " cap=" + cap);
    notes.push("INFO 仙峰:首次升级 up=" + up + "（title-locked 为评价阶门槛）");
    if (up !== "ok") {
      data.shijiaInfo.titId = Math.max(data.shijiaInfo.titId, 5);
      const up2 = upgradePeak(data, deps, anc.peakId);
      check(up2 === "ok", "仙峰:达评价门槛后升级成功(lz_peak 行-id 进位)", "up2=" + up2);
    }
    peakDone = true;
  }
  if (!gongfaDone && y >= 1) {
    const pool = gongfaPool(data, deps);
    const open = pool.find((g) => !g.locked);
    const target = open ?? pool[0];
    const eq = target ? equipGongfa(data, deps, target.id, anc.roleId, 0) : "no-gongfa";
    check(eq === "ok", "功法:装备首本可用功法", "equip=" + eq + " gongId=" + (target ? target.id : -1) + " pool=" + pool.length);
    gongfaDone = true;
  }
  if (!totemDone && y >= 2) {
    const items = listQiwuProps(data, deps).filter((i) => i.num > 0);
    const sel = items.slice(0, 2).map((i) => i.propId);
    const res = sel.length > 0 ? settleQiwuSacrifice(data, deps, sel) : null;
    check(res !== null && res.ok === true, "图腾:奇物祭结算", res ? "gained=" + JSON.stringify(res.gained) + " expGain=" + res.expGain : "无奇物可选");
    totemDone = true;
  }
  if (!prestigeDone && y >= 2) {
    addImpetus(data, 100000);
    const can = canPromotePrestige(data, deps);
    const titBefore = data.shijiaInfo.titId;
    const pr = promotePrestige(data, deps);
    check(can === true && pr.upped === true, "评价:家族评价晋升", "tit " + titBefore + "->" + data.shijiaInfo.titId + " result=" + JSON.stringify(pr));
    prestigeDone = true;
  }
  if (!propDone && y >= 2) {
    const inv = listProps(data, defaultGameConfig);
    check(inv.length > 0, "库房:道具清单非空", "kinds=" + inv.length + " first=" + (inv[0] ? inv[0].id + "x" + inv[0].num : "-"));
    propDone = true;
  }
  // 事件选项结算（至多 3 次真实选择，验证注入链路）
  if (choiceEvents.length < 3) {
    const cand = packets.find((p) => {
      const pl = p.payload as { requiresPlayerChoice?: boolean; options?: Array<{ id: string }> } | undefined;
      return !!pl && pl.requiresPlayerChoice === true && Array.isArray(pl.options) && pl.options.length > 0;
    });
    if (cand) {
      const pl = cand.payload as { options: Array<{ id: string }> };
      const optId = pl.options[0]?.id ?? "";
      const dateNow = session.getDate();
      const before = JSON.stringify(data.roleInfo1.objs[String(anc.roleId)] ?? {});
      const r = applyEventOption({ data, deps, date: dateNow }, cand as never, optId);
      const after = JSON.stringify(data.roleInfo1.objs[String(anc.roleId)] ?? {});
      const onApplyOk = typeof (cand.payload as { onApply?: unknown }).onApply === "function";
      check(onApplyOk, "事件:payload.onApply 已绑定会话结算器", "type=" + cand.type);
      check(r.ok === true, "事件:选项结算成功", "type=" + cand.type + " opt=" + optId + " text=" + r.text);
      notes.push("INFO 事件结算变化: 老祖行" + (before !== after ? "已变" : "未变") + " | 结算后资源 gold=" + data.base.gold + " diamond=" + data.base.diamond + " tuiyan=" + data.base.tuiyan + " shenyuan=" + data.base.shenyuan + "（药浴类改目标成员天资，非老祖行）");
      choiceEvents.push({ packet: cand, picked: optId, ok: r.ok, text: r.text });
    }
  }
}
unsub();
check(errorCount === 0, "长跑:2880天零异常", errMsgs.join(" | "));
check(packets.length > 0, "事件链:真实事件包到达(经 GameSession.onDay 挂载)", "packets=" + packets.length + " types=" + [...new Set(packets.map((p) => p.type))].join(","));
check(choiceEvents.length > 0, "事件:至少完成一次真实选项结算", "count=" + choiceEvents.length);
if (choiceEvents.length === 0) notes.push("WARN 事件链 8 年内未出现可选项事件包（链框架命中但多为自动结算型或未命中窗口）；浏览器侧将用定时事件(8月8日药浴/仙路日)补测选择型。");

// ---------- 6) 冷却复位后再祭一次（图腾冷却真实流转） ----------
resetQiwuCooldown(data);
const items2 = listQiwuProps(data, deps).filter((i) => i.num > 0);
if (items2.length > 0) {
  const res2 = settleQiwuSacrifice(data, deps, items2.slice(0, 1).map((i) => i.propId));
  check(res2.ok === true, "图腾:冷却复位后可再祭", "gained=" + JSON.stringify(res2.gained) + " expGain=" + res2.expGain);
}

// ---------- 7) 存档体积与泄漏扫描 ----------
session.flush();
const dump = storage.dump();
const sizeOf = (s: string): number => Buffer.byteLength(s, "utf8");
let totalBytes = 0;
const perKey: Record<string, number> = {};
for (const k of SAVE_KEYS) {
  const serialized = JSON.stringify({ [k]: (data as unknown as Record<string, unknown>)[k] });
  perKey[k] = sizeOf(serialized);
  totalBytes += perKey[k];
}
const topKeys = Object.entries(perKey).sort((a, b) => b[1] - a[1]).slice(0, 8);
function scanBad(v: unknown, path: string, hits: string[]): void {
  if (typeof v === "number") { if (!Number.isFinite(v)) hits.push(path + "=" + String(v)); return; }
  if (v === undefined) { hits.push(path + "=undefined"); return; }
  if (Array.isArray(v)) { v.forEach((x, i) => scanBad(x, path + "[" + i + "]", hits)); return; }
  if (typeof v === "object" && v !== null) { for (const [k, x] of Object.entries(v)) scanBad(x, path ? path + "." + k : k, hits); }
}
const bad: string[] = [];
scanBad(data as unknown, "", bad);
check(bad.length === 0, "存档体检:无 NaN/Infinity/undefined 泄漏", bad.slice(0, 10).join(" | ") || "clean");
const resFieldsOk = [data.base.gold, data.base.diamond, data.base.tuiyan, data.base.shenyuan].every(finite);
check(resFieldsOk, "存档体检:四资源均为有限数", "gold=" + data.base.gold + " diamond=" + data.base.diamond + " tuiyan=" + data.base.tuiyan + " shenyuan=" + data.base.shenyuan);
const ancAfter = getRole1(data, anc.roleId);
check(!!ancAfter && finite(ancAfter.tianz) && finite(ancAfter.exp), "存档体检:老祖天资/修为有限", ancAfter ? "tianz=" + ancAfter.tianz + " exp=" + ancAfter.exp + " jinjie=" + ancAfter.jinjie + " age=" + ancAfter.age : "missing");
check(["lz_open", "lz_guard", "lz_estate_unlock", "lz_training", "lz_bath", "lz_promote", "lz_eat", "lz_dameng", "lz_infer", "lz_prezzie", "lz_sayings", "lz_gather_num", "lz_dongtian_num", "lz_frist", "lz_generation", "lz_relation", "lz_po_relation", "lz_bao", "lz_alchemist", "lz_talisman", "lz_refiner", "lz_enmity_clan"].every((t) => defaultGameConfig.tableNames().includes(t)), "configRuntime:22 张新表已登记", "registered=" + defaultGameConfig.tableNames().length);
const estates = listEstates(data, deps);
notes.push("INFO 产业行: " + estates.map((e) => e.id + "x" + e.count).join(","));
notes.push("INFO 驻颜队列 zyArr: " + JSON.stringify(data.infoOt.zyArr ?? []) + "（年龄满30入队后由主界面打开询问；长跑内老祖自 19-25 岁起，未必满 30，属覆盖边界）");

const report = {
  generatedAt: new Date().toISOString(),
  seed: 20261212,
  problems,
  notes,
  readings: {
    date: session.getDate(),
    members: Object.keys(data.roleInfo1.objs).length,
    ancestor: ancAfter ? { id: ancAfter.id, name: ancAfter.xing + ancAfter.ming, age: ancAfter.age, tianz: ancAfter.tianz, exp: ancAfter.exp, jinjie: ancAfter.jinjie, peak: ancAfter.peak, stamp: ancAfter.stamp } : null,
    resources: { gold: data.base.gold, diamond: data.base.diamond, tuiyan: data.base.tuiyan, shenyuan: data.base.shenyuan, dazhenNum: data.dazhenInfo.num },
    events: { packets: packets.length, types: [...new Set(packets.map((p) => p.type))], choiceSettled: choiceEvents.map((c) => ({ type: c.packet.type, picked: c.picked, ok: c.ok, text: c.text })) },
    save: { totalBytes, keys: SAVE_KEYS.length, storageEntries: Object.keys(dump).length, topKeys },
    title: (currentTitleRow(data, deps) as { name?: unknown } | undefined)?.name ?? null,
    totem: { id: data.jzttInfo.id, lv: data.jzttInfo.lv, exp: data.jzttInfo.exp, qwTime: data.jzttInfo.qwTime },
    estateAssigned: Object.values(data.chanyInfo.objs).map((r) => ({ id: r.id, lock: r.lock, count: r.count })),
    configTables: defaultGameConfig.tableNames().length,
  },
};
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT_DIR + "longrun-report.json", JSON.stringify(report, null, 2), "utf8");
console.log(JSON.stringify({ problems, readings: report.readings }, null, 2));
console.log("NOTES:\n" + notes.join("\n"));
if (problems.length > 0) process.exit(1);
