/**
 * 邮件单测（P2-C）：补默认 / 公告时间窗与 yjIds 去重 / id 自增 / 列表与详情视图 /
 * 附件两组 addConst+幂等 / 删除 / 未读回填 / 计数 / 双窗口 renderToString。
 * 公告表值一律经 deps.config 读真实 lz_gonggao（timeStart/timeEnd=0 不限），不手抄。
 * 含 2 个突变验证用例（去掉幂等保护 / 去掉去重保护即变红）。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { depsWith, newSave } from "./fixture-helpers.js";
import { defaultGameConfig, type GameConfig } from "../../src/core/configRuntime.js";
import {
  YOUJIAN_WINDOW_ID,
  YOUJIAN_DETAIL_WINDOW_ID,
  ensureYoujian,
  seedShenyuanGiftMail,
  SHENYUAN_GIFT_AMOUNT,
  seedSystemMails,
  pushSystemMail,
  mailList,
  mailDetail,
  claimMail,
  deleteMail,
  markMailRead,
  unreadCount,
} from "../../src/core/youjian.js";
import { YoujianWindow } from "../../src/ui/windows/YoujianWindow.js";
import { YoujianDetailWindow } from "../../src/ui/windows/YoujianDetailWindow.js";
import { windows } from "../../src/ui/windows/youjian.registry.js";
import type { SaveData } from "../../src/core/types.js";

const deps = depsWith(20261213);
const T0 = 1_700_000_000_000;

function fakeCtx(data: SaveData, payload?: unknown) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload,
    refresh: () => undefined,
  };
}

/** 覆盖 lz_gonggao 的 rows，其余查表仍走真实 config（时间窗用例用）。 */
function configWithGonggao(rows: unknown[]): GameConfig {
  const base = defaultGameConfig;
  return {
    ...base,
    rows: (table: string) => (table === "lz_gonggao" ? (rows as never) : base.rows(table)),
  } as GameConfig;
}

/**
 * 播种用夹具：真实 lz_gonggao 只有原版夹带的第三方推广公告（复刻版不播种），
 * 需要「有公告」的用例改用这条中性渠道公告，不手抄产品文案。
 */
const CHANNEL_ROW = { id: 21, title: "渠道公告", content: "c", timeStart: 0, timeEnd: 0 };
const depsChannel = { ...deps, config: configWithGonggao([CHANNEL_ROW]) };

describe("邮件 ensureYoujian", () => {
  it("缺 youjian/yjIds 时补齐 arr1/arr2/objs 且不新增存档分键", () => {
    const data = newSave();
    const keys = Object.keys(data).length;
    data.youjian = {} as SaveData["youjian"];
    data.yjIds = {} as SaveData["yjIds"];

    ensureYoujian(data);

    expect(data.youjian.arr1).toEqual([]);
    expect(data.youjian.arr2).toEqual([]);
    expect(data.yjIds.objs).toEqual({});
    expect(Object.keys(data).length).toBe(keys);
  });

  it("老存档里的原版第三方推广公告被清掉、去重键解除后可重播种正式公告", () => {
    const data = newSave();
    ensureYoujian(data);
    data.youjian.arr2.push({
      id: 1,
      title: "微信公众号关注邀请",
      content: "关注我们的官方微信公众号“SKY小肝”…发送“修仙世家礼包码”…",
      create_time: T0,
      state: 1,
      enclosure: "",
    });
    data.yjIds.objs["gonggao_1"] = { id: 1 };

    ensureYoujian(data); // 读档路径（打开邮件窗即生效）

    expect(data.youjian.arr2).toEqual([]);
    expect(data.yjIds.objs["gonggao_1"]).toBeUndefined();

    // 复刻版不播种原版推广公告：清理后 arr2 仍为空，去重键也不会被重新登记。
    expect(seedSystemMails(data, deps, T0)).toBe(0);
    expect(mailList(data, 2)).toEqual([]);
    expect(data.yjIds.objs["gonggao_1"]).toBeUndefined();
  });

  it("首版误播种的自拟“游戏公告”也被清掉（只认标题+正文组合，不泛删同名）", () => {
    const data = newSave();
    ensureYoujian(data);
    data.youjian.arr2.push({
      id: 1,
      title: "游戏公告",
      content: "感谢体验《修仙家族模拟器》单机复刻版。本作为个人练习项目，未运营任何公众号，也不提供礼包码，与其它第三方运营方无关；祝你游戏愉快。",
      create_time: T0,
      state: 1,
      enclosure: "",
    });
    data.yjIds.objs["gonggao_1"] = { id: 1 };
    // 同名但正文不同的公告不受牵连
    data.youjian.arr2.push({ id: 2, title: "游戏公告", content: "维护通知：今晚停服。", create_time: T0, state: 1, enclosure: "" });

    ensureYoujian(data);

    expect((data.youjian.arr2 as Array<{ id: number }>).map((r) => r.id)).toEqual([2]);
    expect(data.yjIds.objs["gonggao_1"]).toBeUndefined();
  });

  it("非数组的 arr1/arr2 与非对象的 objs 被归一", () => {
    const data = newSave();
    data.youjian = { arr1: "x", arr2: null } as unknown as SaveData["youjian"];
    data.yjIds = { objs: [] } as unknown as SaveData["yjIds"];
    ensureYoujian(data);
    expect(data.youjian.arr1).toEqual([]);
    expect(data.youjian.arr2).toEqual([]);
    expect(data.yjIds.objs).toEqual({});
  });
});

