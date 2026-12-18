import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import { getRole1 } from "../../src/core/settlement.js";
import type { WindowContext } from "../../src/ui/shell/types.js";
import { TodoWindow } from "../../src/ui/windows/TodoWindow.js";
import { runTodoUpgrade, type TodoDeps } from "../../src/ui/shell/todoActions.js";
import { addMember, newSave } from "./fixture-helpers.js";

const cfg = defaultGameConfig;
const mkDeps = (): TodoDeps => ({ config: cfg, rng: createSeededRandom(20261213) });

function ctxOf(data: ReturnType<typeof newSave>): WindowContext {
  return {
    data,
    mutate: (fn) => fn(),
    close: () => {},
    open: () => {},
    payload: undefined,
    refresh: () => {},
  };
}

function needShenyuanOf(table: string, id: number): number {
  const row = cfg.row(table, id) as unknown as { need?: unknown } | undefined;
  const parts = String(row?.need ?? "").split("|").map((s) => parseInt(s, 10));
  return parts[0] === 4 && Number.isFinite(parts[1]) ? parts[1] : 0;
}

describe("其余待办一键升级：三师（可选神源付费连晋）", () => {
  it("不勾选使用神源：三人只免费各升一阶，神源不动", () => {
    const data = newSave();
    const dan = addMember(data, { xing: "丹", ming: "一", jinjie: 0, liandan: 1, lianqi: 0, zhifu: 0 });
    const qi = addMember(data, { xing: "器", ming: "二", jinjie: 0, lianqi: 1, liandan: 0, zhifu: 0 });
    const fu = addMember(data, { xing: "符", ming: "三", jinjie: 0, zhifu: 1, liandan: 0, lianqi: 0 });
    data.base.shenyuan = 1000;
    const res = runTodoUpgrade(data, mkDeps(), "promote", { useShenyuan: false });
    expect(res.ok).toBe(true);
    expect(res.done).toBe(3);
    expect(getRole1(data, dan)!.liandan).toBe(2);
    expect(getRole1(data, qi)!.lianqi).toBe(2);
    expect(getRole1(data, fu)!.zhifu).toBe(2);
    expect(data.base.shenyuan).toBe(1000);
  });

  it("勾选使用神源：丹师/炼器师付费连晋两阶并扣神源；符师免费一阶不白花神源", () => {
    const data = newSave();
    const dan = addMember(data, { xing: "丹", ming: "一", jinjie: 0, liandan: 1, lianqi: 0, zhifu: 0 });
    const qi = addMember(data, { xing: "器", ming: "二", jinjie: 0, lianqi: 1, liandan: 0, zhifu: 0 });
    const fu = addMember(data, { xing: "符", ming: "三", jinjie: 0, zhifu: 1, liandan: 0, lianqi: 0 });
    data.base.shenyuan = 1000;
    const res = runTodoUpgrade(data, mkDeps(), "promote", { useShenyuan: true });
    expect(res.ok).toBe(true);
    expect(res.done).toBe(3);
    expect(getRole1(data, dan)!.liandan).toBe(3);
    expect(getRole1(data, qi)!.lianqi).toBe(3);
    expect(getRole1(data, fu)!.zhifu).toBe(2);
    const spent = needShenyuanOf("lz_alchemist", 1) + needShenyuanOf("lz_refiner", 1);
    expect(spent).toBeGreaterThan(0);
    expect(data.base.shenyuan).toBe(1000 - spent);
    expect(res.text).toContain("消耗神源 " + spent);
  });
});

