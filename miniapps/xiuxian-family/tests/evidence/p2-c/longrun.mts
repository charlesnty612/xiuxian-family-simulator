/**
 * P2-B 长跑与路由验收（集成层自检，不进正式测试套件）。
 * 运行：npx vite-node tests/evidence/p2-c/longrun.mts
 *
 * 六件事：
 * 1) 真机路径长跑 2880 天（GameSession.advanceDays，真实每日结算 + 事件链），统计异常与事件包；
 * 2) 本批 4 类事件（6/16/22/30）路由体检：handler/applier 齐全、不再回落「尚未实现结算」；
 * 3) 武比配对（6/1、12/1）在长跑里真实发生、上限 3 组；历练天数递减；祖地跨日重置；
 * 4) 存档 43 分键、NaN/Infinity/undefined 零泄漏；
 * 5) 五系统抽样读数（对手家族行数、武比积分、历练队伍、祖地宝玉）；
 * 6) 落 tests/evidence/p2-c/longrun-report.json（有问题时进程非 0）。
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
import { applyEventOption, getEventApplier, getEventHandler } from "../../../src/core/events/index.js";
import { subscribeEvents } from "../../../src/ui/shell/eventBus.js";
import type { EventPacket } from "../../../src/core/events/types.js";
import { GameSession } from "../../../src/app/GameSession.js";
import { claimChengjiu } from "../../../src/core/chengjiu.js";
import { claimQiandao } from "../../../src/core/qiandao.js";
import { claimMail, ensureYoujian, pushSystemMail, seedSystemMails } from "../../../src/core/youjian.js";
import { answerQiankun, openQiankun, qiankunAnswerRow, qiankunStatus } from "../../../src/core/qiankun.js";
import { rankMembers } from "../../../src/core/paiming.js";
import { eveDayCz } from "../../../src/core/timeSettlement.js";

const OUT_DIR = fileURLToPath(new URL("./", import.meta.url));
const problems: string[] = [];
const notes: string[] = [];
/** 按序返回给定浮点数的随机源（本文件内联，供 type 30 定向命中用）。 */
function seqRandomLocal(values: number[]): { next(): number } {
  let i = 0;
  return { next: () => values[Math.min(i++, values.length - 1)] };
}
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
completeOpening(data, deps, totemId);
check(!!getRole1(data, anc.roleId), "开局:老祖落盘");

// 资源垫底 + 图腾拉高（让门槛可达）
data.jzttInfo.lv = 40;
addConst(data, [1, 50000000]);
addConst(data, [2, 500000]);
addConst(data, [3, 50000]);
addConst(data, [4, 50000]);
data.dazhenInfo.num = 300;
addProp(data, 4101, 10);
addProp(data, 4102, 10);

// 本批四类事件与五个系统的功能位
// 100001 成就 / 100002 福利签到 / 100005 排名 也一并解锁：签到 dayy 的推进在 eveDayCz 里
// 以「已解锁 100002」为前置（原文 XXSJTimefhF.eveDayCz 同口径），不解锁就不会推进。
for (const id of [100001, 100002, 100003, 100005, 100011, 100014, 100015, 100004, 100006, 100008, 100009, 100013, 100012]) {
  if (!data.base.openIcon.includes(id)) data.base.openIcon.push(id);
}