describe("邮件 seedSystemMails（渠道公告单机预置）", () => {
  it("按 lz_gonggao 时间窗（0 不限）把公告推入 arr2 并登记 yjIds", () => {
    const data = newSave();
    const row = CHANNEL_ROW;
    const added = seedSystemMails(data, depsChannel, T0);

    expect(added).toBe(1);
    expect(data.youjian.arr2).toHaveLength(1);
    expect((data.youjian.arr2[0] as { title: string }).title).toBe(row.title);
    expect((data.youjian.arr2[0] as { create_time: number }).create_time).toBe(T0);
    expect((data.youjian.arr2[0] as { state: number }).state).toBe(1);
    expect(data.yjIds.objs["gonggao_" + row.id]).toEqual({ id: 1 });
  });

  it("突变验证①：去掉 yjIds 去重即重复推送——同一次会话重复 seed 不新增", () => {
    const data = newSave();
    expect(seedSystemMails(data, depsChannel, T0)).toBe(1);
    const again = seedSystemMails(data, depsChannel, T0 + 1000);
    // 若实现缺 yjIds 去重，此处 arr2 会变成 2 条、added 为 1，本例变红。
    expect(again).toBe(0);
    expect(data.youjian.arr2).toHaveLength(1);
  });

  it("真实 lz_gonggao 的原版推广公告不播种（去标记实现即变红）", () => {
    const data = newSave();
    expect(seedSystemMails(data, deps, T0)).toBe(0);
    expect(data.youjian.arr2).toEqual([]);
    expect(Object.keys(data.yjIds.objs)).toEqual([]);
  });

  it("timeStart/timeEnd 过滤窗口外的公告（0 表示不限）", () => {
    const data = newSave();
    const rows = [
      { id: 10, title: "未开始", content: "c", timeStart: T0 + 5000, timeEnd: 0 },
      { id: 11, title: "已结束", content: "c", timeStart: 1, timeEnd: T0 - 5000 },
      { id: 12, title: "开放中", content: "c", timeStart: 1, timeEnd: 0 },
      { id: 13, title: "不限", content: "c", timeStart: 0, timeEnd: 0 },
    ];
    const withRows = { ...deps, config: configWithGonggao(rows) };
    expect(seedSystemMails(data, withRows, T0)).toBe(2);
    const titles = (data.youjian.arr2 as Array<{ title: string }>).map((r) => r.title);
    expect(titles).toEqual(["开放中", "不限"]);
  });
});

describe("邮件 pushSystemMail / id 自增", () => {
  it("id 取 arr1/arr2/yjIds 现有最大值 +1，createTime 缺省落 0", () => {
    const data = newSave();
    seedSystemMails(data, depsChannel, T0); // arr2 有 id=1，yjIds 记 id=1
    const m1 = pushSystemMail(data, deps, { title: "系统A", content: "甲" });
    const m2 = pushSystemMail(data, deps, { title: "系统B", content: "乙", createTime: T0 + 9, enclosure: "2,50" });
    expect(m1.id).toBe(2);
    expect(m2.id).toBe(3);
    const list = mailList(data, 1);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ id: 2, title: "系统A", createTime: 0, state: 1, hasEnclosure: false });
    expect(list[1]).toMatchObject({ id: 3, createTime: T0 + 9, hasEnclosure: true });
  });
});

