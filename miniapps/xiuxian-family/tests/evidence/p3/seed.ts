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

  // P3 取证分支：guide=开局引导第1步(guideId=1)；jiasu=qTime 进行中(剩余 25 分钟)。
  // 其余场景把六组引导全部置完成，避免缘分/宝物等触发条件在被测窗口上方弹气泡遮挡（取证卫生）。
  const cn: string = caseName;
  const REAL_GUIDE_CASES = ["guide2-real", "guide3-real", "guide4-real", "guide5-real", "guide6-real"];
  if (cn === "guide") data.config.guideId = 1;
  else if (REAL_GUIDE_CASES.includes(cn)) {
    // 返工①②③：真实入口场景——六组进度保持 0，由「打开真实窗口」触发激活与第 1 步（不预置 yindao）。
    data.config.guideId = 1000;
    data.yindao.yindao2 = 0; data.yindao.yindao3 = 0;
    data.yindao.yindao4 = 0; data.yindao.yindao5 = 0; data.yindao.yindao6 = 0;
  } else if (cn !== "guide" && cn !== "chain") {
    data.config.guideId = 1000;
    data.yindao.yindao2 = 99; data.yindao.yindao3 = 99;
    data.yindao.yindao4 = 99; data.yindao.yindao5 = 99; data.yindao.yindao6 = 99;
  }
  // 组3 真实触发前提：宝物库有库存且未分配（addBaowu 口径），id 取真表 lz_bao 首行。
  // guide2-real 也播一份：组2 收口（yindao2=99）后要拍「关窗→进入下一组（组3）」的交接帧，
  // 而组3 的触发表就是 hasUnownedBaowu（没有未分配宝物时组3 永不触发，交接帧拍不出来）。
  if (caseName === "guide3-real" || caseName === "guide2-real") {
    const bao = (defaultGameConfig.rows("lz_bao") as Array<{ id: number }>)[0];
    const baoId = Number(bao?.id ?? 0);
    if (baoId > 0) data.baowuInfo.objs[String(baoId)] = { id: baoId, num: 2, roleid: [] } as never;
  }
  // 组4 真实触发前提：一对可孕育夫妇（女方在 femaleRole、双方存活、child 空、hou>0、age 和<=300）。
  // guide3-real 也播一对：组3 收口后要拍「关窗→进入组4」的交接帧，组4 的触发表是 hasFertilityCouple，
  // 且只能在孕育事件窗（events.popup + type=3）打开时激活（见 guide/index guideWindowReady）。
  if (caseName === "guide4-real" || caseName === "guide3-real") {
    const female = extras[1] !== undefined ? data.roleInfo1.objs[String(extras[1])] : undefined;
    const male = extras[0] !== undefined ? data.roleInfo1.objs[String(extras[0])] : undefined;
    if (female && male) {
      female.sex = 2; male.sex = 1;
      female.peiou = male.id; male.peiou = female.id;
      female.child = []; female.hou = 3; male.hou = 3;
      female.age = 26; male.age = 30;
      if (!data.femaleRole.objs[String(female.id)]) data.femaleRole.objs[String(female.id)] = {} as never;
    }
  }
  // 引导期免单的「零余额也放行」实证：把对应资源清零，检验原作用 useConst([n,0]) 的口径
  // （真实入口场景默认余额充足，只能证明「不扣」，证明不了「零余额可用」）。
  if (caseName === "guide2-free-zero") {
    data.config.guideId = 1000;
    data.yindao.yindao2 = 0; data.yindao.yindao3 = 0;
    data.yindao.yindao4 = 0; data.yindao.yindao5 = 0; data.yindao.yindao6 = 0;
    data.base.gold = 0;
    data.base.diamond = 0;
  }
  if (caseName === "guide4-free-zero") {
    data.config.guideId = 1000;
    data.yindao.yindao2 = 0; data.yindao.yindao3 = 0;
    data.yindao.yindao4 = 0; data.yindao.yindao5 = 0; data.yindao.yindao6 = 0;
    data.base.shenyuan = 0;
    const f0 = extras[1] !== undefined ? data.roleInfo1.objs[String(extras[1])] : undefined;
    const m0 = extras[0] !== undefined ? data.roleInfo1.objs[String(extras[0])] : undefined;
    if (f0 && m0) {
      f0.sex = 2; m0.sex = 1;
      f0.peiou = m0.id; m0.peiou = f0.id;
      f0.child = []; f0.hou = 3; m0.hou = 3;
      f0.age = 26; m0.age = 30;
      if (!data.femaleRole.objs[String(f0.id)]) data.femaleRole.objs[String(f0.id)] = {} as never;
    }
  }
  // 手机家谱触控取证：只留开局 5 人 + 2 名旁支，家谱上有成片空白，
  // 双指捏合的两个触点才能落在背景上（密集 39 人家谱会被节点按钮拦掉）。
  if (caseName === "mobile-family") {
    for (const id of extras.slice(2)) {
      delete data.roleInfo1.objs[String(id)];
      delete data.femaleRole.objs[String(id)];
    }
  }
  // 组6 真实触发前提：声势已达下一阶门槛（lz_clan_title 第 2 阶门槛 50）。
  // guide5-real 也抬到同一门槛：组5 收口（yindao5=99）后要拍「关窗→进入组6」的交接帧，
  // 组6 的触发表是 canRaisePrestige（声势不达标时组6 永不触发）。
  if (caseName === "guide6-real" || caseName === "guide5-real") {
    data.shijiaInfo.titId = 1;
    data.shijiaInfo.impetus = 60;
  }
  if (caseName === "jiasu") data.infoOt.qTime = 25 * 60 * 1000;
  if (caseName === "jiasu-buy") { data.infoOt.qTime = 0; data.base.diamond = 90000; }
  // 加速到期（返工③）：进入页面时只剩 2.5 秒，恢复时间后自然到期，拍第三帧“到期恢复”。
  if (caseName === "jiasu-expire") { data.infoOt.qTime = 2500; data.base.diamond = 90000; }
  // 离线取证：outTime 播到过去（checkOffline 在挂载时用内存 config.outTime 判定，改 localStorage 不生效）。
  // 两档时长刻意取不同值：40（130 分钟 → 神源 32／仙晶 65）与 41（65 分钟 → 神源 16／仙晶 32），
  // 否则 40/41/41b 三张图连读数都一样，分不出是「两段不同的离线」还是「同一帧拍了三次」。
  if (caseName === "offline") data.config.outTime = Date.now() - 130 * 60 * 1000;
  if (caseName === "offline-idem2") data.config.outTime = Date.now() - 65 * 60 * 1000;

  data.shijiaInfo.jzId = anc.roleId;
  (data as unknown as Record<string, unknown>).__p2cKids = kids;
  (data as unknown as Record<string, unknown>).__p2cExtras = extras;
  (data as unknown as Record<string, unknown>).__p2cStrong = strong;
  (data as unknown as Record<string, unknown>).__p2cAnc = anc.roleId;
  return data;
}