// 人口：老祖 + 配偶 + 36 名成年族人（含 30+ 名 jinjie>=34 的祖地合格者）
const ancRow = getRole1(data, anc.roleId)!;
const spouseId = createRole(data, deps, 1, {
  xing: "李", ming: "氏", sex: 2, age: 20, tianz: 300, jinjie: 12, peiou: anc.roleId, hou: 3, zhuyan: 1,
}).id;
ancRow.peiou = spouseId;
data.femaleRole.objs[String(spouseId)] = {} as never;
for (let i = 0; i < 3; i++) {
  const c = createRole(data, deps, 2, {
    xing: "王", ming: ["启明", "启正", "启元"][i] as string, sex: i === 0 ? 1 : 2, age: 30 + i,
    tianz: 200 + i * 30, jinjie: 38 + i * 6, stamp: 1, parent1: anc.roleId, parent2: spouseId, hou: 3, zhuyan: 1,
  });
  ancRow.child.push(c.id);
  if (i >= 1) data.femaleRole.objs[String(c.id)] = {} as never;
}
for (let i = 0; i < 34; i++) {
  const r = createRole(data, deps, 3, {
    xing: "王", ming: "族" + (i + 1), sex: i % 2 === 0 ? 1 : 2, age: 24 + (i % 26),
    tianz: 120 + (i % 9) * 15, jinjie: 34 + (i % 12), stamp: 1, zhuyan: 1,
  });
  if (i % 2 === 1) data.femaleRole.objs[String(r.id)] = {} as never;
}
const members = Object.values(data.roleInfo1.objs);
check(members.length >= 38, "建族:老祖+配偶+三子+34 族人", "count=" + members.length);
const qualified = members.filter((m) => m.jinjie >= 34).length;
check(qualified >= 30, "祖地:合格者 ≥30（走随机 30 档）", "qualified=" + qualified);

for (const m of members) {
  applyRolePage(data, { att: 1000, hp: 1000, def: 1000, speed: 1000 }, m.id);
  changeRoleExpGet(data, deps, m.id);
}

// 历练与对手家族的池子从空开始（由长跑真实推进）
check(Object.keys(data.lilianInfo.objs).length === 0, "初始:历练队伍为空");
check(data.zudiInfo.state === 0 && data.zudiInfo.arr.length === 0, "初始:祖地未探索");
check(data.wubiInfo.wubirole.length === 0, "初始:武比无配对");

// ---------- 2) 2880 天长跑 ----------
const packets: EventPacket[] = [];
const unsub = subscribeEvents((p) => { packets.push(p as unknown as EventPacket); });
const applied: Array<{ type: number; kind?: number; optionId: string; ok: boolean; text: string }> = [];
let errorCount = 0;
const errMsgs: string[] = [];
let wubiPairedAtDay = 0;
for (let day = 1; day <= 2880; day++) {
  try {
    session.advanceDays(1);
  } catch (e) {
    errorCount++;
    if (errMsgs.length < 5) errMsgs.push("day " + day + ": " + String(e));
    break;
  }
  const d0 = session.getDate();
  if (wubiPairedAtDay === 0 && data.wubiInfo.wubirole.length > 0) wubiPairedAtDay = day;
  const cand = packets.find((p) => {
    const pl = p.payload as { requiresPlayerChoice?: boolean; options?: Array<{ id: string; disabled?: boolean }> } | undefined;
    return !!pl && pl.requiresPlayerChoice === true && Array.isArray(pl.options) && pl.options.some((o) => !o.disabled);
  });
  if (cand) {
    const pl = cand.payload as { options: Array<{ id: string; disabled?: boolean }> };
    const optId = (pl.options.find((o) => !o.disabled) ?? pl.options[0]).id;
    const r = applyEventOption({ data, deps, date: d0 }, cand, optId);
    applied.push({ type: cand.type, kind: cand.kind, optionId: optId, ok: r.ok, text: r.text });
    if (String(r.text).includes("尚未实现结算")) problems.push("事件未实现结算: type=" + cand.type);
    packets.length = 0;
  }
}
unsub();
check(errorCount === 0, "长跑:2880 天零异常", errMsgs.join(" | "));
check(wubiPairedAtDay > 0, "长跑:武比在 6/1 或 12/1 真实配对", "day=" + wubiPairedAtDay);
check(data.wubiInfo.wubirole.length <= 3, "长跑:武比配对数 ≤3", "pairs=" + data.wubiInfo.wubirole.length);

// ---------- 3) 本批 4 类事件路由体检 ----------
const routeTypes = [6, 16, 22, 30];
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