describe("邮件 mailList / mailDetail", () => {
  it("列表只给摘要、详情解析附件两对", () => {
    const data = newSave();
    pushSystemMail(data, deps, { title: "奖励", content: "正文内容", createTime: T0, enclosure: "1,100,2,20" });
    const list = mailList(data, 1);
    expect(list[0]).toEqual({ id: 1, title: "奖励", createTime: T0, state: 1, hasEnclosure: true });

    const detail = mailDetail(data, 1, 1);
    expect(detail.ok).toBe(true);
    expect(detail.mail).toMatchObject({ id: 1, title: "奖励", content: "正文内容", createTime: T0, state: 1 });
    expect(detail.mail?.enclosurePairs).toEqual([{ type: 1, amount: 100 }, { type: 2, amount: 20 }]);
    expect(mailDetail(data, 1, 999).ok).toBe(false);
  });

  it("tab 2 只查 arr2，tab 1 只查 arr1", () => {
    const data = newSave();
    seedSystemMails(data, depsChannel, T0);
    pushSystemMail(data, deps, { title: "系统", content: "x" });
    expect(mailList(data, 1).map((r) => r.title)).toEqual(["系统"]);
    expect(mailList(data, 2).map((r) => r.title)).toEqual(["渠道公告"]);
    expect(mailDetail(data, 2, 1).ok).toBe(true);
    expect(mailDetail(data, 2, 999).ok).toBe(false);
  });
});

describe("邮件 claimMail（附件发放 + 幂等）", () => {
  it("两组附件各 addConst 一次后置 state=2", () => {
    const data = newSave();
    const gold0 = data.base.gold;
    const diamond0 = data.base.diamond;
    pushSystemMail(data, deps, { title: "奖励", content: "c", enclosure: "1,100,2,20" });

    const r = claimMail(data, deps, 1, 1);

    expect(r.ok).toBe(true);
    expect(data.base.gold).toBe(gold0 + 100);
    expect(data.base.diamond).toBe(diamond0 + 20);
    expect(mailDetail(data, 1, 1).mail?.state).toBe(2);
  });

  it("突变验证②：去掉 state==2 幂等保护即重复发奖——重复领取失败且不重复加资源", () => {
    const data = newSave();
    pushSystemMail(data, deps, { title: "奖励", content: "c", enclosure: "1,100,2,20" });
    expect(claimMail(data, deps, 1, 1).ok).toBe(true);
    const gold = data.base.gold;
    const diamond = data.base.diamond;

    const again = claimMail(data, deps, 1, 1);

    // 若实现缺 state==1 判定，第二次仍会 addConst，gold/diamond 会继续增长，本例变红。
    expect(again.ok).toBe(false);
    expect(again.text).toContain("领取过");
    expect(data.base.gold).toBe(gold);
    expect(data.base.diamond).toBe(diamond);
  });

  it("无附件 / 已读 / 不存在邮件不可领取", () => {
    const data = newSave();
    pushSystemMail(data, deps, { title: "通知", content: "c" }); // 无附件
    expect(claimMail(data, deps, 1, 1).ok).toBe(false);
    expect(claimMail(data, deps, 1, 999).ok).toBe(false);
    const withAward = pushSystemMail(data, deps, { title: "奖", content: "c", enclosure: "3,5" });
    markMailRead(data, 1, withAward.id); // 无附件才算已读；这里有附件不会改状态
    expect(claimMail(data, deps, 1, withAward.id).ok).toBe(true);
  });
});

