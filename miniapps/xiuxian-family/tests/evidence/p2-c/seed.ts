/**
 * P2-C 取证用确定性存档（窗口页与事件页共用，避免两份漂移）。
 * 只调用产品既有核心函数播种，不写任何「测试专用后门」。
 *
 * 人口口径按本批五个系统的门槛反推：
 * - 祖地 findSuitArr 需要 jinjie>=34 的合格者（默认 36 人，>30 走随机 30 档；?case=zudi-few 时 20 人）；
 * - 对手家族收服/剿灭是 6 人战，取 jinjie 最高的 6 人；
 * - 武比配对需要 stamp>0 的在世族人至少 2 人；
 * - 历练 24 个历练地的境界门槛最高到 lz_lilian.realm_id（真表），需要有跨境界的族人可选。
 */
import { createDefaultSave, defaultGameConfig, createSeededRandom, applyRolePage, changeRoleExpGet } from "../../../src/core/index.js";
import {
  rollAncestor, createAncestor, commitGeneration, completeOpening, rollGeneration, createRole, totemChoices,
  indexBloodFamily, indexDaiBelong, indexFemaleRole,
} from "../../../src/core/roster.js";
import { addConst } from "../../../src/core/settlement.js";
import { aliveMembersOf, checkChengjiu, ensureChengjiu, gameDaysOf } from "../../../src/core/chengjiu.js";
import { ensureYoujian, pushSystemMail, seedSystemMails } from "../../../src/core/youjian.js";
import type { SaveData } from "../../../src/core/types.js";

export const CASE_SEED = 20261213;

