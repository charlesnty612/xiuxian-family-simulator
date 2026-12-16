/**
 * P3-C 成员与修炼窗口测试（node + renderToStaticMarkup，无 jsdom）。
 *
 * 覆盖口径（P3-接口与边界 §8.1 新增测试要求 + 本线交付）：
 * - MemberDetail：性别/年龄/驻颜/胚胎四种 role 的头像档位与状态文案、data-testid；
 * - 头像变体只由稳定 id 决定（同 id 两次渲染同一张）；
 * - EventWindow：事件插图按 lz_event_rate.img（img=512 → event_512aa），无图不留空位；
 * - GongfaWindow：功法池为空时的空态；
 * - 禁用按钮必须带原因（WxButton 写 title），且按钮本身保留。
 *
 * 本文件只读真实生成表与 core 纯函数，不新增依赖；业务结算断言不在此重复。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";
import { createDefaultSave } from "../../src/core/index.js";
import type { RoleInfo1Row, SaveData } from "../../src/core/types.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import { MemberDetailView } from "../../src/ui/windows/MemberDetail.js";
import { EventPopupView } from "../../src/ui/windows/EventWindow.js";
import { eventImgOf } from "../../src/ui/windows/events/detail.js";
import { GongfaWindow } from "../../src/ui/windows/GongfaWindow.js";
import { LingwenWindow } from "../../src/ui/windows/LingwenWindow.js";
import { DazhenWindow } from "../../src/ui/windows/DazhenWindow.js";
import { ZhuyanWindowView } from "../../src/ui/windows/ZhuyanWindow.js";
import type { EventPacket } from "../../src/core/events/types.js";

// ===================== 脚手架 =====================

function newSave(): SaveData {
  return createDefaultSave(1000);
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** 建人：克隆默认模板后覆写，三表同 id（与其它测试同口径，不引入第二份表值）。 */
function addMember(data: SaveData, over: Partial<RoleInfo1Row> = {}): number {
  const nextId = Math.max(Number(data.sysId ?? 0), ...Object.keys(data.roleInfo1.objs).map(Number), 0) + 1;
  const r1 = { ...clone(data.roleInfo1.obj), id: nextId, ...over } as RoleInfo1Row;
  if (!Array.isArray(r1.child)) r1.child = [];
  if (!Array.isArray(r1.gongfaPos)) r1.gongfaPos = [];
  data.roleInfo1.objs[String(nextId)] = r1;
  data.roleInfo2.objs[String(nextId)] = { ...clone(data.roleInfo2.obj), id: nextId };
  data.roleInfo3.objs[String(nextId)] = { ...clone(data.roleInfo3.obj), id: nextId };
  data.sysId = nextId;
  return nextId;
}

function ctxOf(data: SaveData, payload?: unknown, over: Record<string, unknown> = {}) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload,
    refresh: () => undefined,
    ...over,
  };
}

function render(el: ReactElement): string {
  return renderToStaticMarkup(el);
}

function memberHtml(data: SaveData, id: number): string {
  return render(createElement(MemberDetailView, { ctx: ctxOf(data, { roleId: id }) as never }));
}

// ===================== MemberDetail：头像与状态 =====================

