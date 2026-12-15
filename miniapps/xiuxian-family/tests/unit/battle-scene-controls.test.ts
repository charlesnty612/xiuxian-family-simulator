// @vitest-environment jsdom
/**
 * R7 M2-1 交互回归（jsdom 真挂载）：
 * - 1× 每 700ms 推进一手，播报条/连击/会心印章随帧出现；
 * - 2× 每 200ms 推进一手；
 * - 跳过把游标推到 total 并触发 onSettle 恰一次，后续计时器与重复点击都不会再结算；
 * - 自然播完不越过闸门（BattleScene 只由 skip 调 onSettle，父级 finish gate 仍唯一）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import type { BattleActionLog, BattleRunResult, BattleUnitView } from "../../src/core/battleFlow.js";
import { BattleScene, type SceneRow } from "../../src/ui/battle/BattleScene.js";

vi.mock("../../src/ui/audio/index.js", () => ({ playSfx: vi.fn() }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROLE_ID = 1;
const ENEMY_ID = 1000;

function actLog(action: number, over: Partial<BattleActionLog> = {}): BattleActionLog {
  return {
    action,
    attackerId: ROLE_ID,
    attackerSide: "role",
    attackerName: "家族甲",
    defenderId: ENEMY_ID,
    defenderName: "青狼",
    attackerPos: 4,
    defenderPos: 1,
    segments: { 101: -40 },
    totalToDefender: -40,
    healToAttacker: 0,
    reflectToAttacker: 0,
    attackerHp: 1000,
    attackerHpMax: 1000,
    defenderHp: 960,
    defenderHpMax: 1000,
    died: [],
    ...over,
  };
}

const UNITS: BattleUnitView[] = [
  { id: ROLE_ID, side: "role", name: "家族甲", pos: 4, hp: 1000, hpMax: 1000, att: 100, def: 10, speed: 10, dead: false },
  { id: ENEMY_ID, side: "enemy", name: "青狼", pos: 1, hp: 0, hpMax: 1000, att: 100, def: 10, speed: 10, dead: true },
];

const RESULT: BattleRunResult = {
  winner: "role",
  rounds: 3,
  dieList: [ENEMY_ID],
  deadEnemyIndexes: [0],
  deadRoleIds: [],
  log: [
    actLog(1, { defenderHp: 960 }),
    actLog(2, { segments: { 105: -80 }, totalToDefender: -80, defenderHp: 880 }),
    actLog(3, { segments: { 101: -880 }, totalToDefender: -880, defenderHp: 0, died: [ENEMY_ID] }),
  ],
  units: UNITS,
};

const ROWS: SceneRow[] = [
  { id: ROLE_ID, side: "role", name: "家族甲", pos: 4, hp: 1000, hpMax: 1000, dead: false },
  { id: ENEMY_ID, side: "enemy", name: "青狼", pos: 1, hp: 0, hpMax: 1000, dead: true },
];

function Harness(props: { onSettle: () => void }): ReactElement {
  const [cursor, setCursor] = useState(0);
  return createElement(BattleScene, {
    result: RESULT,
    rows: ROWS,
    cursor,
    playing: true,
    bannerText: "我方胜 · 共 3 次出手",
    onCursorChange: setCursor,
    onSettle: props.onSettle,
  });
}

function mount(onSettle: () => void): { host: HTMLElement; root: ReturnType<typeof createRoot> } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(createElement(Harness, { onSettle }));
  });
  return { host, root };
}

function tick(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function click(host: HTMLElement, testId: string): void {
  const btn = host.querySelector('[data-testid="' + testId + '"]') as HTMLButtonElement | null;
  expect(btn, testId).not.toBeNull();
  act(() => {
    btn!.click();
  });
}

describe("BattleScene 逐手播报与跳过（R7）", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("1× 700ms/手：播报条、连击 ×2、会心印章与击败印章依次出现", () => {
    const onSettle = vi.fn();
    const { host, root } = mount(onSettle);
    try {
      expect(host.querySelector('[data-testid="battle-ticker"]')).toBeNull();
      tick(700);
      expect(host.querySelector('[data-testid="battle-ticker"]')?.textContent).toContain("家族甲 → 青狼 -40");
      expect(host.querySelector('[data-testid="battle-combo"]')).toBeNull();
      tick(700);
      expect(host.querySelector('[data-testid="battle-ticker"]')?.textContent).toContain("家族甲 → 青狼 -80");
      expect(host.querySelector('[data-testid="battle-combo"]')?.textContent).toBe("连击 ×2");
      expect(host.querySelector('[data-testid="battle-crit-stamp"]')?.textContent).toBe("会心");
      expect(host.querySelector('[data-testid="battle-defeat-stamp"]')).toBeNull();
      expect(onSettle).not.toHaveBeenCalled();

      tick(700);
      expect(host.querySelector('[data-testid="battle-ticker"]')?.textContent).toContain("家族甲 → 青狼 -880");
      expect(host.querySelector('[data-testid="battle-combo"]')?.textContent).toBe("连击 ×3");
      expect(host.querySelector('[data-testid="battle-defeat-stamp"]')?.textContent).toBe("击败 青狼");
      expect(host.querySelector('[data-testid="battle-banner"]')?.textContent).toBe("我方胜 · 共 3 次出手");
      expect(host.querySelector('[data-testid="battle-scene"]')?.getAttribute("data-phase")).toBe("done");
      // 自然播完不越过 BattleScene 的一次性闸门（父级 finish gate 仍唯一）
      expect(onSettle).not.toHaveBeenCalled();
      expect((host.querySelector('[data-testid="battle-skip"]') as HTMLButtonElement).disabled).toBe(true);
    } finally {
      act(() => root.unmount());
    }
  });

  it("2× 每 200ms 推进一手", () => {
    const { host, root } = mount(vi.fn());
    try {
      click(host, "battle-speed");
      tick(200);
      expect(host.querySelector('[data-testid="battle-ticker"]')?.textContent).toContain("-40");
      tick(200);
      expect(host.querySelector('[data-testid="battle-combo"]')?.textContent).toBe("连击 ×2");
      tick(200);
      expect(host.querySelector('[data-testid="battle-defeat-stamp"]')?.textContent).toBe("击败 青狼");
    } finally {
      act(() => root.unmount());
    }
  });

  it("跳过：游标到 total、onSettle 恰一次，重复点击与后续计时器不再触发", () => {
    const onSettle = vi.fn();
    const { host, root } = mount(onSettle);
    try {
      tick(700);
      expect(host.querySelector('[data-testid="battle-round"]')?.textContent).toBe("第 1 / 3 手");
      const skip = host.querySelector('[data-testid="battle-skip"]') as HTMLButtonElement;
      act(() => {
        skip.click();
        skip.click();
      });
      expect(onSettle).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[data-testid="battle-round"]')?.textContent).toBe("第 3 / 3 手");
      expect(host.querySelector('[data-testid="battle-defeat-stamp"]')?.textContent).toBe("击败 青狼");
      expect(host.querySelector('[data-testid="battle-banner"]')).not.toBeNull();
      tick(5000);
      expect(onSettle).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[data-testid="battle-round"]')?.textContent).toBe("第 3 / 3 手");
      // 跳过不改帧数据：终帧仍是同一份 log 的末手
      expect(host.querySelectorAll('[data-testid="battle-log"] li')).toHaveLength(3);
    } finally {
      act(() => root.unmount());
    }
  });
});
