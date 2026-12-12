/**
 * P2-A 取证用确定性存档（窗口页与事件页共用，避免两份漂移）。
 * 只调用产品既有核心函数播种，不写任何「测试专用后门」。
 */
import { createDefaultSave, defaultGameConfig, createSeededRandom, applyRolePage, changeRoleExpGet } from "../../../src/core/index.js";
import { rollAncestor, createAncestor, commitGeneration, completeOpening, rollGeneration, createRole, totemChoices } from "../../../src/core/roster.js";
import { addConst } from "../../../src/core/settlement.js";
import { addProp } from "../../../src/core/propStore.js";
import { addBaowu } from "../../../src/core/marriage.js";
import type { SaveData } from "../../../src/core/types.js";

export const CASE_SEED = 20261213;

export function seedSave(): SaveData {
  const data = createDefaultSave(1730000000000);
  const deps = { config: defaultGameConfig, rng: createSeededRandom(CASE_SEED) };
  const preview = rollAncestor(defaultGameConfig, createSeededRandom(CASE_SEED));
  const anc = createAncestor(data, deps, { ...preview, xing: "王", ming: "玄德" });
  commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(778)));
  const totemId = Number(((totemChoices(defaultGameConfig)[0] as { id?: unknown })?.id) ?? 201);
  completeOpening(data, deps, totemId);

  // 时间与门槛：总月数拉到 2388（≥ 大阵 1800），并预登记全部 lz_open，避免解锁弹窗盖住被测窗口。
  data.base.year = 200;
  data.base.month = 1;
  data.base.day = 1;
  data.base.stopGame = true;
  data.config.guideId = 1000;
  // 离线弹窗按 config.outTime 与 Date.now() 之差触发（>60s 且 guideId>=1000、year>=2）：
  // 取证页要同源读数、不被遮挡，故把上次登录时间设为取证当下。
  data.config.outTime = Date.now();
  data.infoOt.zyArr = [];
  for (const row of defaultGameConfig.rows("lz_open")) {
    const id = Number((row as { id: number }).id);
    if (!data.base.openIcon.includes(id)) data.base.openIcon.push(id);
  }

  data.jzttInfo.lv = 40;
  addConst(data, [1, 9000000]);
  addConst(data, [2, 90000]);
  addConst(data, [3, 9000]);
  addConst(data, [4, 9000]);
  data.dazhenInfo.num = 500;
  addProp(data, 4101, 10);

  const ancRow = data.roleInfo1.objs[String(anc.roleId)];
  const spouseId = createRole(data, deps, 1, {
    xing: "李", ming: "氏", sex: 2, age: 22, tianz: 300, jinjie: 12, peiou: anc.roleId, hou: 3,
  }).id;
  ancRow.peiou = spouseId;
  data.femaleRole.objs[String(spouseId)] = {} as never;
  const kids: number[] = [];
  for (let i = 0; i < 3; i++) {
    const c = createRole(data, deps, 2, {
      xing: "王", ming: ["启明", "启正", "启元"][i] as string, sex: i === 0 ? 1 : 2, age: 19 + i,
      tianz: 130 + i * 20, jinjie: 30 + i * 10, stamp: 1, parent1: anc.roleId, parent2: spouseId, hou: 3,
    });
    ancRow.child.push(c.id);
    kids.push(c.id);
    if (i >= 1) data.femaleRole.objs[String(c.id)] = {} as never;
  }

  for (const m of Object.values(data.roleInfo1.objs)) {
    applyRolePage(data, { att: 1000, hp: 1000, def: 1000, speed: 1000 }, m.id);
    changeRoleExpGet(data, deps, m.id);
  }

  for (const baoId of [210101, 210102, 220101, 230101, 240101]) addBaowu(data, baoId, 3);

  // 三职业：每类至少 2 名（25/26 需要 ≥2 人才命中），并各留 1 名未入门者给 14/17/31
  data.roleInfo1.objs[String(kids[0])].liandan = 3;
  data.roleInfo1.objs[String(kids[1])].lianqi = 3;
  data.roleInfo1.objs[String(kids[2])].zhifu = 3;
  data.roleInfo1.objs[String(spouseId)].liandan = 2;
  data.roleInfo1.objs[String(anc.roleId)].zhifu = 2;

  data.liandan.danNum = 3;
  data.liandan.danli = 60;
  data.liandan.pos = [1, 2];
  data.zhifu.fuNum = 3;
  data.zhifu.fuli = 60;
  data.zhifu.pos = [1, 2];

  data.diMaiInfo.id = 3;
  data.diMaiInfo.lwid = 10;
  data.dazhenInfo.lvArr = [2, 1, 0, 0];
  data.dazhenInfo.addArr = [4, 2, 0, 0];

  const jd = defaultGameConfig.rows("lz_jiedan") as Array<{ id: number; type: number; grade: number }>;
  const pick = (t: number, maxGrade: number) => jd.find((r) => r.type === t && r.grade <= maxGrade)?.id ?? 0;
  const r3 = data.roleInfo3.objs[String(kids[0])];
  (r3 as unknown as Record<string, number>).danX = pick(1, 3);
  (r3 as unknown as Record<string, number>).danW = pick(2, 3);
  (r3 as unknown as Record<string, number>).danG = pick(3, 3);
  data.roleInfo1.objs[String(kids[0])].jinjie = 50;
  // 子线取证成员须有印记：refreshRoleXlian 口径（XXSJUnclelFun.refreshRoleXlian）只重算 stamp>0 者，
  // 升阶后的月修重算才对他在册生效（createRole 已带 stamp=1，此处显式兜底避免播种漂移）。
  data.roleInfo1.objs[String(kids[0])].stamp = 1;
  changeRoleExpGet(data, deps, kids[0]);

  data.shijiaInfo.jzId = anc.roleId;
  (data as unknown as Record<string, unknown>).__p2aKids = kids;
  (data as unknown as Record<string, unknown>).__p2aAnc = anc.roleId;
  return data;
}