describe("MemberDetail 头像档位与状态文案（avatarForRole 口径）", () => {
  it("女 / 25 岁：stage4 头像 + member-sex 女 + member-age 25 岁", () => {
    const data = newSave();
    const id = addMember(data, { xing: "苏", ming: "婉", sex: 2, age: 25, tianz: 88 });
    const html = memberHtml(data, id);
    expect(html).toContain('data-testid="member-detail"');
    // 25 岁落在 19–30 档 = stage4；变体由 id 决定
    expect(html).toContain('data-art-key="sex2_stage4_v');
    expect(html).toContain('data-testid="member-sex"');
    expect(html).toContain("女");
    expect(html).toContain('data-testid="member-age"');
    expect(html).toContain("25 岁");
    // 未驻颜、非胚胎：两个状态标签都不渲染
    expect(html).not.toContain('data-testid="member-zhuyan"');
    expect(html).not.toContain('data-testid="member-embryonic"');
  });

  it("男 / 5 岁：头像落到 stage2（4–10 岁档）", () => {
    const data = newSave();
    const id = addMember(data, { xing: "陆", ming: "小", sex: 1, age: 5 });
    const html = memberHtml(data, id);
    expect(html).toContain('data-art-key="sex1_stage2_v');
    expect(html).toContain('data-testid="member-sex"');
    expect(html).toContain("男");
  });

  it("zhuyan=1 / 60 岁：驻颜固定 stage4 + 「已驻颜」标记", () => {
    const data = newSave();
    const id = addMember(data, { xing: "云", ming: "姬", sex: 2, age: 60, zhuyan: 1 });
    const html = memberHtml(data, id);
    // 60 岁本应 stage6，驻颜后固定 stage4
    expect(html).toContain('data-art-key="sex2_stage4_v');
    expect(html).toContain('data-testid="member-zhuyan"');
    expect(html).toContain("已驻颜");
    expect(html).not.toContain('data-testid="member-embryonic"');
  });

  it("embryonic=1：头像用 embryo，状态显示「孕育中」", () => {
    const data = newSave();
    const id = addMember(data, { xing: "待", ming: "生", sex: 1, age: 0, embryonic: 1 });
    const html = memberHtml(data, id);
    expect(html).toContain('data-art-key="embryo"');
    expect(html).toContain('data-testid="member-embryonic"');
    expect(html).toContain("孕育中");
    // 胚胎不进「修炼中/停修」那套文案
    expect(html).toContain("孕育中（尚未出世）");
    expect(html).not.toContain("停修（灵石不足）");
  });

  it("头像变体只由稳定 id 决定：同一存档两次渲染一致", () => {
    const data = newSave();
    const id = addMember(data, { sex: 1, age: 25 });
    const first = memberHtml(data, id);
    const second = memberHtml(data, id);
    const keyOf = (html: string) => /data-art-key="(sex1_stage4_v\d)"/.exec(html)?.[1] ?? "";
    expect(keyOf(first)).toBeTruthy();
    expect(keyOf(first)).toBe(keyOf(second));
    expect(keyOf(first)).toBe("sex1_stage4_v" + (((id % 3) + 3) % 3 + 1));
  });

  it("头部信息区展示重点属性：天资 / 灵根 / 印记（不必展开基础属性也能看到）", () => {
    const data = newSave();
    const bodyRows = defaultGameConfig.rows("lz_body") as Array<{ id?: number; name?: string }>;
    const bodyRow = bodyRows.find((r) => Number(r.id) > 0 && typeof r.name === "string" && r.name !== "");
    const stampRows = defaultGameConfig.rows("lz_stamp") as Array<{ id?: number; name?: string }>;
    const stampRow = stampRows.find((r) => Number(r.id) > 0 && typeof r.name === "string" && r.name !== "");
    expect(bodyRow && stampRow).toBeTruthy();
    const id = addMember(data, {
      xing: "吴", ming: "仲达", sex: 1, age: 25, tianz: 86,
      body: Number(bodyRow!.id), stamp: Number(stampRow!.id),
    });
    const html = memberHtml(data, id);
    expect(html).toContain('data-testid="member-tianz"');
    expect(html).toContain("天资 86");
    expect(html).toContain('data-testid="member-body"');
    expect(html).toContain("灵根 " + String(bodyRow!.name));
    expect(html).toContain('data-testid="member-stamp"');
    expect(html).toContain("印记 " + String(stampRow!.name));
  });

  it("按钮统一为 WxButton（class=wx-btn），并保留仙路/升阶文案", () => {
    const data = newSave();
    const id = addMember(data, { xing: "许", ming: "青", sex: 1, age: 25, jinjie: 60 });
    const html = memberHtml(data, id);
    expect(html).toContain('class="wx-btn');
    expect(html).toContain("仙路");
    // 关闭钮由外壳 WindowLayer 统一承载，窗口正文不再自绘关闭钮与「关闭」文案。
    expect(html).not.toContain("关闭");
    expect(html).toContain('data-testid="member-detail-scroll"');
  });
});

// ===================== EventWindow：插图与选项 =====================