export function seedSave(caseName = ""): SaveData {
  const data = createDefaultSave(1730000000000);
  const deps = { config: defaultGameConfig, rng: createSeededRandom(CASE_SEED) };
  const preview = rollAncestor(defaultGameConfig, createSeededRandom(CASE_SEED));
  const anc = createAncestor(data, deps, { ...preview, xing: "王", ming: "玄德" });
  commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(778)));
  const totemId = Number(((totemChoices(defaultGameConfig)[0] as { id?: unknown })?.id) ?? 201);
  completeOpening(data, deps, totemId);

  // 时间与门槛：总月数 2388（≥ 祖地 1801、武比 186、历练 900、对手 120），并预登记全部 lz_open，
  // 避免「新功能解锁」弹窗盖住被测窗口（配方同 P2-A 取证页）。
  data.base.year = 200;
  data.base.month = 1;
  data.base.day = 1;
  data.base.stopGame = true;
  data.base.duisNum = 0;
  data.config.guideId = 1000;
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
  // 黑曜宝玉：默认 0（验证「祖地探索是唯一产出途径」时大阵升级不够），?case=zudi-rich 时给 500。
  data.dazhenInfo.num = caseName === "zudi-rich" ? 500 : 0;

  const ancRow = data.roleInfo1.objs[String(anc.roleId)];
  const spouseId = createRole(data, deps, 1, {
    xing: "李", ming: "氏", sex: 2, age: 22, tianz: 300, jinjie: 12, peiou: anc.roleId, hou: 3, zhuyan: 1,
  }).id;
  ancRow.peiou = spouseId;
  indexFemaleRole(data, spouseId);

  const kids: number[] = [];
  const kidNames = ["启明", "启正", "启元"];
  const kidJinjie = [40, 46, 52];
  for (let i = 0; i < 3; i++) {
    const c = createRole(data, deps, 2, {
      xing: "王", ming: kidNames[i] as string, sex: i === 0 ? 1 : 2, age: 30 + i,
      tianz: 200 + i * 30, jinjie: kidJinjie[i] as number, stamp: 1,
      parent1: anc.roleId, parent2: spouseId, hou: 3, zhuyan: 1,
    });
    ancRow.child.push(c.id);
    kids.push(c.id);
    indexBloodFamily(data, c.id);
    indexDaiBelong(data, 2, c.id);
    if (i >= 1) indexFemaleRole(data, c.id);
  }

  // 第三代：34 名成年族人（jinjie 34..45）。合格者合计 36 人（>30），祖地走「随机抽 30」档；
  // ?case=zudi-few 时只保留 20 名合格者（走「全收」档且门槛仍成立）。
  const extraCount = caseName === "zudi-few" ? 18 : 34;
  const extras: number[] = [];
  for (let i = 0; i < extraCount; i++) {
    const r = createRole(data, deps, 3, {
      xing: "王", ming: "族" + (i + 1), sex: i % 2 === 0 ? 1 : 2,
      age: 24 + (i % 26), tianz: 120 + (i % 9) * 15, jinjie: 34 + (i % 12),
      stamp: 1, zhuyan: 1,
    });
    extras.push(r.id);
    indexBloodFamily(data, r.id);
    indexDaiBelong(data, 3, r.id);
    if (i % 2 === 1) indexFemaleRole(data, r.id);
  }

  for (const m of Object.values(data.roleInfo1.objs)) {
    applyRolePage(data, { att: 1000, hp: 1000, def: 1000, speed: 1000 }, m.id);
    changeRoleExpGet(data, deps, m.id);
  }

  // 历练可派：境界最高的 6 人（与对手收服用同一批，便于对照战绩与掉落）
  const strong = [...Object.values(data.roleInfo1.objs)]
    .sort((a, b) => b.jinjie - a.jinjie || a.id - b.id)
    .slice(0, 6)
    .map((r) => r.id);

  // ---------- P2-C 取证播种（六系统 + 收口项） ----------
  // 库房：放几件真表中的奇物（type=1），让「出售 1 件 / 出售全部」与图腾「供奉」都有货可点。
  const qiwuRows = (defaultGameConfig.rows("lz_prop") as Array<{ id: number; type?: number; grade?: number }>)
    .filter((r) => Number(r.type) === 1)
    .slice(0, 3);
  for (const row of qiwuRows) {
    data.kfInfo.objs[String(row.id)] = { id: Number(row.id), num: 4 };
  }
  // 驻颜：把两名年满 30 的族人排进询问队列（壳层检测到 zyArr 非空会自动打开 roster.zhuyan）。
  if (caseName === "zhuyan") {
    const targets = Object.values(data.roleInfo1.objs)
      .filter((r) => !r.death && !r.embryonic && Number(r.age) >= 30)
      .slice(0, 2)
      .map((r) => Number(r.id));
    data.infoOt.zyArr = targets;
  }
  // 邮件：按 lz_gonggao 的真表时间窗播种公告（arr2），再投两封本地系统邮件（arr1，一封带附件）。
  ensureYoujian(data);
  seedSystemMails(data, deps, Date.now());
  pushSystemMail(data, deps, {
    title: "族中嘉奖", content: "族长念你打理产业有功，特赐灵石与仙晶若干，望再接再厉。",
    enclosure: "1,5000,2,80", createTime: Date.now() - 3600_000,
  });
  pushSystemMail(data, deps, {
    title: "岁首问安", content: "岁首已至，族中长老向全体族人问安。此信无附件，阅后即焚。",
    createTime: Date.now() - 1800_000,
  });
  // 成就：用真实 checkChengjiu 按当前存档派生值播一批已达标项（?case=chengjiu 才播，
  // 其余场景留空以便观察「未达标不显示」的空态）。
  if (caseName === "chengjiu") {
    ensureChengjiu(data);
    checkChengjiu(data, deps, {
      day: gameDaysOf(data), members: aliveMembersOf(data), years: data.base.year,
      welfare: 6, now: Date.now(),
    });
  }

  data.shijiaInfo.jzId = anc.roleId;
  (data as unknown as Record<string, unknown>).__p2cKids = kids;
  (data as unknown as Record<string, unknown>).__p2cExtras = extras;
  (data as unknown as Record<string, unknown>).__p2cStrong = strong;
  (data as unknown as Record<string, unknown>).__p2cAnc = anc.roleId;
  return data;
}