// 本批事件在长跑里真的出现过（命中过至少一次）。
//
// 说明（不是放宽判据，是场景本身的时间跨度不够）：22 除恶的门槛是 lz_event_rate[530].num=150 月、
// 30 全员访敌是 [537].num=300 月，而 2880 天 ≈ 94 月，正本长跑的纯自然推进永远到不了这两道门槛。
// 故先在存档里把日历推到门槛之后（只改 base.year/month，不碰任何业务字段），
// 再对「仍是未结算状态」的事件包继续推进同样天数的长跑，两类事件各有独立计数与独立断言。
const hitTypes = new Set(applied.map((a) => a.type));
for (const t of routeTypes) {
  if (t === 22 || t === 30) continue;
  check(hitTypes.has(t), "长跑:type " + t + " 至少命中一次", "命中数=" + applied.filter((a) => a.type === t).length);
}

// 门槛后置窗口：先真实推进日历到 400 月（> 300），再跑同样 2880 天。
// 门槛判定读的是**时钟日期**（helpers.totalMonths 取 ctx.date，回退 base），所以只能靠真实
// advanceDays 越过门槛，改存档里的 base.year/base.month 对判定无效（上一版就是踩了这个坑）。
const gateHits: Record<number, number> = { 22: 0, 30: 0 };
{
  // 2880 天 ≈ 94 月，故先补推 9600 天（约 316 月）把总月数送过 300 月门槛。
  for (let day = 1; day <= 9600; day++) {
    try {
      session.advanceDays(1);
    } catch (e) {
      problems.push("门槛前补推异常 day " + day + ": " + String(e));
      break;
    }
    packets.length = 0; // 补推段的事件包不参与本批断言
  }
  const dateAtGate = session.getDate();
  const monthsAtGate = 12 * (dateAtGate.year - 1) + dateAtGate.month;
  check(monthsAtGate > 300, "长跑:补推后总月数 > 300（越过 22/30 的月数门槛）", "months=" + monthsAtGate);
  packets.length = 0;
  const unsub2 = subscribeEvents((p) => { packets.push(p as unknown as EventPacket); });
  let err2 = 0;
  const err2Msgs: string[] = [];
  for (let day = 1; day <= 2880; day++) {
    try {
      session.advanceDays(1);
    } catch (e) {
      err2++;
      if (err2Msgs.length < 3) err2Msgs.push("day " + day + ": " + String(e));
      break;
    }
    const d1 = session.getDate();
    let cand = packets.find((p) => {
      const pl = p.payload as { requiresPlayerChoice?: boolean; options?: Array<{ id: string; disabled?: boolean }> } | undefined;
      return !!pl && pl.requiresPlayerChoice === true && Array.isArray(pl.options) && pl.options.some((o) => !o.disabled);
    });
    while (cand) {
      const pl = cand.payload as { options: Array<{ id: string; disabled?: boolean }> };
      const optId = (pl.options.find((o) => !o.disabled) ?? pl.options[0]).id;
      const r = applyEventOption({ data, deps, date: d1 }, cand, optId);
      applied.push({ type: cand.type, kind: cand.kind, optionId: optId, ok: r.ok, text: r.text });
      // 22/30 都「结算完成」即算命中：战斗输赢由 rng 决定，`ok` 表示这场打没打赢，
      // 不表示结算有没有落地（失败局同样写声势/四维/暗疾）。故这里只判「不是未实现兜底」。
      if ((cand.type === 22 || cand.type === 30) && !String(r.text).includes("尚未实现结算")) {
        gateHits[cand.type] += 1;
      }
      if (String(r.text).includes("尚未实现结算")) problems.push("事件未实现结算(门槛后): type=" + cand.type);
      packets.length = 0;
      cand = packets.find((p) => {
        const q = p.payload as { requiresPlayerChoice?: boolean; options?: Array<{ id: string; disabled?: boolean }> } | undefined;
        return !!q && q.requiresPlayerChoice === true && Array.isArray(q.options) && q.options.some((o) => !o.disabled);
      });
    }
  }
  unsub2();
  check(err2 === 0, "长跑:门槛后 2880 天零异常", err2Msgs.join(" | "));
  // 22：门槛过后自然命中过一次（上表 appliedBattleEvents 里那条「除恶未成」就是它），
  // 判据只要求「命中并被结算」，不要求打赢——战斗胜负是 rng 决定的，长跑不作胜负要求。
  check(gateHits[22] > 0, "长跑:type 22 在门槛后命中并完成结算（胜负不限）", "结算次数=" + gateHits[22]);
  // 30：自然命中率极低（rate 111/10000，且排在 dealReceive 链第 30 位，前面任一型命中就 return），
  // 长跑不作自然命中要求；改为在长跑存档上做一次确定性定向验证（handler 命中 + applier 结算）。
  const probe30 = getEventHandler(30);
  const probe30Apply = getEventApplier(30);
  check(!!probe30 && !!probe30Apply, "长跑:type 30 处理器与结算器均在位");
  if (probe30) {
    // 固定 rng 精确命中门槛（roll=1 <= rate 111），日期取门槛后的真实日期。
    const hit = probe30({
      data, deps: { config: defaultGameConfig, rng: seqRandomLocal([0]) }, date: session.getDate(),
    } as never);
    check(!!hit && hit.type === 30, "长跑:type 30 定向命中（门槛已过 + roll 命中 rate）", hit ? "type=" + hit.type : "null");
    if (hit) {
      const pl = hit.payload as { options?: Array<{ id: string; disabled?: boolean }> } | undefined;
      const optId = (pl?.options ?? []).find((o) => !o.disabled)?.id;
      check(!!optId, "长跑:type 30 定向命中后至少一个可选项");
      if (optId) {
        const r30 = applyEventOption({ data, deps, date: session.getDate() }, hit, optId);
        // ok=是否打赢；结算落地与否看文本：落地的结果句一定不含「尚未实现结算」且有实质文案。
        check(!String(r30.text).includes("尚未实现结算"), "长跑:type 30 定向结算不落兜底", r30.text);
        check(String(r30.text).trim().length > 0, "长跑:type 30 定向结算有结果句（胜负均算结算）", r30.text.slice(0, 40));
        applied.push({ type: 30, optionId: optId, ok: r30.ok, text: r30.text });
        gateHits[30] = 1;
      }
    }
  }
}

