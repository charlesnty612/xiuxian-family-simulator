// @vitest-environment jsdom
/**
 * 签到窗「七日周历条 + 当日详情卡」（第 27 批）：
 * 周历 7 个日格可点选、默认落在可领日；详情只渲染选中日的奖励与两档按钮；
 * 领取/双倍走真实 core 写档 + ctx.refresh 触发宿主重渲染。
 */
import { describe, expect, it } from "vitest";
import { act, createElement, useReducer, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { qiandaoAwardText, qiandaoDays } from "../../src/core/qiandao.js";
import type { QiandaoDayState, QiandaoDeps } from "../../src/core/qiandao.js";
import type { SaveData } from "../../src/core/types.js";
import { QiandaoWindowView, type QiandaoWindowCtx } from "../../src/ui/windows/QiandaoWindow.js";
import { depsWith, newSave } from "./fixture-helpers.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DEPS = depsWith(20261213);

const STATE_TEXT: Record<QiandaoDayState, string> = {
  locked: "未开始",
  claimable: "可领取",
  double: "基础已领 · 可领双倍",
  done: "已领取（双倍）",
};

/** 宿主：ctx.data 指向真实存档，ctx.mutate 就地改档，ctx.refresh 触发 React 重渲染。 */
function Harness(props: { data: SaveData; deps: QiandaoDeps }): ReactElement {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const ctx: QiandaoWindowCtx = {
    data: props.data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: null,
    refresh: () => bump(),
  };
  return createElement(QiandaoWindowView, { ctx, deps: props.deps });
}

interface View {
  host: HTMLElement;
  root: ReturnType<typeof createRoot>;
}

function render(data: SaveData, deps: QiandaoDeps = DEPS): View {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(createElement(Harness, { data, deps }));
  });
  return { host, root };
}

function cleanup(view: View): void {
  act(() => view.root.unmount());
  view.host.remove();
}

const el = (host: HTMLElement, testId: string): HTMLElement | null =>
  host.querySelector('[data-testid="' + testId + '"]');

const dayButtons = (host: HTMLElement): HTMLButtonElement[] =>
  Array.from(host.querySelectorAll('[data-testid^="qiandao-day-"]')) as HTMLButtonElement[];

const pressedDays = (host: HTMLElement): string[] =>
  dayButtons(host)
    .filter((b) => b.getAttribute("aria-pressed") === "true")
    .map((b) => b.getAttribute("data-testid") ?? "");

const click = (host: HTMLElement, testId: string): void => {
  const node = el(host, testId) as HTMLButtonElement | null;
  expect(node, testId + " 存在").not.toBeNull();
  act(() => {
    node!.click();
  });
};

