/**
 * E2E 存档生成器（取证辅助）：用真实核心函数 seedSave() 造两份分键存档，
 * 一份立族第 100 年末（传承结局）、一份全员故去（灭族结局），写进 out/v5-verify 供 CDP 实测注入。
 */
import { writeFileSync } from "node:fs";
import { SAVE_KEYS } from "../../src/core/saveKeys.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { ensureQiandao } from "../../src/core/qiandao.js";
import { createSeededRandom } from "../../src/core/random.js";
import { computeBadges } from "../../src/ui/shell/badges.js";
import { seedSave } from "./p2-b/seed.js";

const OUT = "D:/VibeCoding/MiniApp/修仙家族模拟器/out/v5-verify";
function pack(data: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of SAVE_KEYS) out["xxsj_" + k] = JSON.stringify(data[k] ?? {});
  return out;
}

const base = seedSave() as unknown as Record<string, any>;
const legacy = JSON.parse(JSON.stringify(base));
legacy.base.year = 100; legacy.base.month = 12; legacy.base.day = 30; legacy.base.stopGame = false;
legacy.config.guideId = 1000;
writeFileSync(OUT + "/save-legacy.json", JSON.stringify(pack(legacy)));

const extinct = JSON.parse(JSON.stringify(base));
extinct.base.year = 12; extinct.base.month = 12; extinct.base.day = 30; extinct.base.stopGame = false;
extinct.config.guideId = 1000;
for (const r of Object.values(extinct.roleInfo1.objs) as Array<Record<string, unknown>>) r.death = 1;
extinct.embryonicRole.objs = {};
writeFileSync(OUT + "/save-extinct.json", JSON.stringify(pack(extinct)));

// 待办汇总 E2E 档：签到第 1 天可领 + 一条成就待领 + 一封带附件未读邮件
const todo = JSON.parse(JSON.stringify(base));
todo.base.stopGame = true;
todo.config.guideId = 1000;
ensureQiandao(todo as never);
todo.qiandaoInfo.dayy = 1;
todo.qiandaoInfo.award = Array(8).fill(0);
todo.qiandaoInfo.award2 = Array(8).fill(0);
const marvel = defaultGameConfig.group<{ id: number; name?: string }>("lz_marvel", 2, "type");
const cjId = Number(marvel[0]?.id ?? 0);
todo.cjInfo = { lockCj: { "2": [cjId] }, stateCj: [], zhibo: [cjId], timeCj: {} };
todo.youjian.arr1.push({
  id: 9001, title: "开山贺礼", content: "贺家族新立。", create_time: 0, state: 1, enclosure: "1,100,2,5",
});
writeFileSync(OUT + "/save-todo.json", JSON.stringify(pack(todo)));

// 零待办档（验证「收菜浮标常驻：无待办时叫目标」）：签到领满、成就清空、邮件清空、设施满阶、宝物/功法/产业清空
const zero = JSON.parse(JSON.stringify(todo));
zero.qiandaoInfo.dayy = 7;
zero.qiandaoInfo.award = Array(8).fill(1);
zero.qiandaoInfo.award2 = Array(8).fill(1);
zero.cjInfo = { lockCj: {}, timeCj: {}, stateCj: [], zhibo: [] };
zero.youjian = { arr1: [], arr2: [] };
zero.lilianInfo.objs = {};
zero.chanyInfo.objs = {};
zero.baowuInfo.objs = {};
zero.gfInfo.objs = {};
zero.zudiInfo = { state: 1, arr: [] };
const maxId = (table: string) => Math.max(0, ...defaultGameConfig.rows(table).map((r) => Number((r as { id?: unknown }).id) || 0));
const maxLv = (type: number) => Math.max(0, ...defaultGameConfig.rows("lz_dz")
  .filter((r) => Number((r as { type?: unknown }).type) === type)
  .map((r) => Number((r as { lv?: unknown }).lv) || 0));
zero.diMaiInfo = { id: maxId("lz_vein"), lwid: maxId("lz_lingwen") };
zero.dazhenInfo = { lvArr: [maxLv(1), maxLv(2), maxLv(3), maxLv(4)], addArr: [0, 0, 0, 0], num: 0 };
writeFileSync(OUT + "/save-zero-todo.json", JSON.stringify(pack(zero)));
const badges = computeBadges(zero as never, { config: defaultGameConfig, rng: createSeededRandom(1) });
console.log("written", SAVE_KEYS.length, "keys; legacy", legacy.base.year, "extinct", extinct.base.year, "todo cj", cjId, "zeroTodoTotal", badges.total, JSON.stringify({ qiandao: badges.qiandao, chengjiu: badges.chengjiu, mail: badges.mail, estateFree: badges.estateFree, lilian: badges.lilianBack, baowu: badges.baowuSpare, promote: badges.danUp + badges.qiUp + badges.fuUp, facility: badges.dimaiUp + badges.lingwenUp + badges.dazhenUp, gongfa: badges.gongfaUp }));