function packetOf(_data: SaveData, over: Partial<EventPacket> = {}): EventPacket {
  return {
    type: 5,
    kind: 12,
    roleIds: [],
    payload: {
      title: "机缘",
      body: "山中偶得残卷。",
      requiresPlayerChoice: true,
      options: [
        { id: "take", label: "收下残卷" },
        { id: "leave", label: "不动此物", applySpec: { decline: true } },
      ],
    },
    ...over,
  } as EventPacket;
}

describe("EventWindow 事件插图（lz_event_rate.img → eventArt）", () => {
  it("eventImgOf：kind=12 命中 lz_event_rate[512].img=512aa → 512", () => {
    const pkt = packetOf(newSave());
    expect(eventImgOf(pkt)).toBe(512);
    // 无 kind / 未命中带图行 → 0（不占位）
    expect(eventImgOf(packetOf(newSave(), { type: 9, kind: undefined }))).toBe(0);
  });

  it("kind=12 时顶部横幅渲染 event_512aa 素材", () => {
    const data = newSave();
    const pkt = packetOf(data);
    const html = render(createElement(EventPopupView, { ctx: ctxOf(data, pkt) as never }));
    expect(html).toContain('data-testid="event-popup"');
    expect(html).toContain("/assets/art/event/event_512aa.webp");
    expect(html).toContain("wx-bat-event-banner");
    // 选项仍走 button（V2 水墨抉择卡，不再用拉花底图 WxButton），保留事件选项容器
    expect(html).toContain('aria-label="事件选项"');
    expect(html).toContain('class="wx-bat-event-choice');
  });

  it("无图事件不留横幅空位", () => {
    const data = newSave();
    const pkt = packetOf(data, { type: 9, kind: undefined });
    const html = render(createElement(EventPopupView, { ctx: ctxOf(data, pkt) as never }));
    expect(html).toContain('data-testid="event-popup"');
    expect(html).not.toContain("wx-bat-event-banner");
    expect(html).not.toContain("/assets/art/event/event_");
  });

  it("缘分第一步与婚礼步带引导锚点（GUIDE_TARGETS 内的名字）", () => {
    const data = newSave();
    const meet = packetOf(data, {
      type: 1,
      kind: undefined,
      payload: {
        title: "缘分",
        body: "偶遇。",
        requiresPlayerChoice: true,
        options: [{ id: "meet:1", label: "上前结识" }],
        details: { stage: "meet" },
      },
    });
    expect(render(createElement(EventPopupView, { ctx: ctxOf(data, meet) as never }))).toContain('data-guide-id="event-marriage-choice"');
    const wed = packetOf(data, {
      type: 1,
      kind: undefined,
      payload: {
        title: "议定婚事",
        body: "商议排场。",
        requiresPlayerChoice: true,
        // 选项 id 用领域真实取值：marriage-hold 只挂在「大宴宾朋」档（wed:3）上，不再挂选项容器
        options: [{ id: "wed:3", label: "大宴宾朋（引导期本次免费，0 仙晶）" }],
        details: { stage: "wedding" },
      },
    });
    const wedHtml = render(createElement(EventPopupView, { ctx: ctxOf(data, wed) as never }));
    expect(wedHtml).toContain('data-guide-id="marriage-hold"');
    // 关闭锚点 marriage-close 已由外壳关闭钮统一承载（guide/closeAnchors.ts），正文不再渲染关闭钮。
    expect(wedHtml).not.toContain('data-guide-id="marriage-close"');
  });
});

// ===================== GongfaWindow：空态 =====================

