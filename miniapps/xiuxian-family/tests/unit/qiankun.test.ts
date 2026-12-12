/**
 * 乾坤宝箱单测（P2-C）：固定种子、状态机四阶段、renderToString 冒烟、两处突变验证。
 * 突变验证 = 改动一个上游输入（配置表 right / teXing.cd），断言行为随之改变，
 * 证明实现真的读表读字段而非硬编码常量。
 */
import { describe, it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { createElement } from "react";
import { createSeededRandom } from "../../src/core/random.js";
import { defaultGameConfig, type GameConfig } from "../../src/core/configRuntime.js";
import type { SaveData } from "../../src/core/types.js";
import {
  QIANKUN_UNLOCK_MONTHS, answerQiankun, ensureQiankun, openQiankun,
  qiankunAnswerRow, qiankunCooldownSeconds, qiankunStatus, type QiankunDeps,
} from "../../src/core/qiankun.js";
import { windows } from "../../src/ui/windows/qiankun.registry.js";
import { newSave, seqRandom } from "./fixture-helpers.js";

function depsOf(seq?: number[]): QiankunDeps {
  return { config: defaultGameConfig, rng: seq ? seqRandom(seq) : createSeededRandom(20261213) };
}
function readyData(months = QIANKUN_UNLOCK_MONTHS): SaveData {
  const d = newSave();
  d.base.year = Math.floor(months / 12) + 1;
  d.base.month = ((months - 1) % 12) + 1;
  return d;
}
function ctxOf(data: SaveData) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: undefined,
    refresh: () => undefined,
  };
}

describe("ensureQiankun：老档缺字段补齐（不新增分键）", () => {
  it("清空 teXing 后补齐全部字段默认值，且幂等不覆盖已有值", () => {
    const d = newSave();
    (d.teXing as unknown as Record<string, unknown>) = {};
    ensureQiankun(d);
    expect(d.teXing).toMatchObject({
      open: 0, yuefen: 91, state: 0, count: 0, cd1: 300, cd: 7200,
      time: 0, endTime: 0, award: "", state2: 0, id: 0, openComment: 0,
    });
    d.teXing.state = 1;
    ensureQiankun(d);
    expect(d.teXing.state).toBe(1); // 幂等
  });
});

describe("qiankunStatus：四阶段", () => {
  it("未到 91 月 locked 且报剩余月数", () => {
    const d = readyData(90);
    const s = qiankunStatus(d, 90, 0);
    expect(s.unlocked).toBe(false);
    expect(s.phase).toBe("locked");
    expect(s.remainMonths).toBe(1);
  });
  it("到月且 state=0 ready；发题后 question", () => {
    const d = readyData(91);
    expect(qiankunStatus(d, 91, 0).phase).toBe("ready");
    d.teXing.state = 1;
    expect(qiankunStatus(d, 91, 0).phase).toBe("question");
  });
  it("领奖后 state=2 且未到 endTime 为 cooling，过点为 ready", () => {
    const d = readyData(91);
    d.teXing.state = 2;
    d.teXing.endTime = 5000;
    const c = qiankunStatus(d, 91, 1000);
    expect(c.phase).toBe("cooling");
    expect(c.cooldownRemainMs).toBe(4000);
    expect(qiankunStatus(d, 91, 5000).phase).toBe("ready");
    expect(qiankunCooldownSeconds(d, 1000)).toBe(4);
  });
});

describe("openQiankun：解锁/冷却/幂等", () => {
  it("锁定与冷却均拒绝开箱", () => {
    const locked = readyData(90);
    expect(openQiankun(locked, depsOf([0]), 90, 1000).ok).toBe(false);
    expect(locked.teXing.state).toBe(0);
    const cool = readyData(91);
    cool.teXing.state = 2;
    cool.teXing.endTime = 9000;
    expect(openQiankun(cool, depsOf([0]), 91, 1000).ok).toBe(false);
    expect(cool.teXing.state).toBe(2);
  });
  it("到月开箱：随机题 id 写入、state=1、记录 time；重复开箱幂等不改数据", () => {
    const d = readyData(91);
    const r1 = openQiankun(d, depsOf([0]), 91, 12345); // randInt(0,4)=0 → 第一行 id=1
    expect(r1.ok).toBe(true);
    expect(d.teXing.id).toBe(1);
    expect(d.teXing.state).toBe(1);
    expect(d.teXing.open).toBe(1);
    expect(d.teXing.time).toBe(12345);
    const snap = JSON.stringify(d.teXing);
    const r2 = openQiankun(d, depsOf([1]), 91, 99999); // 若重新掷会得到别的题
    expect(r2.ok).toBe(false);
    expect(JSON.stringify(d.teXing)).toBe(snap); // 幂等：状态与题 id 不变
  });
  it("seqRandom 掷到末行时题 id=5（题目来自 lz_dati 行，非硬编码 1）", () => {
    const d = readyData(91);
    openQiankun(d, depsOf([1]), 91, 0); // round(1*4)=4 → 第五行 id=5
    expect(d.teXing.id).toBe(5);
    expect(qiankunAnswerRow(d, depsOf())?.id).toBe(5);
  });
});