// ---------- 3b) P2-C 六系统与事件 33 体检 ----------
// 33 天降神物：无结算器（自动型，领取写在自己的窗口里），但必须有处理器，且长跑里
// 真的在「1 月 1 日」触发过（首次进入第 2 年即会命中；本长跑跨越多个年首）。
{
  const h33 = getEventHandler(33);
  check(!!h33, "P2-C:type 33 天降神物有处理器");
  check(getEventApplier(33) === null, "P2-C:type 33 不设事件结算器（直开窗，领取在窗口内）");
  // 处理器侧直接验证年度行为：清聚合 + 掷 6 件 + 带 openWindow。
  const probeData = session.data;
  const before = Object.keys((probeData.tjshenwuInfo as unknown as { objs: Record<string, unknown> }).objs).length;
  const pkt33 = h33 ? h33({ data: probeData, deps, date: { year: 5, month: 1, day: 1 } } as never) : null;
  const offers = Object.keys((probeData.tjshenwuInfo as unknown as { objs: Record<string, unknown> }).objs).length;
  check(!!pkt33 && pkt33.type === 33, "P2-C:type 33 在 1 月 1 日产出包", pkt33 ? "type=" + pkt33.type : "null");
  check((pkt33?.payload as { openWindow?: string } | undefined)?.openWindow === "shenwu.panel", "P2-C:type 33 包带直开窗 id");
  check(offers === 6, "P2-C:年度显物恰好 6 件", "before=" + before + " after=" + offers);
  // 非 1 月 1 日不触发（不误清聚合）
  const pktNonNewYear = h33 ? h33({ data: probeData, deps, date: { year: 5, month: 1, day: 2 } } as never) : null;
  check(pktNonNewYear === null, "P2-C:type 33 非年首不触发");
}