describe("邮件 deleteMail / markMailRead / unreadCount", () => {
  it("删除按 tab 与 id 精确移除，不误删另一 tab", () => {
    const data = newSave();
    seedSystemMails(data, depsChannel, T0); // arr2 id=1
    pushSystemMail(data, deps, { title: "甲", content: "c" }); // arr1 id=2
    pushSystemMail(data, deps, { title: "乙", content: "c" }); // arr1 id=3
    expect(deleteMail(data, 1, 2).ok).toBe(true);
    expect(mailList(data, 1).map((r) => r.title)).toEqual(["乙"]);
    expect(mailList(data, 2)).toHaveLength(1);
    expect(deleteMail(data, 1, 999).ok).toBe(false);
    expect(deleteMail(data, 2, 1).ok).toBe(true);
    expect(mailList(data, 2)).toHaveLength(0);
  });

  it("无附件未读关闭回填 state=3，有附件不受影响；未读计数按 tab 分别统计", () => {
    const data = newSave();
    const notice = pushSystemMail(data, deps, { title: "通知", content: "c" });
    pushSystemMail(data, deps, { title: "奖", content: "c", enclosure: "1,10" });
    seedSystemMails(data, depsChannel, T0);
    expect(unreadCount(data)).toEqual({ tab1: 2, tab2: 1 });

    markMailRead(data, 1, notice.id);
    expect(mailDetail(data, 1, notice.id).mail?.state).toBe(3);
    // 对有附件邮件调用 markMailRead 不改状态
    markMailRead(data, 1, 2);
    expect(mailDetail(data, 1, 2).mail?.state).toBe(1);
    expect(unreadCount(data)).toEqual({ tab1: 1, tab2: 1 });
  });
});

describe("邮件窗口 renderToString 与注册表", () => {
  it("两个 id / title 与 entry 形状正确", () => {
    expect(YOUJIAN_WINDOW_ID).toBe("youjian.panel");
    expect(YOUJIAN_DETAIL_WINDOW_ID).toBe("youjian.detail");
    const panel = windows.find((w) => w.id === YOUJIAN_WINDOW_ID);
    const detail = windows.find((w) => w.id === YOUJIAN_DETAIL_WINDOW_ID);
    expect(panel?.title).toBe("邮件");
    expect(panel?.entry).toEqual({ group: "系统", label: "邮件", order: 13 });
    expect(panel?.entry?.openId).toBeUndefined();
    expect(panel?.layer).toBe("window");
    expect(panel?.modal).toBe(true);
    expect(detail?.title).toBe("邮件详情");
    expect(detail?.layer).toBe("window");
    expect(detail?.modal).toBe(true);
  });

  it("纯 Node 渲染：空态列表、有数据列表、详情（含领取/删除按钮与禁用原因）均不抛错", () => {
    const empty = newSave();
    expect(renderToString(createElement(YoujianWindow, { ctx: fakeCtx(empty) }))).toContain("暂无系统邮件");

    const data = newSave();
    pushSystemMail(data, deps, { title: "公告测试", content: "正文测试", createTime: T0, enclosure: "1,100,2,20" });
    const panelHtml = renderToString(createElement(YoujianWindow, { ctx: fakeCtx(data) }));
    expect(panelHtml).toContain("公告测试");

    const detailHtml = renderToString(
      createElement(YoujianDetailWindow, { ctx: fakeCtx(data, { tab: 1, id: 1 }), deps }),
    );
    expect(detailHtml).toContain("正文测试");
    expect(detailHtml).toContain("领取附件");
    expect(detailHtml).toContain("删除");

    // 已领状态：领取按钮禁用并给出原因
    claimMail(data, deps, 1, 1);
    const claimedHtml = renderToString(
      createElement(YoujianDetailWindow, { ctx: fakeCtx(data, { tab: 1, id: 1 }), deps }),
    );
    expect(claimedHtml).toContain("附件已领取");
    expect(claimedHtml).toContain("disabled");
  });
});

describe("一次性神源补给系统邮件", () => {
  it("只发一封（yjIds 去重），附件为神源 100000，领取后到账并置已领", () => {
    const data = newSave();
    const before = Number(data.base.shenyuan);
    expect(seedShenyuanGiftMail(data, T0)).toBe(1);
    expect(seedShenyuanGiftMail(data, T0 + 1000)).toBe(0);
    expect(data.youjian.arr1).toHaveLength(1);
    const mail = data.youjian.arr1[0] as { id: number; title: string; state: number; enclosure: string; create_time: number };
    expect(mail.title).toContain("神源补给");
    expect(mail.state).toBe(1);
    expect(mail.create_time).toBe(T0);
    expect(mailDetail(data, 1, mail.id).mail?.enclosurePairs).toEqual([{ type: 4, amount: SHENYUAN_GIFT_AMOUNT }]);
    const res = claimMail(data, deps, 1, mail.id);
    expect(res.ok).toBe(true);
    expect(Number(data.base.shenyuan)).toBe(before + SHENYUAN_GIFT_AMOUNT);
    expect(mailDetail(data, 1, mail.id).mail?.state).toBe(2);
  });
});
