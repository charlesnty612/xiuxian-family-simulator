/**
 * P1 第二批实测：真实游戏壳的「自然触发」取证前置（只用于取证，不进产品包）。
 *
 * 本页不做任何事件驱动，只做一件事：用产品自己的存档格式（43 分键 = SAVE_GAME_KEY + 分键名，
 * 值为该分键 JSON.stringify，见 src/core/saveKeys.ts / saveStore.ts）把一份「差一天就命中」的存档
 * 写进 localStorage，然后 location.replace("/index.html") 进入真实主界面。
 *
 * 之后的触发全部由真实游戏壳完成：App 建 GameSession → rAF 时间循环推进 1 天 →
 * GameSession.onDay 里 runDailyEventChain 判定 → emitEvent → App 打开 events.popup。
 * 本页不碰处理器、不碰结算器、不伪造事件包。
 *
 * 用法：
 *   ?case=stampwake   日期 16/6/5，族中只剩 1 名未觉醒幼年成员 ⇒ 次日 6/6 由定时型发 type 7
 *   ?case=birth       日期 16/3/5，胚胎 day=1 ⇒ 次日出世，bornIds 非空 ⇒ 由生育线发 type 3 出生公告
 *   ?case=birth-on-0606  日期 16/6/5，胚胎 day=1 + 1 名未觉醒成员 ⇒ 次日 6/6 同时出「出生公告」与
 *                        「印记觉醒」两个包（验证出生公告不吞当日定时事件）
 */
import { createDefaultSave } from "../../../src/core/defaultSave.js";
import { defaultGameConfig } from "../../../src/core/configRuntime.js";
import { createSeededRandom } from "../../../src/core/random.js";
import { SAVE_KEYS, saveStorageKey } from "../../../src/core/saveKeys.js";
import {
  commitGeneration, completeOpening, createAncestor, createRole, indexBloodFamily, indexDaiBelong,
  indexFemaleRole, rollAncestor, rollGeneration, totemChoices,
} from "../../../src/core/roster.js";
import { addConst, getRole1 } from "../../../src/core/settlement.js";
import type { SaveData } from "../../../src/core/types.js";

const params = new URLSearchParams(location.search);
const CASE = params.get("case") ?? "stampwake";

/** 开局建族（与产品开局链同一套函数；不手搓假档）。 */
function buildOpening(): { data: SaveData; ancId: number } {
  const data = createDefaultSave(1730000000000);
  const deps = { config: defaultGameConfig, rng: createSeededRandom(20261212) };
  const preview = rollAncestor(defaultGameConfig, createSeededRandom(20261212));
  const anc = createAncestor(data, deps, { ...preview, xing: "王", ming: "玄德" });
  commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(777)));
  const totemId = Number((totemChoices(defaultGameConfig)[0] as { id?: unknown }).id ?? 201);
  completeOpening(data, deps, totemId);
  data.jzttInfo.lv = 40;
  data.shijiaInfo.titId = 8;
  addConst(data, [1, 5000000]);
  addConst(data, [2, 20000]);
  addConst(data, [3, 5000]);
  addConst(data, [4, 2000]);
  // 老祖配一名配偶并进女方索引（后续 days 里 yearRefresh 需要活人，家谱地图也要有人）
  const ancRow = getRole1(data, anc.roleId)!;
  const wife = createRole(data, deps, 1, {
    xing: "李", ming: "婉", sex: 2, age: 21, tianz: 320, jinjie: 6, body: 3, stamp: 2, hou: 5, peiou: ancRow.id,
  });
  ancRow.peiou = wife.id;
  indexBloodFamily(data, wife.id);
  indexDaiBelong(data, 1, wife.id);
  indexFemaleRole(data, wife.id);
  return { data, ancId: ancRow.id };
}

/** 壳层首屏守卫：不留任何会先抢到窗口队列的入口（向导/驻颜/新功能弹窗）。 */
function silenceShellChrome(data: SaveData): void {
  data.config.guideId = 1000;          // >=1000 不弹开局向导（completeOpening 已置，这里再写明一次）
  data.infoOt.zyArr = [];              // 不弹驻颜
  data.config.outTime = 0;             // 不触发离线结算窗
  data.base.stopGame = false;          // 载入后自动 resume（时间循环才会推进）
  // 功能解锁弹窗：把 lz_open 全量登记进 openIcon，detectUnlocks 便无「新解锁」可弹。
  const rows = defaultGameConfig.rows("lz_open") as unknown as Array<Record<string, unknown>>;
  data.base.openIcon = rows.map((r) => Number(r.id)).filter((n) => Number.isFinite(n));
}