describe("其余待办一键升级：设施（地脉灵石 / 灵纹神源 / 大阵宝玉）", () => {
  function richFacility() {
    const data = newSave();
    data.base.year = 200;
    data.base.gold = 1e9;
    data.base.diamond = 1e9;
    data.base.shenyuan = 100000;
    data.dazhenInfo.num = 1e9;
    return data;
  }

  it("不勾选使用神源：升地脉与大阵并跳过灵纹；勾选后才消耗神源升灵纹", () => {
    const a = richFacility();
    const noShen = runTodoUpgrade(a, mkDeps(), "facility", { useShenyuan: false });
    expect(noShen.ok).toBe(true);
    expect(a.diMaiInfo.id).toBe(2);
    expect(a.diMaiInfo.lwid).toBe(0);
    expect(a.base.shenyuan).toBe(100000);
    expect(a.dazhenInfo.lvArr[0]).toBeGreaterThan(0);
    expect(noShen.details.some((d) => d.includes("未执行") && d.includes("灵纹"))).toBe(true);

    const b = richFacility();
    const withShen = runTodoUpgrade(b, mkDeps(), "facility", { useShenyuan: true });
    expect(withShen.ok).toBe(true);
    expect(b.diMaiInfo.id).toBe(2);
    expect(b.diMaiInfo.lwid).toBeGreaterThan(0);
    expect(b.base.shenyuan).toBeLessThan(100000);
    expect(withShen.done).toBeGreaterThan(noShen.done);
  });

  it("地脉灵石不足：即使勾选使用神源，待办也不替它补差升级（资源与地脉不动）", () => {
    const make = () => {
      const data = newSave();
      data.base.year = 8; // 只解锁地脉
      data.base.gold = 0;
      data.base.diamond = 0;
      data.base.shenyuan = 1000;
      return data;
    };
    const a = make();
    const denied = runTodoUpgrade(a, mkDeps(), "facility", { useShenyuan: false });
    expect(denied.ok).toBe(false);
    expect(a.diMaiInfo.id).toBe(1);
    expect(a.base.gold).toBe(0);
    expect(a.base.shenyuan).toBe(1000);

    const b = make();
    const stillDenied = runTodoUpgrade(b, mkDeps(), "facility", { useShenyuan: true });
    expect(stillDenied.ok).toBe(false);
    expect(stillDenied.text).not.toContain("地脉");
    expect(b.diMaiInfo.id).toBe(1);
    expect(b.base.gold).toBe(0);
    expect(b.base.shenyuan).toBe(1000);
  });
});

describe("其余待办一键升级：功法", () => {
  it("按推演点扣费升级第一门可升功法；推演点不足时失败且不改档", () => {
    const gong = cfg.rows("lz_gong").find((r) => {
      const id = Number((r as { id?: unknown }).id);
      return Number((r as { guard_id?: unknown }).guard_id) === 0 && cfg.group("lz_gong_up", id, "gong_id").length >= 2;
    });
    expect(gong).toBeDefined();
    const id = Number((gong as { id?: unknown }).id);
    const data = newSave();
    data.base.tuiyan = 100000;
    data.gfInfo.objs[String(id)] = { id, lv: 1, num: [] };
    const res = runTodoUpgrade(data, mkDeps(), "gongfa", { useShenyuan: false });
    expect(res.ok).toBe(true);
    expect(res.done).toBe(1);
    expect(data.gfInfo.objs[String(id)].lv).toBe(2);
    expect(data.base.tuiyan).toBeLessThan(100000);

    const poor = newSave();
    poor.base.tuiyan = 0;
    poor.gfInfo.objs[String(id)] = { id, lv: 1, num: [] };
    const fail = runTodoUpgrade(poor, mkDeps(), "gongfa", { useShenyuan: false });
    expect(fail.ok).toBe(false);
    expect(fail.text).toContain("推演点不足");
    expect(poor.gfInfo.objs[String(id)].lv).toBe(1);
  });
});

describe("TodoWindow 其余待办：一键升级按钮与可选使用神源", () => {
  it("三师/设施/功法行都渲染一键升级与前往，并显示可选使用神源勾选", () => {
    const data = newSave();
    data.base.year = 200;
    data.base.gold = 1e9;
    data.base.diamond = 1e9;
    data.base.tuiyan = 1e9;
    data.base.shenyuan = 1e9;
    data.dazhenInfo.num = 1e9;
    addMember(data, { xing: "丹", ming: "一", jinjie: 0, liandan: 1, lianqi: 0, zhifu: 0 });
    const gong = cfg.rows("lz_gong").find((r) => {
      const id = Number((r as { id?: unknown }).id);
      return Number((r as { guard_id?: unknown }).guard_id) === 0 && cfg.group("lz_gong_up", id, "gong_id").length >= 2;
    });
    const gid = Number((gong as { id?: unknown }).id);
    data.gfInfo.objs[String(gid)] = { id: gid, lv: 1, num: [] };

    const html = renderToStaticMarkup(createElement(TodoWindow, { ctx: ctxOf(data) }));
    for (const key of ["promote", "facility", "gongfa"]) {
      expect(html).toContain('data-testid="todo-upgrade-' + key + '"');
      expect(html).toContain('data-testid="todo-goto-' + key + '"');
    }
    expect(html).toContain('data-testid="todo-use-shenyuan"');
    expect(html).toContain("可选使用神源");
    expect((html.match(/一键升级/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });
});