describe("签到窗：七日周历条 + 当日详情卡", () => {
  it("新档：7 个日格依次 claimable/locked×6，默认只选第 1 天，只渲染第 1 天详情", () => {
    const data = newSave();
    const view = render(data);
    try {
      const { host } = view;
      expect(el(host, "qiandao-week")).not.toBeNull();
      const buttons = dayButtons(host);
      expect(buttons).toHaveLength(7);
      expect(buttons.map((b) => b.getAttribute("data-testid"))).toEqual([
        "qiandao-day-1", "qiandao-day-2", "qiandao-day-3", "qiandao-day-4",
        "qiandao-day-5", "qiandao-day-6", "qiandao-day-7",
      ]);
      expect(buttons.map((b) => b.getAttribute("data-state"))).toEqual([
        "claimable", "locked", "locked", "locked", "locked", "locked", "locked",
      ]);

      expect(pressedDays(host)).toEqual(["qiandao-day-1"]);
      expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
      expect(buttons.slice(1).every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);

      const detail = el(host, "qiandao-detail-1");
      expect(detail).not.toBeNull();
      const day1 = qiandaoDays(data, DEPS)[0];
      const awardText = qiandaoAwardText(day1.award1, day1.award2);
      expect(awardText).toBe("仙晶 100、神源 50");
      expect(detail!.textContent).toContain(awardText);
      expect(detail!.getAttribute("data-state")).toBe("claimable");
      expect((detail!.querySelector(".wx-tag")?.textContent ?? "").trim()).toBe("可领取");

      expect(el(host, "qiandao-claim-1")).not.toBeNull();
      expect(el(host, "qiandao-double-1")).not.toBeNull();
      expect(el(host, "qiandao-claim-2")).toBeNull();
      expect(el(host, "qiandao-detail-2")).toBeNull();
      expect(host.innerHTML).toContain("可领取");
      expect(host.innerHTML).toContain("未开始");
    } finally {
      cleanup(view);
    }
  });

  it("点第 3 天：aria-pressed 迁移、详情切到第 3 天且两键带锁定原因；点回第 1 天恢复可用", () => {
    const data = newSave();
    const view = render(data);
    try {
      const { host } = view;
      click(host, "qiandao-day-3");
      expect(pressedDays(host)).toEqual(["qiandao-day-3"]);
      expect(el(host, "qiandao-day-1")!.getAttribute("aria-pressed")).toBe("false");
      expect(el(host, "qiandao-detail-3")).not.toBeNull();
      expect(el(host, "qiandao-detail-1")).toBeNull();
      expect(el(host, "qiandao-claim-1")).toBeNull();

      const claim3 = el(host, "qiandao-claim-3") as HTMLButtonElement;
      const double3 = el(host, "qiandao-double-3") as HTMLButtonElement;
      expect(claim3.disabled).toBe(true);
      expect(claim3.textContent).toContain("第 3 天尚未到达");
      expect(double3.disabled).toBe(true);
      expect(double3.textContent).toContain("第 3 天尚未到达");

      click(host, "qiandao-day-1");
      expect(pressedDays(host)).toEqual(["qiandao-day-1"]);
      expect(el(host, "qiandao-detail-1")).not.toBeNull();
      const claim1 = el(host, "qiandao-claim-1") as HTMLButtonElement;
      expect(claim1.disabled).toBe(false);
      expect(claim1.hasAttribute("disabled")).toBe(false);
      expect((el(host, "qiandao-double-1") as HTMLButtonElement).disabled).toBe(true);
    } finally {
      cleanup(view);
    }
  });

  it("领取→双倍：data-state、详情文案、禁用原因与播报随 ctx.refresh 更新", () => {
    const data = newSave();
    const view = render(data);
    try {
      const { host } = view;
      click(host, "qiandao-claim-1");
      expect(data.qiandaoInfo.award[1]).toBe(1);
      expect(data.qiandaoInfo.award2[1]).toBe(0);
      expect(el(host, "qiandao-day-1")!.getAttribute("data-state")).toBe("double");
      const detail = el(host, "qiandao-detail-1")!;
      expect(detail.getAttribute("data-state")).toBe("double");
      expect(detail.textContent).toContain("基础已领 · 可领双倍");
      const claim1 = el(host, "qiandao-claim-1") as HTMLButtonElement;
      expect(claim1.disabled).toBe(true);
      expect(claim1.textContent).toContain("第 1 天基础奖励已领取");
      expect((el(host, "qiandao-double-1") as HTMLButtonElement).disabled).toBe(false);
      expect(el(host, "qiandao-msg")).not.toBeNull();

      click(host, "qiandao-double-1");
      expect(data.qiandaoInfo.award[1]).toBe(1);
      expect(data.qiandaoInfo.award2[1]).toBe(1);
      const day1 = el(host, "qiandao-day-1")!;
      expect(day1.getAttribute("data-state")).toBe("done");
      expect((day1.querySelector(".wx-qiandao-day-mark")?.textContent ?? "").trim()).toBe("✓");
      const doneDetail = el(host, "qiandao-detail-1")!;
      expect(doneDetail.getAttribute("data-state")).toBe("done");
      expect((doneDetail.querySelector(".wx-tag")?.textContent ?? "").trim()).toBe("已领取（双倍）");
      expect((el(host, "qiandao-claim-1") as HTMLButtonElement).disabled).toBe(true);
      expect((el(host, "qiandao-double-1") as HTMLButtonElement).disabled).toBe(true);
      const msg = el(host, "qiandao-msg");
      expect(msg).not.toBeNull();
      expect(msg!.textContent).toContain("双倍礼已入账");
      expect(pressedDays(host)).toEqual(["qiandao-day-1"]);
    } finally {
      cleanup(view);
    }
  });

  it("默认选中：dayy=3 且前两日 done，周历选中第 3 天并渲染第 3 天详情", () => {
    const data = newSave();
    data.qiandaoInfo.dayy = 3;
    data.qiandaoInfo.award = [0, 1, 1, 0, 0, 0, 0, 0];
    data.qiandaoInfo.award2 = [0, 1, 1, 0, 0, 0, 0, 0];
    expect(qiandaoDays(data, DEPS).map((d) => d.state)).toEqual([
      "done", "done", "claimable", "locked", "locked", "locked", "locked",
    ]);
    const view = render(data);
    try {
      const { host } = view;
      expect(pressedDays(host)).toEqual(["qiandao-day-3"]);
      expect(el(host, "qiandao-day-4")!.getAttribute("aria-pressed")).toBe("false");
      expect(el(host, "qiandao-detail-3")).not.toBeNull();
      expect(el(host, "qiandao-detail-1")).toBeNull();
      expect((el(host, "qiandao-claim-3") as HTMLButtonElement).disabled).toBe(false);
      expect(el(host, "qiandao-day-1")!.getAttribute("data-state")).toBe("done");
      expect(el(host, "qiandao-day-2")!.getAttribute("data-state")).toBe("done");
    } finally {
      cleanup(view);
    }
  });

  it("七个日格 aria-label 以「第 N 天：」开头并与各自状态文案一致", () => {
    const data = newSave();
    data.qiandaoInfo.dayy = 3;
    data.qiandaoInfo.award = [0, 1, 1, 0, 0, 0, 0, 0];
    data.qiandaoInfo.award2 = [0, 0, 1, 0, 0, 0, 0, 0];
    const days = qiandaoDays(data, DEPS);
    expect(days.map((d) => d.state)).toEqual([
      "double", "done", "claimable", "locked", "locked", "locked", "locked",
    ]);
    const view = render(data);
    try {
      const { host } = view;
      expect(dayButtons(host)).toHaveLength(7);
      for (const d of days) {
        const label = el(host, "qiandao-day-" + d.day)!.getAttribute("aria-label") ?? "";
        expect(label.startsWith("第 " + d.day + " 天：")).toBe(true);
        expect(label).toContain(STATE_TEXT[d.state]);
        expect(label).toContain("点开看当天奖励");
      }
      expect(el(host, "qiandao-day-1")!.getAttribute("aria-label")).toBe(
        "第 1 天：基础已领 · 可领双倍；点开看当天奖励",
      );
      expect(el(host, "qiandao-day-2")!.getAttribute("aria-label")).toBe(
        "第 2 天：已领取（双倍）；点开看当天奖励",
      );
      expect(el(host, "qiandao-day-4")!.getAttribute("aria-label")).toBe(
        "第 4 天：未开始；点开看当天奖励",
      );
    } finally {
      cleanup(view);
    }
  });
});
