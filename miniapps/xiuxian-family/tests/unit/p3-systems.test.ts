/**
 * E 线（对外与系统窗口）单测：P3-接口与边界 §6.2 的四个表现层缺口 + 空态与字段断言。
 *
 * 覆盖：
 * 1) 排名说明小窗：开闭纯状态 togglePaimingInfo（点同一行关闭、换行替换、null 关闭）
 *    与三榜文案取生成表（lz_body / lz_stamp / lz_flair）；
 * 2) 邮件删除确认：requestMailDelete 走 confirmAction（注入 fake 断言 options 与危险标记），
 *    取消不删、确认才删；两句文案分别是原作 xxNolStrgt(4)/(5)；
 * 3) 成就播报：announceChengjiu 对 toast/音效的调用断言（注入 io）；
 * 4) 乾坤四态的可见字段（qiankun-phase / lock / ready / question / respond / cooling / award）与按钮文案；
 * 5) 各窗空态渲染（renderToStaticMarkup，node 环境无 jsdom）。
 *
 * 口径：不改业务公式，断言只针对表现层；表值一律经 deps.config 读真实生成表。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";
import { eventDetailLabel, eventTextLabel, statLabel } from "../../src/ui/windows/events/labels.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import {
  PAIMING_INFO_KINDS,
  PaimingWindowView,
  paimingInfoSupported,
  paimingInfoText,
  paimingInitialState,
  togglePaimingInfo,
  type PaimingInfo,
} from "../../src/ui/windows/PaimingWindow.js";
import {
  ChengjiuWindow,
  announceChengjiu,
  chengjiuBroadcastText,
  type BroadcastIo,
} from "../../src/ui/windows/ChengjiuWindow.js";
import { checkChengjiu } from "../../src/core/chengjiu.js";
import {
  MAIL_DELETE_TEXT_TAB1,
  MAIL_DELETE_TEXT_TAB2,
  YoujianDetailWindow,
  mailDeleteConfirm,
  mailPayloadOf,
  requestMailDelete,
} from "../../src/ui/windows/YoujianDetailWindow.js";
import { YoujianWindow } from "../../src/ui/windows/YoujianWindow.js";
import { pushSystemMail } from "../../src/core/youjian.js";
import { QiankunWindow } from "../../src/ui/windows/QiankunWindow.js";
import { QIANKUN_UNLOCK_MONTHS } from "../../src/core/qiankun.js";
import { ShenwuWindowView, shenwuOfferArt } from "../../src/ui/windows/ShenwuWindow.js";
import { QiandaoWindowView, qiandaoClaimReason, qiandaoDoubleReason } from "../../src/ui/windows/QiandaoWindow.js";
import { WubiWindowView } from "../../src/ui/windows/WubiWindow.js";
import { LilianWindowView } from "../../src/ui/windows/LilianWindow.js";
import { ZudiWindowView } from "../../src/ui/windows/ZudiWindow.js";
import { DuishouWindowView } from "../../src/ui/windows/DuishouWindow.js";
import type { SaveData as Save } from "../../src/core/types.js";

const cfg = defaultGameConfig;
const deps = depsWith(20261213);

function ctxOf(data: Save, over: Record<string, unknown> = {}) {
  const opened: Array<{ id: string; payload: unknown }> = [];
  const ctx = {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: (id: string, payload?: unknown) => { opened.push({ id, payload }); },
    payload: undefined as unknown,
    refresh: () => undefined,
    ...over,
    opened,
  };
  return ctx;
}

function withMember(over: Record<string, unknown> = {}): { data: Save; id: number } {
  const data = newSave();
  const id = addMember(data, over as never, {} as never, {} as never);
  return { data, id };
}

// ---------------------------------------------------------------------------
// 1) 排名说明小窗：开闭状态 + 生成表文案
// ---------------------------------------------------------------------------

describe("排名说明小窗（Wranking.bindTips → WChengyuan3 / WKuFangTips1 / WKuFangTips2）", () => {
  const body: PaimingInfo = { kind: "body", roleId: 7, value: 6, name: "甲一" };

  it("只有天资/灵根/印记三榜有说明入口（境界/四维榜原文没有）", () => {
    expect(PAIMING_INFO_KINDS).toEqual(["tianz", "body", "stamp"]);
    expect(paimingInfoSupported("tianz")).toBe(true);
    expect(paimingInfoSupported("body")).toBe(true);
    expect(paimingInfoSupported("stamp")).toBe(true);
    expect(paimingInfoSupported("realm")).toBe(false);
    expect(paimingInfoSupported("power")).toBe(false);
  });

  it("开闭纯状态：null 打开、同一行再点关闭、换行/换榜替换、null 关闭", () => {
    expect(togglePaimingInfo(null, null)).toBeNull();
    expect(togglePaimingInfo(null, body)).toEqual(body);
    // 同一榜同一行再点一次 → 收起
    expect(togglePaimingInfo(body, { ...body })).toBeNull();
    // 同一榜换一行 → 换成新行
    const other: PaimingInfo = { kind: "body", roleId: 8, value: 5, name: "甲二" };
    expect(togglePaimingInfo(body, other)).toEqual(other);
    // 换榜但同一成员 → 视为不同入口，替换
    const stamp: PaimingInfo = { kind: "stamp", roleId: 7, value: 3, name: "甲一" };
    expect(togglePaimingInfo(body, stamp)).toEqual(stamp);
    // 传入 null 一律关闭
    expect(togglePaimingInfo(body, null)).toBeNull();
  });

  it("灵根说明逐字段取 lz_body（名称/品阶/等级/des/加成），标记来源", () => {
    const row = cfg.row("lz_body", 6)!;
    const text = paimingInfoText(newSave(), deps, body);
    expect(text.title).toContain(String(row.name));
    expect(text.grade).toBe(Number(row.grade));
    const joined = text.lines.map((l) => l.text).join(" | ");
    expect(joined).toContain(String(row.name));
    expect(joined).toContain(String(row.lv) + " 级灵根");
    expect(joined).toContain(String(row.des));
    expect(joined).toContain("修炼效率 +" + String(row.add) + "%");
    expect(text.lines.every((l) => l.source === "原文")).toBe(true);
  });

  it("印记说明取 lz_stamp 品阶/加成，并补一句标注「本地」的说明（表无 des 字段）", () => {
    const row = cfg.row("lz_stamp", 12)!;
    const text = paimingInfoText(newSave(), deps, { kind: "stamp", roleId: 1, value: 12, name: "甲一" });
    expect(text.title).toContain(String(row.name));
    expect(text.grade).toBe(Number(row.grade));
    const joined = text.lines.map((l) => l.text).join(" | ");
    expect(joined).toContain("修炼效率 +" + String(row.add) + "%");
    expect(text.lines.some((l) => l.source === "本地")).toBe(true);
  });

  it("天资说明按 roleInfo1.flairId 取 lz_flair 档位与基础修为", () => {
    const { data, id } = withMember({ tianz: 88 });
    const r1 = data.roleInfo1.objs[String(id)];
    // addRoleInfoOne 会在天资变化时重算 flairId；这里直接落档，等价于已有存档成员。
    const flairRow = (cfg.rows("lz_flair") as unknown as Array<{ id: number; flair1: number }>)
      .filter((r) => r.flair1 <= 88)
      .pop()!;
    r1.flairId = flairRow.id;
    const flair = cfg.row("lz_flair", Number(r1.flairId))!;
    const text = paimingInfoText(data, deps, { kind: "tianz", roleId: id, value: 88, name: "甲一" });
    const joined = text.lines.map((l) => l.text).join(" | ");
    expect(joined).toContain("天资 88");
    expect(joined).toContain("基础修为 +" + String(flair.exp) + "/月");
    expect(joined).toContain("天资档 " + String(r1.flairId));
    expect(text.lines.some((l) => l.source === "本地")).toBe(true);
  });

  it("缺行兜底不抛错（lz_body / lz_stamp 无该 id）", () => {
    expect(() => paimingInfoText(newSave(), deps, { kind: "body", roleId: 1, value: 9999, name: "甲" })).not.toThrow();
    expect(() => paimingInfoText(newSave(), deps, { kind: "stamp", roleId: 1, value: 9999, name: "甲" })).not.toThrow();
  });

  it("payload 直开：合法 tab+info 展开说明窗，非法组合一律不展开", () => {
    const data = newSave();
    addMember(data, { xing: "欧", ming: "阳", jinjie: 3, age: 20, tianz: 88, body: 6 } as never);
    expect(paimingInitialState(undefined)).toEqual({ tab: "realm", info: null });
    expect(paimingInitialState({ tab: "body", info: { kind: "body", roleId: 1, value: 6, name: "甲" } })).toEqual({
      tab: "body",
      info: { kind: "body", roleId: 1, value: 6, name: "甲" },
    });
    // 榜与说明类型不一致 / 类型非法 / roleId 非法 → 不展开
    expect(paimingInitialState({ tab: "body", info: { kind: "stamp", roleId: 1, value: 6 } }).info).toBeNull();
    expect(paimingInitialState({ tab: "realm", info: { kind: "body", roleId: 1, value: 6 } }).info).toBeNull();
    expect(paimingInitialState({ tab: "body", info: { kind: "body", roleId: 0, value: 6 } }).info).toBeNull();
    expect(paimingInitialState({ tab: "nope" }).tab).toBe("realm");

    const html = renderToStaticMarkup(createElement(PaimingWindowView, {
      ctx: ctxOf(data, { payload: { tab: "body", info: { kind: "body", roleId: 1, value: 6, name: "甲" } } }),
      deps,
    }));
    expect(html).toContain('data-testid="paiming-info"');
    expect(html).toContain('data-testid="paiming-info-close"');
    expect(html).toContain("灵根说明");
  });

  it("窗口：境界榜不逐行放说明按钮（顶部一行提示），切到灵根榜才每行有「说明」；姓名按钮 44px 样式类", () => {
    const empty = newSave();
    const emptyHtml = renderToStaticMarkup(createElement(PaimingWindowView, { ctx: ctxOf(empty), deps }));
    expect(emptyHtml).toContain("paiming-empty");
    expect(emptyHtml).toContain('data-testid="paiming-info-hint"');
    expect(emptyHtml).not.toContain('data-testid="paiming-info"');

    const data = newSave();
    addMember(data, { xing: "欧", ming: "阳", jinjie: 3, age: 20, tianz: 88, body: 6 } as never);
    const realmHtml = renderToStaticMarkup(createElement(PaimingWindowView, { ctx: ctxOf(data), deps }));
    expect(realmHtml).toContain('data-testid="paiming-open-member"');
    expect(realmHtml).toContain('class="wx-paiming-name"');
    expect(realmHtml).toContain('data-testid="paiming-info-hint"');
    expect((realmHtml.match(/data-testid="paiming-info-open"/g) ?? []).length).toBe(0);

    const bodyHtml = renderToStaticMarkup(createElement(PaimingWindowView, { ctx: ctxOf(data, { payload: { tab: "body" } }), deps }));
    expect((bodyHtml.match(/data-testid="paiming-info-open"/g) ?? []).length).toBeGreaterThan(0);
    expect(bodyHtml).toContain("说明");
    expect(bodyHtml).not.toContain('data-testid="paiming-info-hint"');
  });
});

// ---------------------------------------------------------------------------
// 2) 邮件删除确认（原作 WQueren + xxNolStrgt(4)/(5)）
// ---------------------------------------------------------------------------

describe("邮件删除独立确认（WYoujian2.btn_no → xxOpenWsj(WQueren)）", () => {
  it("两句文案与原文一致，且 tab1/tab2 分别取用", () => {
    expect(MAIL_DELETE_TEXT_TAB1).toContain("您确定要删除该邮件吗？删除后未领取的奖励消失。");
    expect(MAIL_DELETE_TEXT_TAB2).toContain("您确定要删除该告示吗？删除后未领取的奖励消失。");
    expect(mailDeleteConfirm(1, "系统来信", true)!.body).toBe(MAIL_DELETE_TEXT_TAB1);
    expect(mailDeleteConfirm(2, "公告", true)!.body).toBe(MAIL_DELETE_TEXT_TAB2);
    expect(mailDeleteConfirm(1, "系统来信", true)!.confirmLabel).toBe("删除");
    expect(mailDeleteConfirm(1, "系统来信", true)!.cancelLabel).toBe("取消");
  });

  it("无附件/已领取时原文直接删除，不需要确认框", () => {
    expect(mailDeleteConfirm(1, "已领邮件", false)).toBeNull();
  });

  it("payload 解析：tab 非 2 一律 1，id 非法为 0", () => {
    expect(mailPayloadOf({ tab: 2, id: 9 })).toEqual({ tab: 2, id: 9 });
    expect(mailPayloadOf({ tab: 1, id: "5" })).toEqual({ tab: 1, id: 5 });
    expect(mailPayloadOf(null)).toEqual({ tab: 1, id: 0 });
    expect(mailPayloadOf({ tab: 3, id: "x" })).toEqual({ tab: 1, id: 0 });
  });

  function mailInbox(): { data: Save; id: number } {
    const data = newSave();
    const { id } = pushSystemMail(data, deps, {
      title: "测试邮件",
      content: "正文",
      enclosure: "2,100",
      createTime: 0,
    });
    return { data, id };
  }

  it("需要确认：confirmAction 收到 danger 与正确文案；取消不删档、不关窗", async () => {
    const { data, id } = mailInbox();
    const calls: Array<Record<string, unknown>> = [];
    let closed = 0;
    const ok = await requestMailDelete(
      { mutate: (fn) => fn(), close: () => { closed += 1; } },
      data, 1, id, "测试邮件", true,
      async (options) => { calls.push(options as never); return false; },
    );
    expect(ok).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0].danger).toBe(true);
    expect(calls[0].body).toBe(MAIL_DELETE_TEXT_TAB1);
    expect(data.youjian.arr1).toHaveLength(1);
    expect(closed).toBe(0);
  });

  it("需要确认：确认后删除并关闭窗（只删一封）", async () => {
    const { data, id } = mailInbox();
    let closed = 0;
    const ok = await requestMailDelete(
      { mutate: (fn) => fn(), close: () => { closed += 1; } },
      data, 1, id, "测试邮件", true,
      async () => true,
    );
    expect(ok).toBe(true);
    expect(data.youjian.arr1).toHaveLength(0);
    expect(closed).toBe(1);
  });

  it("无需确认：不调用 confirmAction，直接删除", async () => {
    const { data, id } = mailInbox();
    let asked = 0;
    const ok = await requestMailDelete(
      { mutate: (fn) => fn(), close: () => undefined },
      data, 1, id, "测试邮件", false,
      async () => { asked += 1; return false; },
    );
    expect(asked).toBe(0);
    expect(ok).toBe(true);
    expect(data.youjian.arr1).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// 3) 成就播报（WChengJiuxx2 的本地等价）
// ---------------------------------------------------------------------------

describe("成就达成本地播报（WChengJiuxx2 单条广播 → toast）", () => {
  function unlockedAchievement(): { data: Save; id: number } {
    const data = newSave();
    const rows = cfg.group("lz_marvel", 3, "type") as unknown as Array<{ id: number; num: number }>;
    const target = rows[0]!;
    const newly = checkChengjiu(data, deps, { day: 0, members: target.num, years: 0, welfare: 0, now: 1_700_000_000_000 });
    expect(newly.length).toBeGreaterThan(0);
    return { data, id: newly[0]! };
  }

  it("播报文案含名称/描述/达成时间（原作 YMSprite2/3/4）", () => {
    const text = chengjiuBroadcastText({ name: "开枝散叶", des: "家族人数达到 2 人", time: 1_700_000_000_000 });
    expect(text).toContain("开枝散叶");
    expect(text).toContain("家族人数达到 2 人");
    expect(text).toContain("于");
    expect(text).toContain("达成");
  });

  it("announceChengjiu 对 toast 与音效各调用一次（同一条播报）", () => {
    const { data, id } = unlockedAchievement();
    const toasts: Array<{ message: string; kind?: string }> = [];
    const sfx: string[] = [];
    const io: BroadcastIo = {
      toast: (message, kind) => { toasts.push({ message, kind }); },
      playSfx: (name) => { sfx.push(name); },
    };
    const n = announceChengjiu([id], deps, data, io);
    expect(n).toBe(1);
    expect(toasts).toHaveLength(1);
    expect(toasts[0]!.kind).toBe("success");
    expect(sfx).toEqual(["event"]);
  });

  it("空列表/未知 id 不播报", () => {
    const { data } = unlockedAchievement();
    const toasts: string[] = [];
    const io: BroadcastIo = { toast: (m) => { toasts.push(m); }, playSfx: () => undefined };
    expect(announceChengjiu([], deps, data, io)).toBe(0);
    expect(announceChengjiu([987654], deps, data, io)).toBe(0);
    expect(toasts).toHaveLength(0);
  });

  it("窗口有未领条目时渲染播报条与播报/查看按钮，无未领时不渲染播报条", () => {
    const { data } = unlockedAchievement();
    const html = renderToStaticMarkup(createElement(ChengjiuWindow, { ctx: ctxOf(data), deps }));
    expect(html).toContain('data-testid="chengjiu-broadcast"');
    expect(html).toContain("播报最新");
    expect(html).toContain('data-testid="chengjiu-broadcast-find"');

    const empty = newSave();
    const emptyHtml = renderToStaticMarkup(createElement(ChengjiuWindow, { ctx: ctxOf(empty), deps }));
    expect(emptyHtml).not.toContain('data-testid="chengjiu-broadcast"');
    expect(emptyHtml).toContain("尚无成就达成");
  });
});

// ---------------------------------------------------------------------------
// 4) 乾坤四态可见字段（取证脚本按字段读，§6.1）
// ---------------------------------------------------------------------------

describe("乾坤宝箱四态可见字段（qiankunPhase 取证口径）", () => {
  function renderQiankun(mutateFn: (d: Save) => void, payload?: unknown): string {
    const data = newSave();
    mutateFn(data);
    return renderToStaticMarkup(createElement(QiankunWindow, { ctx: ctxOf(data, { payload }) }));
  }

  it("未解锁：phase=locked 且给出还差月数", () => {
    const html = renderQiankun((d) => { d.base.year = 1; d.base.month = 1; });
    expect(html).toContain('data-testid="qiankun-phase"');
    expect(html).toContain('data-phase="locked"');
    expect(html).toContain("宝箱尚未现世，还差");
    expect(html).not.toContain('data-testid="qiankun-question"');
  });

  it("待开箱：phase=ready 且给出谜题待解文案", () => {
    const html = renderQiankun((d) => {
      d.base.year = 10; d.base.month = 1;
      d.teXing.open = 1; d.teXing.state = 0; d.teXing.id = 0;
    });
    expect(html).toContain('data-phase="ready"');
    expect(html).toContain('data-testid="qiankun-ready"');
    expect(html).toContain("谜题待解");
  });

  it("答题中：phase=question 且问句/两个选项逐字来自 lz_dati", () => {
    const questionRow = (cfg.rows("lz_dati") as unknown as Array<{ id: number; problem: string; respond1: string; respond2: string }>)[0]!;
    const html = renderQiankun((d) => {
      d.base.year = 10; d.base.month = 1;
      d.teXing.open = 1; d.teXing.state = 1; d.teXing.id = questionRow.id;
    });
    expect(html).toContain('data-phase="question"');
    expect(html).toContain('data-testid="qiankun-question"');
    expect(html).toContain(questionRow.problem);
    expect(html).toContain(questionRow.respond1);
    expect(html).toContain(questionRow.respond2);
    expect(html).toContain('data-testid="qiankun-answer-1"');
    expect(html).toContain('data-testid="qiankun-answer-2"');
  });

  it("冷却中：phase=cooling 且剩余秒数与奖品字段可读", () => {
    const html = renderQiankun((d) => {
      d.base.year = 10; d.base.month = 1;
      d.teXing.open = 1; d.teXing.state = 2; d.teXing.time = 1000; d.teXing.endTime = 61_000; d.teXing.award = "1,1000,2,20";
    }, { nowMs: 1000 });
    expect(html).toContain('data-phase="cooling"');
    expect(html).toContain('data-testid="qiankun-cooling"');
    expect(html).toContain("剩余冷却 60 秒");
    expect(html).toContain('data-testid="qiankun-award"');
    expect(html).toContain("灵石×1000");
    expect(html).toContain("仙晶×20");
  });

  it("按钮文案与图面字段一致：开启宝箱/刷新状态/关闭恒在，解锁月数出现在进度行", () => {
    const html = renderQiankun((d) => { d.base.year = 1; d.base.month = 1; });
    expect(html).toContain('data-testid="qiankun-open"');
    expect(html).toContain("开启宝箱");
    expect(html).toContain('data-testid="qiankun-refresh"');
    expect(html).toContain("刷新状态");
    expect(html).toContain('data-testid="qiankun-close"');
    expect(html).toContain('data-testid="qiankun-progress"');
    expect(html).toContain(String(QIANKUN_UNLOCK_MONTHS));
  });
});

// ---------------------------------------------------------------------------
// 5) 各窗空态 / 关键字段（renderToStaticMarkup）
// ---------------------------------------------------------------------------

describe("系统窗口空态与关键字段", () => {
  it("邮件列表：两个 tab、空态文案（含原作文案）、关闭按钮", () => {
    const html = renderToStaticMarkup(createElement(YoujianWindow, { ctx: ctxOf(newSave()) }));
    expect(html).toContain('data-testid="youjian-tab-1"');
    expect(html).toContain('data-testid="youjian-tab-2"');
    expect(html).toContain("暂无系统邮件");
    expect(html).toContain("暂时还没有新邮件哦");
    expect(html).toContain('data-testid="youjian-empty"');
  });

  it("邮件详情：不存在的邮件给空态并保留关闭", () => {
    const html = renderToStaticMarkup(createElement(YoujianDetailWindow, {
      ctx: ctxOf(newSave(), { payload: { tab: 1, id: 999 } }), deps,
    }));
    expect(html).toContain("这封邮件不存在或已被删除");
  });

  it("邮件详情：有附件时领取可用、删除按钮在；已领时禁用并给原因", () => {
    const data = newSave();
    const { id } = pushSystemMail(data, deps, { title: "有附件", content: "x", enclosure: "2,100", createTime: 0 });
    const html = renderToStaticMarkup(createElement(YoujianDetailWindow, {
      ctx: ctxOf(data, { payload: { tab: 1, id } }), deps,
    }));
    expect(html).toContain('data-testid="youjian-claim"');
    expect(html).toContain('data-testid="youjian-delete"');
    expect(html).toContain('data-testid="youjian-enclosure"');
    expect(html).not.toContain("附件已领取");

    const claimed = newSave();
    const c = pushSystemMail(claimed, deps, { title: "已领", content: "x", enclosure: "2,100", createTime: 0 });
    (claimed.youjian.arr1[0] as { state: number }).state = 2;
    const claimedHtml = renderToStaticMarkup(createElement(YoujianDetailWindow, {
      ctx: ctxOf(claimed, { payload: { tab: 1, id: c.id } }), deps,
    }));
    expect(claimedHtml).toContain("附件已领取");
    expect(claimedHtml).toContain("disabled");
  });

  it("签到：七日格、进度、状态与禁用原因；满轮提示", () => {
    const data = newSave();
    const html = renderToStaticMarkup(createElement(QiandaoWindowView, { ctx: ctxOf(data), deps }));
    expect((html.match(/data-testid="qiandao-day-/g) ?? []).length).toBe(7);
    expect(html).toContain("可领取");
    expect(html).toContain("未开始");
    expect(html).toContain("top_qiandao");
    expect(qiandaoClaimReason(2, "locked")).toContain("尚未到达");
    expect(qiandaoDoubleReason(1, "claimable")).toContain("先领取");
    expect(qiandaoClaimReason(3, "claimable")).toBeNull();
    expect(qiandaoDoubleReason(3, "double")).toBeNull();
  });

  it("武比：未解锁给原因，空对阵与称号段位仍在", () => {
    const html = renderToStaticMarkup(createElement(WubiWindowView, { ctx: ctxOf(newSave()), deps }));
    expect(html).toContain("武比");
    expect(html).toContain("尚未解锁");
    expect(html).toContain("本届暂无对阵");
    expect(html).toContain("称号段位");
  });

  it("历练：24 个历练地行、无可派成员空态、无召回按钮（原文无入口）", () => {
    const html = renderToStaticMarkup(createElement(LilianWindowView, { ctx: ctxOf(newSave()), deps }));
    expect((html.match(/data-testid="lilian-row-/g) ?? []).length).toBe(24);
    expect(html).toContain("暂无可派成员");
    // 原文没有召回按钮（WLilian/WLilian1/WLilian2 全模块无该入口），窗口也不应凭空造一个按钮
    expect(html).not.toContain('data-testid="lilian-recall"');
    expect(html).not.toContain(">召回<");
  });

  it("祖地：未出发给出出发按钮与人数/宝玉字段", () => {
    const html = renderToStaticMarkup(createElement(ZudiWindowView, { ctx: ctxOf(newSave()), deps } as never));
    expect(html).toContain('data-testid="zudi-explore"');
    expect(html).toContain("无人可往");
    expect(html).toContain('data-testid="zudi-jade"');
  });

  it("对手：六页页签、首屏可交涉家族、四行动与征讨标题", () => {
    const html = renderToStaticMarkup(createElement(DuishouWindowView, { ctx: ctxOf(newSave()), deps }));
    expect((html.match(/data-testid="duishou-range"/g) ?? []).length).toBe(6);
    expect(html).toContain("对手家族");
    expect(html).toContain("四行动");
    expect(html).toContain("征讨");
  });

  it("神物：空档位给横幅（迎请图标）与下一年提示", () => {
    const html = renderToStaticMarkup(createElement(ShenwuWindowView, { ctx: ctxOf(newSave()), deps }));
    expect(html).toContain('data-testid="shenwu-banner"');
    expect(html).toContain("本年神物尚未显现");
    // 横幅用迎请入口图（lz_open 100012 → icon/open_100012aa）
    expect(html).toContain("open_100012aa");
  });

  it("事件文案把存档字段键换成中文，普通英文不被误改", () => {
    expect(eventTextLabel("图腾守护「参悟壁画」：flair +7。")).toBe("图腾守护「参悟壁画」：天资 +7。");
    expect(eventTextLabel("hp +12；att -3；def +4；speed +5")).toBe("生命 +12；攻击 -3；防御 +4；速度 +5");
    expect(eventTextLabel("exp +30")).toBe("修为 +30");
    expect(eventTextLabel("普通英文 text 不受影响")).toBe("普通英文 text 不受影响");
    expect(eventTextLabel(undefined)).toBe("");
    expect(statLabel("flair")).toBe("天资");
    expect(statLabel("unknown")).toBeUndefined();
  });

  it("事件选项附注的移植说明被换成玩家可读条件（core 的 detail 不改）", () => {
    // 下面每条都是 core 事件域（events/domain/*.ts，冻结）实际拼出的 detail 原文
    const samples = [
      "单机版不设广告：选择即入门，不需要先试手气。",
      "单机版不设广告：选择即入门。",
      "对应原作的仙缘视频档；本移植无广告，直接免费开放",
      "原作图腾守护视频档，本线直接选择",
      "免费一阶后再凭资源升到二阶（等价原文免费+1 后付当前阶 need 再+1）",
      "免费一品后再凭资源升到三品（等价原文免费+1 后付当前品阶 need 再+1）",
      "对应原作打开窗口即免费 +1 的那一品",
      "hp +12；att +8",
      "成功得 2|100，失败只得 0|0",
      "成功得资源 2 × 100；失败得资源 2 × 30。",
      "天资区间 ×1.05、灵根档 +2，均有上限；每扇窗仅可祈求一次",
    ];
    expect(eventDetailLabel(samples[0] as string)).toBe("选择即入门，不需要先试手气。");
    expect(eventDetailLabel(samples[1] as string)).toBe("选择即入门。");
    expect(eventDetailLabel(samples[2] as string)).toBe("无需前置条件，直接免费开放");
    expect(eventDetailLabel(samples[3] as string)).toBe("直接选择即可，无需额外条件");
    expect(eventDetailLabel(samples[4] as string)).toBe("免费一阶后再凭资源升到二阶");
    expect(eventDetailLabel(samples[5] as string)).toBe("免费一品后再凭资源升到三品");
    expect(eventDetailLabel(samples[6] as string)).toBe("含打开即免费多得的那一品");
    // 存档字段键同样要过译名表（core 有些 detail 直接用 hp/att 拼收益）
    expect(eventDetailLabel(samples[7] as string)).toBe("生命 +12；攻击 +8");
    // core 里用「类型|数量」或「资源 类型 × 数量」拼收益的地方，要译成资源名，0 视为无奖励
    expect(eventDetailLabel(samples[8] as string)).toBe("成功得 仙晶×100，失败只得 无");
    expect(eventDetailLabel(samples[9] as string)).toBe("成功得仙晶×100；失败得仙晶×30。");
    // 孕育祈福：「每扇窗」是窗口实现口径，改成玩家能懂的「每次孕育」
    expect(eventDetailLabel(samples[10] as string)).toBe("天资区间 ×1.05、灵根档 +2，均有上限；每次孕育仅可祈求一次");
    expect(eventDetailLabel(undefined)).toBe("");
    // 收口：可见附注里不再出现移植口径词与内部字段词
    for (const s of samples) {
      expect(eventDetailLabel(s)).not.toMatch(/单机|本机|本移植|本线|原文|广告|need/);
      expect(eventDetailLabel(s)).not.toMatch(/\b(hp|att|def|speed|flair|exp|tianz)\b(?=\s*[+\-−]\s*\d)/);
      expect(eventDetailLabel(s)).not.toMatch(/\d\|\d|资源\s*\d+\s*×/);
    }
  });

  it("神物行插图按 type 取气运推演图，缺项回落迎请图标（不产生破图）", () => {
    expect(shenwuOfferArt({ id: 10001, type: 1 }).key).toBe("infer_200001aa");
    expect(shenwuOfferArt({ id: 10004, type: 2 }).key).toBe("infer_200002aa");
    expect(shenwuOfferArt({ id: 10007, type: 3 }).key).toBe("infer_200003aa");
    // 越界/非法 type 钳到 1..6（表内只有 200001..200006 六张）
    expect(shenwuOfferArt({ id: 1, type: 0 }).key).toBe("infer_200001aa");
    expect(shenwuOfferArt({ id: 1, type: 99 }).key).toBe("infer_200006aa");
  });
});