function stampwake(): SaveData {
  const { data, ancId } = buildOpening();
  silenceShellChrome(data);
  // 除这名幼年成员外，全员已有印记 ⇒ 候选池只剩他一人，6/6 的定时型事件一定指向他。
  for (const row of Object.values(data.roleInfo1.objs)) row.stamp = 1;
  const deps = { config: defaultGameConfig, rng: createSeededRandom(3) };
  const kid = createRole(data, deps, 2, {
    xing: "王", ming: "承觉", sex: 1, age: 4, tianz: 120, jinjie: 1, body: 3, stamp: 0, hou: 0,
  });
  const kidRow = getRole1(data, kid.id)!;
  kidRow.parent1 = ancId;
  kidRow.parent2 = Number(getRole1(data, ancId)!.peiou);
  indexBloodFamily(data, kid.id);
  indexDaiBelong(data, 2, kid.id);
  data.base.year = 16; data.base.month = 6; data.base.day = 5;
  return data;
}

function birth(): SaveData {
  const { data, ancId } = buildOpening();
  silenceShellChrome(data);
  const motherId = Number(getRole1(data, ancId)!.peiou);
  const deps = { config: defaultGameConfig, rng: createSeededRandom(11) };
  const baby = createRole(data, deps, 2, {
    xing: "王", ming: "承安", sex: 1, age: 1, tianz: 180, jinjie: 0, body: 4, stamp: 0, hou: 0, embryonic: 1,
  });
  const babyRow = getRole1(data, baby.id)!;
  babyRow.parent1 = ancId;
  babyRow.parent2 = motherId;
  indexBloodFamily(data, baby.id);
  indexDaiBelong(data, 2, baby.id);
  // 胚胎 1 天后出世（dayRefresh：day-=1 ⇒ <=0 出世并写入 events.bornIds）
  data.embryonicRole.objs[String(baby.id)] = { ...(data.embryonicRole.obj as Record<string, unknown>), id: baby.id, day: 1 } as never;
  data.base.year = 16; data.base.month = 3; data.base.day = 5;
  return data;
}

/** 出生日撞上 6/6：胚胎次日出世 + 族中留一名未觉醒者，两个包应当都发。 */
function birthOn0606(): SaveData {
  const { data, ancId } = buildOpening();
  silenceShellChrome(data);
  for (const row of Object.values(data.roleInfo1.objs)) row.stamp = 1;
  const motherId = Number(getRole1(data, ancId)!.peiou);
  const deps = { config: defaultGameConfig, rng: createSeededRandom(11) };
  const baby = createRole(data, deps, 2, {
    xing: "王", ming: "承安", sex: 1, age: 1, tianz: 180, jinjie: 0, body: 4, stamp: 0, hou: 0, embryonic: 1,
  });
  const babyRow = getRole1(data, baby.id)!;
  babyRow.parent1 = ancId;
  babyRow.parent2 = motherId;
  indexBloodFamily(data, baby.id);
  indexDaiBelong(data, 2, baby.id);
  data.embryonicRole.objs[String(baby.id)] = { ...(data.embryonicRole.obj as Record<string, unknown>), id: baby.id, day: 1 } as never;
  // 未觉醒幼年成员（type 7 的候选）
  const kid = createRole(data, deps, 2, {
    xing: "王", ming: "承觉", sex: 1, age: 4, tianz: 120, jinjie: 1, body: 3, stamp: 0, hou: 0,
  });
  const kidRow = getRole1(data, kid.id)!;
  kidRow.parent1 = ancId;
  kidRow.parent2 = motherId;
  indexBloodFamily(data, kid.id);
  indexDaiBelong(data, 2, kid.id);
  data.base.year = 16; data.base.month = 6; data.base.day = 5;
  return data;
}

const data = CASE === "birth" ? birth() : CASE === "birth-on-0606" ? birthOn0606() : stampwake();
for (const key of SAVE_KEYS) {
  localStorage.setItem(saveStorageKey(key), JSON.stringify(data[key]));
}

const note = document.getElementById("note");
const nums = document.getElementById("nums");
if (note) {
  note.textContent =
    "已写入存档（case=" + CASE + "，日期 " + data.base.year + "年" + data.base.month + "月" + data.base.day +
    "日，guideId " + data.config.guideId + "，openIcon " + data.base.openIcon.length + " 条，胚胎 " +
    Object.keys(data.embryonicRole.objs).length + " 例）——正在进入真实主界面…";
}
if (nums) {
  nums.textContent =
    "成员 " + Object.keys(data.roleInfo1.objs).length + " · 功法池 " + Object.keys(data.gfInfo.objs).length +
    " 行 · 灵石 " + data.base.gold + " · 仙晶 " + data.base.diamond + " · 神源 " + data.base.shenyuan +
    " · 未觉醒印记者 " + Object.values(data.roleInfo1.objs).filter((r) => !r.death && !r.embryonic && r.age >= 2 && !r.stamp).length + " 人";
}
location.replace("/index.html");