// 成就：长跑里 checkChengjiu 由 GameSession 每日调用，四类应有达标项且计数器单调。
{
  const cj = data.cjInfo as unknown as { lockCj: Record<string, number[]>; stateCj: number[]; counters: Record<string, number> };
  const unlocked = Object.keys(cj.lockCj ?? {}).reduce((n, k) => n + ((cj.lockCj[k] ?? []).length), 0);
  check(unlocked > 0, "P2-C:成就长跑中解锁了条目", "unlocked=" + unlocked);
  check((cj.counters?.day ?? 0) > 0, "P2-C:成就日计数器已推进", JSON.stringify(cj.counters));
  // 领取幂等：同一 id 连领两次，第二次必须失败且不重复发奖。
  const firstId = (cj.lockCj[Object.keys(cj.lockCj)[0]] ?? [])[0];
  if (firstId) {
    const goldBefore = data.base.gold;
    const r1 = claimChengjiu(data, deps, firstId);
    const goldAfter1 = data.base.gold;
    const r2 = claimChengjiu(data, deps, firstId);
    check(r1.ok, "P2-C:成就首次领取成功", r1.text);
    check(!r2.ok && data.base.gold === goldAfter1, "P2-C:成就重复领取被拦且不重复发奖", r2.text + " gold " + goldBefore + "→" + goldAfter1);
  }
}

// 签到：领取 + 双倍 + 幂等；dayy 由 eveDayCz 在自然日推进（长跑不跨自然日，故只验领取面）。
{
  const r1 = claimQiandao(data, deps, 1);
  const r2 = claimQiandao(data, deps, 1);
  const r3 = claimQiandao(data, deps, 1, true);
  const r4 = claimQiandao(data, deps, 1, true);
  check(r1.ok, "P2-C:签到第 1 日领取成功", r1.text);
  check(!r2.ok, "P2-C:签到重复领取被拦", r2.text);
  check(r3.ok, "P2-C:签到双倍领取成功（单机免费档）", r3.text);
  check(!r4.ok, "P2-C:签到重复双倍被拦", r4.text);
  const qd = data.qiandaoInfo;
  check(qd.award[1] === 1 && qd.award2[1] === 1, "P2-C:签到双标记落盘", JSON.stringify({ a: qd.award.slice(0, 3), b: qd.award2.slice(0, 3) }));
  // 8 天回卷：eveDayCz 在自然日变更时 dayy+1，>=8 回卷并清两组标记。
  const probeQd = JSON.parse(JSON.stringify(qd)) as typeof qd;
  (data as unknown as { qiandaoInfo: typeof qd }).qiandaoInfo = probeQd;
  probeQd.dayy = 7;
  eveDayCz(data, Date.now(), true);
  check(probeQd.dayy === 1, "P2-C:签到跨自然日 7→1 回卷", "dayy=" + probeQd.dayy);
  check(probeQd.award.every((v) => v === 0) && probeQd.award2.every((v) => v === 0), "P2-C:回卷清两组领取标记");
}