describe("GongfaWindow 空态与结构", () => {
  it("功法池为空时给统一空态，不出现死列表", () => {
    const data = newSave(); // gfInfo.objs 为空
    const html = render(createElement(GongfaWindow, { ctx: ctxOf(data) as never }));
    expect(html).toContain('data-testid="gongfa-window"');
    expect(html).toContain('class="wx-empty');
    expect(html).toContain("暂无可修功法");
    expect(html).not.toContain("未解锁");
    // 关闭锚点 gongfa-close 已由外壳关闭钮统一承载（guide/closeAnchors.ts），窗口正文不再自绘关闭钮。
    expect(html).not.toContain('data-guide-id="gongfa-close"');
  });

  it("有功法时不渲染空态，并给出功法条目与一键分配按钮", () => {
    const data = newSave();
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 99;
    // 默认页签是「气血」(type=3)，取同图腾下的气血类功法行（id 1105，lv 门槛 2）
    const gongId = Number((defaultGameConfig.rows("lz_gong") as Array<{ id: number; guard_id: number; type: number }>)
      .find((r) => Number(r.guard_id) === 201 && Number(r.type) === 3)?.id);
    expect(gongId).toBeGreaterThan(0);
    data.gfInfo.objs[String(gongId)] = { id: gongId, lv: 1, num: [] };
    const html = render(createElement(GongfaWindow, { ctx: ctxOf(data) as never }));
    expect(html).not.toContain("暂无可修功法");
    expect(html).toContain("一键分配");
    expect(html).toContain('data-guide-id="gongfa-member-select"');
    // 功法图标走 A 素材层：图腾专属功法用所属图腾图
    expect(html).toContain("/assets/art/totem/guard_201aa.webp");
  });

  it("未解锁功法不再上屏：只显示已解锁分类与功法，不出现「未解锁 / 图腾等级不足」", () => {
    const data = newSave();
    data.jzttInfo.id = 201;
    data.jzttInfo.lv = 1;
    // 按开局口径补建 201 全池（40 部）：当前等级只解锁 1101（真元·门槛 lv0）
    const poolRows = (defaultGameConfig.rows("lz_gong") as Array<{ id?: number; guard_id?: number }>)
      .filter((r) => Number(r.guard_id) === 201);
    for (const r of poolRows) {
      const gid = Number(r.id);
      data.gfInfo.objs[String(gid)] = { id: gid, lv: 1, num: [] };
    }
    addMember(data, { stamp: 1, tianz: 80, jinjie: 2, age: 25 });
    const nameOf = (id: number): string => {
      const row = defaultGameConfig.groupRow("lz_gong_up", id, "gong_id", 0) as { name?: unknown } | undefined;
      return typeof row?.name === "string" ? row.name : "";
    };
    const unlockedName = nameOf(1101);
    const lockedName = nameOf(1105); // 气血类，门槛 lv2
    expect(unlockedName).not.toBe("");
    expect(lockedName).not.toBe("");
    const html = render(createElement(GongfaWindow, { ctx: ctxOf(data) as never }));
    expect(html).toContain(unlockedName);
    expect(html).toContain("真元");
    expect(html).not.toContain(lockedName);
    expect(html).not.toContain("气血");
    expect(html).not.toContain("未解锁");
    expect(html).not.toContain("图腾等级不足");
  });
});

// ===================== 禁用按钮必须带原因 =====================

describe("不可用按钮保留并写清原因", () => {
  const deps = () => ({ config: defaultGameConfig, rng: createSeededRandom(7) });

  it("灵纹：神源不足时按钮 disabled 且 title 给出原因", () => {
    const data = newSave();
    data.base.shenyuan = 0;
    const html = render(createElement(LingwenWindow, { ctx: ctxOf(data) as never, deps: deps() }));
    expect(html).toContain('data-testid="lingwen-window"');
    expect(html).toContain("disabled");
    expect(html).toContain('title="神源不足');
    expect(html).toContain("升级灵纹");
  });

  it("大阵：宝玉为 0 时四个阵位按钮都保留且 title 说明黑曜宝玉不足", () => {
    const data = newSave();
    data.dazhenInfo.num = 0;
    const html = render(createElement(DazhenWindow, { ctx: ctxOf(data) as never, deps: deps() }));
    expect(html).toContain('data-testid="dazhen-window"');
    expect(html).toContain('title="黑曜宝玉不足');
    // 四个「升级X」按钮全部保留（不隐藏）
    expect(html.split("升级").length - 1).toBe(4);
  });

  it("驻颜窗：队列为空时给空态，关闭钮由外壳承载", () => {
    const data = newSave();
    data.infoOt.zyArr = [];
    const html = render(createElement(ZhuyanWindowView, { ctx: ctxOf(data) as never }));
    expect(html).toContain('data-testid="zhuyan-window"');
    expect(html).toContain("队列已空");
    // 关闭钮由外壳 WindowLayer 统一承载，窗口正文不再自绘关闭钮与「关闭」文案。
    expect(html).not.toContain("关闭");
  });
});