describe("answerQiankun：答对发奖 / 答错可重选", () => {
  it("未发题时答题被拒", () => {
    const d = readyData(91);
    const r = answerQiankun(d, depsOf([0]), 1);
    expect(r.ok).toBe(false);
    expect(r.correct).toBe(false);
  });
  it("答错：只提示、不改数据、可重选（原文 WPinlun1 口径）", () => {
    const d = readyData(91);
    const deps = depsOf([0, 0]); // 开箱掷题
    openQiankun(d, deps, 91, 1000); // id=1，right=2
    const snap = JSON.stringify(d.teXing);
    const gold = d.base.gold, diamond = d.base.diamond;
    const wrong = answerQiankun(d, depsOf([0]), 1); // 选1 = 错
    expect(wrong.correct).toBe(false);
    expect(wrong.text).toContain("选择不对");
    expect(JSON.stringify(d.teXing)).toBe(snap); // 题仍在，可重选
    expect(d.base.gold).toBe(gold);
    expect(d.base.diamond).toBe(diamond);
  });
  it("答对：按档发奖 + count=4/state=2/endTime=time+cd*1000/award/state2=1/id=0", () => {
    const d = readyData(91);
    openQiankun(d, depsOf([0]), 91, 1000); // id=1 right=2 time=1000
    const g0 = d.base.gold, dia0 = d.base.diamond;
    const res = answerQiankun(d, depsOf([0]), 2); // 掷档 round(0*9999+1)=1 → 档3 "1,5000,2,100"
    expect(res.ok).toBe(true);
    expect(res.correct).toBe(true);
    expect(d.base.gold).toBe(g0 + 5000);
    expect(d.base.diamond).toBe(dia0 + 100);
    expect(d.teXing.count).toBe(4);
    expect(d.teXing.state).toBe(2);
    expect(d.teXing.endTime).toBe(1000 + 7200 * 1000);
    expect(d.teXing.award).toBe("1,5000,2,100");
    expect(d.teXing.state2).toBe(1);
    expect(d.teXing.id).toBe(0);
    expect(res.awardText).toContain("灵石×5000");
  });
  it("奖品三档均落在原文硬编码表内（1/1000与20、2/2500与50、3/5000与100）", () => {
    const cases = [
      { roll: 0.5, gold: 1000, diamond: 20, award: "1,1000,2,20" },   // 5001 → 档1
      { roll: 0.05, gold: 2500, diamond: 50, award: "1,2500,2,50" },  // 501 → 档2
      { roll: 0, gold: 5000, diamond: 100, award: "1,5000,2,100" },   // 1 → 档3
    ];
    for (const c of cases) {
      const d = readyData(91);
      openQiankun(d, depsOf([0]), 91, 0);
      const g0 = d.base.gold, dia0 = d.base.diamond;
      answerQiankun(d, depsOf([c.roll]), 2);
      expect(d.base.gold).toBe(g0 + c.gold);
      expect(d.base.diamond).toBe(dia0 + c.diamond);
      expect(d.teXing.award).toBe(c.award);
    }
  });
  it("确定性：同种子同档同开箱同答题 → 相同结果（不读墙钟、不读 Math.random）", () => {
    const run = () => {
      const d = readyData(91);
      const deps = depsOf([0.2, 0.7]);
      openQiankun(d, deps, 91, 5000);
      answerQiankun(d, depsOf([0.05]), 2);
      return JSON.stringify(d.teXing);
    };
    expect(run()).toBe(run());
  });
});

