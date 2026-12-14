/**
 * 帮助可达性 + 文案对齐回归（V2.3 体验打磨）：
 * - 设置窗有「查看玩法说明」入口（settings-open-help）；
 * - HelpWindow 文案与当前版本一致（五阶段家族目标 / 100 年传承 / 手操战斗 / 五域导航 / 存档备份），
 *   且不含过时说法（旧导航分组、关窗才继续时间）；
 * - 窗口级「?」帮助覆盖新增/改动窗口（shell.ending / shell.settings / lilian / gongfa / totem）。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HelpWindow } from "../../src/ui/windows/HelpWindow.js";
import { SettingsWindow } from "../../src/ui/windows/SettingsWindow.js";
import { windowHelpFor } from "../../src/ui/shell/windowHelp.js";
import { QiankunWindow } from "../../src/ui/windows/QiankunWindow.js";
import { LEGACY_END_YEAR } from "../../src/core/endings.js";
import { newSave } from "./fixture-helpers.js";

function ctxOf(data: ReturnType<typeof newSave>, opened: string[] = []) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => {},
    open: (id: string) => { opened.push(id); },
    payload: undefined,
    refresh: () => {},
  };
}

describe("帮助窗文案对齐当前版本", () => {
  const html = renderToStaticMarkup(createElement(HelpWindow, { ctx: ctxOf(newSave()) }));

  it("包含开局与五阶段家族目标、百年传承门槛", () => {
    expect(html).toContain("开局与家族目标");
    expect(html).toContain("立族安家");
    expect(html).toContain("开枝散叶");
    expect(html).toContain("一方望族");
    expect(html).toContain("百年世家");
    expect((html.match(new RegExp("立族满 " + LEGACY_END_YEAR + " 年", "g")) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("包含手操战斗指引、五域导航与存档备份", () => {
    expect(html).toContain("手操");
    expect(html).toContain("结束战斗，结算战果");
    expect(html).toContain("五域");
    expect(html).toContain("产业（产业、炼丹、炼器、制符）");
    expect(html).toContain("宝库（宝物、库房、资源明细、乾坤宝箱）");
    expect(html).toContain("外界（对手家族、历练、武比、祖地）");
    expect(html).toContain("存档备份");
    expect(html).toContain("xxsj-save");
  });

  it("不再出现过时说法（旧导航分组 / 关窗才恢复时间）", () => {
    expect(html).not.toContain("修炼、经营、对外、装备、成员与系统");
    expect(html).not.toContain("关掉最后一个窗口后继续");
  });
});

describe("设置窗帮助入口", () => {
  it("设置窗渲染「查看玩法说明」按钮（settings-open-help）", () => {
    const html = renderToStaticMarkup(createElement(SettingsWindow, { ctx: ctxOf(newSave()) }));
    expect(html).toContain('data-testid="settings-open-help"');
    expect(html).toContain("查看玩法说明");
  });
});

describe("窗口级「?」帮助条目", () => {
  it("新窗口与改动窗口都有条目，且待办帮助提到产业空岗与家族目标", () => {
    for (const id of ["shell.ending", "shell.settings", "lilian.panel", "cultivation.gongfa", "economy.totem", "shell.todo"]) {
      expect(windowHelpFor(id).length, id).toBeGreaterThan(0);
    }
    const todo = windowHelpFor("shell.todo").join("\n");
    expect(todo).toContain("产业空岗");
    expect(todo).toContain("家族目标");
    const ending = windowHelpFor("shell.ending").join("\n");
    expect(ending).toContain("100 年");
    expect(ending).toContain("灭族");
  });
});

describe("乾坤宝箱：常驻规则收进 `?` 帮助，正文不再平铺", () => {
  it("正文保留宝箱与最近奖品，但不含常驻规则句；帮助条目承载规则口径", () => {
    const html = renderToStaticMarkup(createElement(QiankunWindow, { ctx: ctxOf(newSave()) }));
    expect(html).toContain('data-testid="qiankun-panel"');
    expect(html).toContain('data-testid="qiankun-award"');
    expect(html).not.toContain("答错可重新选择");
    expect(html).not.toContain("每轮奖励后有");
    const help = windowHelpFor("qiankun.panel").join("");
    expect(help).toContain("答错可重新选择，不消耗次数");
    expect(help).toContain("7200 秒冷却");
    expect(help).toContain("刷新状态");
  });
});