// 邮件：长跑每日播种公告（arr2），附件领取幂等。
{
  ensureYoujian(data);
  const arr2 = data.youjian.arr2 as Array<{ id: number; state: number; enclosure?: string }>;
  check(arr2.length >= 1, "P2-C:邮件公告已按 lz_gonggao 播种", "arr2=" + arr2.length);
  const before = seedSystemMails(data, deps, Date.now());
  check(before === 0, "P2-C:邮件播种幂等（同公告不重复推）", "新增=" + before);
  // 造一封带附件的本地系统邮件（长跑存档本身没有外部投递源）。
  pushSystemMail(data, deps, { title: "长跑奖励", content: "长跑体检投递的一封带附件系统邮件。", enclosure: "1,1234,2,56" });
  const arr1 = data.youjian.arr1 as Array<{ id: number; title: string; state: number; enclosure?: string }>;
  const mail = arr1.find((m) => typeof m.enclosure === "string" && m.enclosure.length > 0);
  if (mail) {
    const r1 = claimMail(data, deps, 1, mail.id);
    const r2 = claimMail(data, deps, 1, mail.id);
    check(r1.ok, "P2-C:邮件附件首次领取成功", r1.text);
    check(!r2.ok && mail.state === 2, "P2-C:邮件附件重复领取被拦", r2.text);
  } else {
    check(false, "P2-C:长跑存档里有带附件邮件（用于领取校验）");
  }
}

// 乾坤宝箱：开箱 → 答题 → 发奖 → 冷却拦截（端到端，真实状态机）。
{
  const now = Date.now();
  const months = 12 * (session.getDate().year - 1) + session.getDate().month;
  const st0 = qiankunStatus(data, months, now);
  check(st0.unlocked, "P2-C:乾坤宝箱在 91 月后已解锁", "months=" + months);
  const open = openQiankun(data, deps, months, now);
  check(open.ok, "P2-C:宝箱开箱成功", open.text);
  const row = qiankunAnswerRow(data, deps);
  check(!!row, "P2-C:宝箱发题命中 lz_dati 行", row ? "id=" + row.id : "null");
  if (row) {
    const right = (row as unknown as { right?: number }).right;
    const ans = answerQiankun(data, deps, (right === 1 ? 1 : 2) as 1 | 2);
    check(ans.correct && ans.ok, "P2-C:宝箱答对发奖", ans.text);
    const reopen = openQiankun(data, deps, months, now + 1000);
    check(!reopen.ok, "P2-C:宝箱冷却期内不可再开", reopen.text);
  }
}

// 排名：纯读，五榜都能出结果且只含本族。
{
  const ranked = rankMembers(data, deps) as unknown as Record<string, Array<{ rank: number; id: number }>>;
  const tabs = Object.keys(ranked);
  check(tabs.length === 5, "P2-C:排名五榜齐全", tabs.join(","));
  const realmRows = ranked[tabs[0]] ?? [];
  check(realmRows.length > 0, "P2-C:境界榜有成员", "rows=" + realmRows.length);
  const idsInFamily = new Set(Object.keys(data.roleInfo1.objs).map(Number));
  check(realmRows.every((r: { id: number }) => idsInFamily.has(r.id)), "P2-C:排名只含本族成员");
  check(realmRows.every((r: { rank: number }, i: number) => r.rank === i + 1), "P2-C:名次连续从 1 开始");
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
  zudiNum: data.dazhenInfo.num,
  zudiState: data.zudiInfo.state,
  wubiPairs: data.wubiInfo.wubirole.length,
  wubiRoles: data.wubiInfo.role.length,
  wubiTopScore: Math.max(0, ...Object.values(data.roleInfo3.objs).map((r) => Number((r as { wbjf?: number }).wbjf ?? 0))),
  lilianRuns: Object.keys(data.lilianInfo.objs).length,
  duishouAdd: data.base.duishouAdd,
  duisNum: data.base.duisNum,
  dsInfoRows: {
    ds1: Object.keys(data.dsInfo1.objs).length,
    ds2: Object.keys(data.dsInfo2.objs).length,
    ds3: Object.keys(data.dsInfo3.objs).length,
  },
  kfInfoRows: Object.keys(data.kfInfo.objs).length,
  impetus: data.shijiaInfo.impetus,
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
  appliedBattleEvents: applied.filter((a) => a.type === 6 || a.type === 16 || a.type === 22 || a.type === 30),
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