// ============ 突变验证：改一个上游输入，断言行为随之改变 ============
describe("突变验证 A：改 lz_dati 的 right，答对判定随表变化", () => {
  it("把题 1 的 right 从 2 突变为 1 → 原错项变对项、原对项变错项", () => {
    const rows = (defaultGameConfig.rows("lz_dati") as unknown as Array<Record<string, unknown>>).map((r) => ({ ...r }));
    const mutated = rows.map((r) => r.id === 1 ? { ...r, right: 1 } : r);
    const byId = new Map(mutated.map((r) => [Number(r.id), r]));
    const stubConfig = {
      row: ((_t: string, id: number) => byId.get(id)) as never,
      rows: ((_t: string) => mutated) as never,
      where: (() => []) as never,
      group: (() => []) as never,
      groupRow: (() => undefined) as never,
      tableNames: () => ["lz_dati"],
      hasFullBaseline: () => false,
    } as unknown as GameConfig;
    const d = readyData(91);
    openQiankun(d, depsOf([0]), 91, 0); // 题 1
    expect(qiankunAnswerRow(d, { config: stubConfig, rng: createSeededRandom(1) })?.right).toBe(1);
    // 突变后 pick=1 应正确，pick=2 应错误 —— 证明对表读 right，而非硬编码 right=2
    expect(answerQiankun(d, { config: stubConfig, rng: createSeededRandom(1) }, 1).correct).toBe(true);
    const d2 = readyData(91);
    openQiankun(d2, depsOf([0]), 91, 0);
    expect(answerQiankun(d2, { config: stubConfig, rng: createSeededRandom(1) }, 2).correct).toBe(false);
  });
});

describe("突变验证 B：改 teXing.cd，冷却 endTime 步长随字段变化", () => {
  it("cd=7200 → +7200s；突变为 cd=10 → +10s（证明读字段而非硬编码 7200）", () => {
    const a = readyData(91);
    openQiankun(a, depsOf([0]), 91, 1000);
    answerQiankun(a, depsOf([0]), 2);
    expect(a.teXing.endTime).toBe(1000 + 7200 * 1000);

    const b = readyData(91);
    b.teXing.cd = 10;
    openQiankun(b, depsOf([0]), 91, 1000);
    answerQiankun(b, depsOf([0]), 2);
    expect(b.teXing.endTime).toBe(1000 + 10 * 1000);
  });
});

describe("window：registry 形状与四阶段 renderToString 冒烟", () => {
  it("id/title/entry/layer/modal 契约；entry 无 openId", () => {
    expect(windows).toHaveLength(1);
    const w = windows[0]!;
    expect(w.id).toBe("qiankun.panel");
    expect(w.title).toBe("乾坤宝箱");
    expect(w.layer).toBe("window");
    expect(w.modal).toBe(true);
    // 集成补登（P2-C）：乾坤宝箱的 91 月门槛改用功能栏 minMonths 表达（lz_open 无此行），
    // 入口仍在「系统」组；openId 保持不填。
    expect(w.entry).toEqual({ group: "系统", label: "乾坤宝箱", order: 14, minMonths: 91 });
    expect(w.entry?.openId).toBeUndefined();
  });
  it("四阶段均 renderToString 不抛错，且展示关键字与禁用原因", () => {
    // React renderToString 在文本插值处插入 <!-- --> 标记，断言前剔除。
    const plain = (s: string) => s.replace(/<!-- -->/g, "");
    const render = (d: SaveData) => plain(renderToString(createElement(() => windows[0]!.render(ctxOf(d) as never))));
    const locked = render(readyData(90));
    expect(locked).toContain("乾坤宝箱");
    expect(locked).toContain("还差 1 个月");
    const ready = render(readyData(91));
    expect(ready).toContain("开启宝箱");
    expect(ready).toContain("谜题待解");

    const q = readyData(91);
    openQiankun(q, depsOf([0]), 91, 0);
    const question = render(q);
    expect(question).toContain("在游戏中");
    expect(question).toContain("灵胎孕育"); // respond2 of id=1

    const cooling = readyData(91);
    cooling.teXing.state = 2;
    cooling.teXing.endTime = 7_200_000;
    cooling.teXing.award = "1,1000,2,20";
    const coolHtml = render(cooling);
    expect(coolHtml).toContain("冷却");
    expect(coolHtml).toContain("灵石×1000");
    // 不可用按钮带禁用与原因
    expect(coolHtml).toContain("disabled");
    expect(coolHtml).toContain("刷新状态");
  });
});
