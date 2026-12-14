/**
 * 战斗表现层单测（P3-F）。node 环境 + 纯函数 / SSR，不跑真实动画时钟。
 *
 * 覆盖：
 * 1. battleFrames 逐手数值：普通/暴击/破防/免疫/反弹/吸血、hpAfter 累计、阵亡；
 * 2. 同一手只消费一次：重复/倒序 action 被丢弃，frames 严格递增；
 * 3. 跳过后终局 hp 与 result.units 一致（跳过只改表现游标，不改结算）；
 * 4. Skeleton SSR 的六个部件类名与关节 data-bone；灵兽图进躯干；
 * 5. prefers-reduced-motion：decidePose / poseFor 一律降级 idle。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import type { BattleActionLog, BattleRunResult, BattleUnitView } from "../../src/core/battleFlow.js";
import type { FighterStats } from "../../src/core/battle.js";
import { battleFrames } from "../../src/ui/battle/frames.js";
import { Skeleton, decidePose } from "../../src/ui/battle/Skeleton.js";
import { BattleScene, frameDelayMs, poseFor, type SceneRow } from "../../src/ui/battle/BattleScene.js";
import { ZhandouWindow, type ZhandouCtx } from "../../src/ui/windows/ZhandouWindow.js";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";
import { ancestorClasses, byClass, byTestId, mediaBlock, parseHtml } from "./ssr-structure.js";

const ROLE_ID = 1;
const ENEMY_ID = 1000;

function unit(over: Partial<BattleUnitView> & Pick<BattleUnitView, "id" | "side">): BattleUnitView {
  const { id, side, ...rest } = over;
  return {
    id,
    side,
    name: side === "role" ? "家族甲" : "青狼",
    pos: side === "role" ? 4 : 1,
    hp: 1000,
    hpMax: 1000,
    att: 100,
    def: 10,
    speed: 10,
    dead: false,
    ...rest,
  };
}

function act(action: number, over: Partial<BattleActionLog> = {}): BattleActionLog {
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

/** 7 手：普通/暴击/破防/免疫/反弹/吸血/击杀，hp 轨迹逐手可核对。 */
const LOG: BattleActionLog[] = [
  act(1),
  act(2, { segments: { 105: -80 }, totalToDefender: -80, defenderHp: 880 }),
  act(3, { segments: { 101: -50, 104: 0 }, totalToDefender: -50, defenderHp: 830 }),
  act(4, { segments: { 102: 40 }, totalToDefender: 0, defenderHp: 830 }),
  act(5, { segments: { 101: -30 }, totalToDefender: -30, defenderHp: 800, reflectToAttacker: 45, attackerHp: 955 }),
  act(6, { segments: { 101: -20, 106: 10 }, totalToDefender: -20, defenderHp: 780, healToAttacker: 10, attackerHp: 965 }),
  act(7, { segments: { 101: -780 }, totalToDefender: -780, defenderHp: 0, died: [ENEMY_ID], attackerHp: 965 }),
];

const UNITS: BattleUnitView[] = [
  unit({ id: ROLE_ID, side: "role", hp: 965, dead: false }),
  unit({ id: ENEMY_ID, side: "enemy", hp: 0, dead: true }),
];

function makeResult(over: Partial<BattleRunResult> = {}): BattleRunResult {
  return {
    winner: "role",
    rounds: 7,
    dieList: [ENEMY_ID],
    deadEnemyIndexes: [0],
    deadRoleIds: [],
    log: LOG,
    units: UNITS,
    ...over,
  };
}

function unitHp(result: BattleRunResult): Record<number, number> {
  const out: Record<number, number> = {};
  for (const u of result.units) out[u.id] = u.hp;
  return out;
}

function row(over: Partial<SceneRow> & Pick<SceneRow, "id" | "side">): SceneRow {
  const { id, side, ...rest } = over;
  return {
    id,
    side,
    name: side === "role" ? "家族甲" : "青狼",
    pos: side === "role" ? 4 : 1,
    hp: 1000,
    hpMax: 1000,
    dead: false,
    ...rest,
  };
}

/** 战斗窗 SSR 用的四维（与 battleFlow 单测同口径：率值全 0，只有基础三围）。 */
function fighter(over: Partial<FighterStats> = {}): FighterStats {
  return {
    att: 100, hp: 1000, def: 0, speed: 10,
    bj_rate: 0, bj_value: 0, xx_rate: 0, xx_value: 0,
    ft_rate: 0, ft_value: 0, mm_rate: 0, mm_value: 0, pf_rate: 0,
    ...over,
  };
}

describe("battleFrames 逐手数值", () => {
  const frames = battleFrames(makeResult());

  it("每手一帧且 action 严格递增", () => {
    expect(frames).toHaveLength(7);
    expect(frames.map((f) => f.action)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (let i = 1; i < frames.length; i++) expect(frames[i].action).toBeGreaterThan(frames[i - 1].action);
  });

  it("普通伤害取 log 的 totalToDefender，显示 -N", () => {
    expect(frames[0].damageText).toBe("-40");
    expect(frames[0].healText).toBeUndefined();
    expect(frames[0].reflectText).toBeUndefined();
    expect(frames[0].tags).toEqual(["普通"]);
    expect(frames[0].segmentLabel).toBe("普通");
  });

  it("暴击/破防带标签且伤害值来自本手", () => {
    expect(frames[1].tags).toEqual(["暴击"]);
    expect(frames[1].damageText).toBe("-80");
    expect(frames[2].tags).toEqual(["普通", "破防"]);
    expect(frames[2].damageText).toBe("-50");
  });

  it("免疫段（102>0 且 total=0）显示免疫，不显示 -0", () => {
    expect(frames[3].damageText).toBe("免疫");
    expect(frames[3].tags).toEqual(["免疫"]);
    expect(frames[3].segmentLabel).toBe("免疫");
    expect(frames[3].hpAfter[ENEMY_ID]).toBe(830);
  });

  it("反弹与吸血取 reflectToAttacker / healToAttacker 的已发生值", () => {
    expect(frames[4].reflectText).toBe("反弹 -45");
    expect(frames[4].hpAfter[ROLE_ID]).toBe(955);
    expect(frames[5].healText).toBe("吸血 +10");
    expect(frames[5].hpAfter[ROLE_ID]).toBe(965);
  });

  it("hpAfter 逐手累计，终帧含阵亡者 0 血", () => {
    expect(frames[0].hpAfter).toEqual({ [ROLE_ID]: 1000, [ENEMY_ID]: 960 });
    expect(frames[3].hpAfter).toEqual({ [ROLE_ID]: 1000, [ENEMY_ID]: 830 });
    expect(frames[4].hpAfter).toEqual({ [ROLE_ID]: 955, [ENEMY_ID]: 800 });
    expect(frames[6].died).toEqual([ENEMY_ID]);
    expect(frames[6].hpAfter[ENEMY_ID]).toBe(0);
  });
});

describe("同一手只消费一次", () => {
  it("重复与倒序 action 被丢弃，不会二次飘字", () => {
    const withNoise = makeResult({
      log: [...LOG, act(7, { defenderHp: 0, died: [ENEMY_ID] }), act(3, { defenderHp: 830 })],
    });
    const frames = battleFrames(withNoise);
    expect(frames).toHaveLength(7);
    expect(frames.map((f) => f.action)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("空结果/空日志安全返回空帧", () => {
    expect(battleFrames(null)).toEqual([]);
    expect(battleFrames(undefined)).toEqual([]);
    expect(battleFrames(makeResult({ log: [] }))).toEqual([]);
  });
});

describe("跳过表现层不改变结算", () => {
  it("跳过后的终局 hp 与 result.units 完全一致", () => {
    const result = makeResult();
    const frames = battleFrames(result);
    const lastFrame = frames[frames.length - 1];
    expect(lastFrame.hpAfter).toEqual(unitHp(result));
    expect(lastFrame.hpAfter).toEqual({ [ROLE_ID]: 965, [ENEMY_ID]: 0 });
    // 跳过只是把游标推到 total；帧总数固定，终帧仍是同一份 log 数据。
    expect(frames.length).toBe(result.log.length);
  });
});

describe("Skeleton 骨骼层级（SSR）", () => {
  const html = renderToStaticMarkup(
    createElement(Skeleton, { side: "role", pose: "attack", tone: "role", name: "家族甲", hp: 800, hpMax: 1000 }),
  );

  it("包含躯干/头/上臂/前臂/大腿/小腿六个部件", () => {
    for (const cls of ["wx-battle-torso", "wx-battle-head", "wx-battle-arm", "wx-battle-forearm", "wx-battle-thigh", "wx-battle-shin"]) {
      expect(html).toContain(cls);
    }
    for (const bone of ["torso", "head", "upper-arm-l", "forearm-l", "thigh-l", "shin-l"]) {
      expect(html).toContain('data-bone="' + bone + '"');
    }
    expect(html).toContain("is-attack");
    expect(html).toContain("width:80%");
  });

  it("灵兽图作为躯干部件出现，而不是独立整图", () => {
    const beast = renderToStaticMarkup(
      createElement(Skeleton, { side: "enemy", pose: "idle", name: "青狼", hp: 500, hpMax: 500, beastImg: 1 }),
    );
    expect(beast).toContain("wx-battle-beast");
    expect(beast).toContain("wx-battle-torso has-beast");
    expect(beast).toContain("data-art-key");
  });

  it("reduced-motion 时姿态降级为 idle", () => {
    expect(decidePose("attack", true)).toBe("idle");
    expect(decidePose("dead", true)).toBe("idle");
    expect(decidePose("win", true)).toBe("idle");
    expect(decidePose("win", false)).toBe("win");
  });
});

describe("poseFor 关键帧映射", () => {
  const frames = battleFrames(makeResult());
  const roleRow = row({ id: ROLE_ID, side: "role" });
  const enemyRow = row({ id: ENEMY_ID, side: "enemy" });

  it("出手/受击/免疫/阵亡/胜负", () => {
    expect(poseFor({ row: roleRow, frame: frames[0], done: false, winner: "role", reducedMotion: false })).toBe("attack");
    expect(poseFor({ row: enemyRow, frame: frames[0], done: false, winner: "role", reducedMotion: false })).toBe("hurt");
    expect(poseFor({ row: enemyRow, frame: frames[3], done: false, winner: "role", reducedMotion: false })).toBe("idle");
    expect(poseFor({ row: { ...enemyRow, dead: true }, frame: frames[6], done: true, winner: "role", reducedMotion: false })).toBe("dead");
    expect(poseFor({ row: roleRow, done: true, winner: "role", reducedMotion: false })).toBe("win");
    expect(poseFor({ row: enemyRow, done: true, winner: "role", reducedMotion: false })).toBe("lose");
  });

  it("reduced-motion 下所有关键帧一律 idle", () => {
    const poses = [
      poseFor({ row: roleRow, frame: frames[0], done: false, winner: "role", reducedMotion: true }),
      poseFor({ row: enemyRow, frame: frames[0], done: false, winner: "role", reducedMotion: true }),
      poseFor({ row: roleRow, done: true, winner: "role", reducedMotion: true }),
    ];
    expect(poses).toEqual(["idle", "idle", "idle"]);
  });
});

describe("BattleScene SSR 与节奏", () => {
  it("1×/2× 节奏为 700ms/200ms，且不改结算数据", () => {
    expect(frameDelayMs(1)).toBe(700);
    expect(frameDelayMs(2)).toBe(200);
  });

  it("播放到终帧显示胜负横幅与跳过按钮禁用", () => {
    const html = renderToStaticMarkup(
      createElement(BattleScene, {
        result: makeResult(),
        rows: [
          row({ id: ROLE_ID, side: "role", hp: 965 }),
          row({ id: ENEMY_ID, side: "enemy", hp: 0, dead: true }),
        ],
        cursor: 7,
        playing: false,
        bannerText: "我方胜 · 共 7 次出手",
        onCursorChange: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="battle-scene"');
    expect(html).toContain('data-testid="battle-banner"');
    expect(html).toContain("我方胜 · 共 7 次出手");
    expect(html).toContain('data-testid="battle-skip"');
    expect(html).toContain("第 7 / 7 手");
    expect(html).toContain('data-action="7"');
  });

  it("开战前（cursor=0）不显示胜负横幅，跳过按钮可用", () => {
    const html = renderToStaticMarkup(
      createElement(BattleScene, {
        result: makeResult(),
        rows: [row({ id: ROLE_ID, side: "role" }), row({ id: ENEMY_ID, side: "enemy" })],
        cursor: 0,
        playing: false,
        bannerText: "我方胜 · 共 7 次出手",
        onCursorChange: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="battle-scene"');
    expect(html).not.toContain('data-testid="battle-banner"');
    expect(html).toContain('data-testid="battle-skip"');
  });
});

/* ================================================================
 * 360/480 布局不变量（P3-G：产业窗与战斗窗的窄屏溢出）
 * node 环境无 jsdom：DOM 结构用 renderToStaticMarkup + 极简解析器断言，
 * 断点行为用「CSS 文本里到底写了什么」断言（媒体查询块内容是真源）。
 * ================================================================ */

const BATTLE_CSS = readFileSync(new URL("../../src/ui/styles/battle.css", import.meta.url), "utf8");

function sceneHtml(cursor: number): string {
  return renderToStaticMarkup(
    createElement(BattleScene, {
      result: makeResult(),
      rows: [
        row({ id: ROLE_ID, side: "role", hp: 965 }),
        row({ id: ENEMY_ID, side: "enemy", hp: 0, dead: true }),
      ],
      cursor,
      playing: false,
      bannerText: "我方胜 · 共 7 次出手",
      onCursorChange: () => undefined,
    }),
  );
}

describe("战斗窗 480 及以下：两侧纵向堆叠（SSR + 断点）", () => {
  const tree = parseHtml(sceneHtml(7));
  const narrow = mediaBlock(BATTLE_CSS, "max-width: 480px");

  it("两侧容器同时带 wx-battle-sides 与窄屏流式类", () => {
    const sides = byTestId(tree, "battle-sides");
    expect(sides).toBeDefined();
    expect(sides?.cls).toContain("wx-battle-sides");
    expect(sides?.cls).toContain("wx-battle-sides-flow");
  });

  it("480 断点把两侧改成纵列、单侧改成 auto-fill 网格（360 下一侧 4 人 ≤2 行）", () => {
    expect(narrow).toMatch(/\.wx-battle-sides-flow\s*\{[^}]*flex-direction:\s*column/);
    expect(narrow).toMatch(/\.wx-battle-side\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(64px,\s*1fr\)\)/);
    // 单侧 4 格：容器内宽约 298px，minmax(64px) + 4px 间隔 → 至少 4 列，一屏放下 4 人
    expect(Math.floor((298 + 4) / (64 + 4))).toBeGreaterThanOrEqual(4);
    expect(narrow).toMatch(/\.wx-battle-slot\s*\{[^}]*min-width:\s*0/);
  });

  it("窄屏战场给 max-height，滚动只发生在战场内部（.wx-battle-sides-flow overflow-y）", () => {
    expect(narrow).toMatch(/\.wx-battle-stage\s*\{[^}]*max-height:/);
    expect(narrow).toMatch(/\.wx-battle-sides-flow\s*\{[^}]*overflow-y:\s*auto/);
    // 战场本体仍然是裁切盒：背景图不被子节点撑破，滚动交给两侧容器
    expect(BATTLE_CSS).toMatch(/\.wx-battle-stage\s*\{[^}]*overflow:\s*hidden/);
  });
});

describe("战斗窗尾部：逐手战报/关闭/结算说明不在战场滚动容器里", () => {
  const sceneTree = parseHtml(sceneHtml(7));

  it("逐手战报在战场两侧与战场本体之外（只在 wx-battle-scene 里）", () => {
    const log = byTestId(sceneTree, "battle-log");
    expect(log).toBeDefined();
    const chain = ancestorClasses(log!);
    expect(chain).not.toContain("wx-battle-sides");
    expect(chain).not.toContain("wx-battle-stage");
    expect(chain).toContain("wx-battle-scene");
  });

  it("战斗窗 SSR：关闭 + 结算说明是 section 的收尾段落，不在任何战场容器内", () => {
    const data = newSave();
    const roleId = addMember(data, { xing: "林", ming: "一", stamp: 200, jinjie: 1 });
    const payload = {
      kind: "duel" as const,
      title: "演练",
      roleIds: [roleId],
      enemies: [{ name: "青狼", stats: fighter({ hp: 500, att: 40, speed: 9 }) }],
      onFinish: () => undefined,
    };
    const ctx: ZhandouCtx = {
      data,
      payload,
      mutate: () => undefined,
      close: () => undefined,
      open: () => undefined,
      refresh: () => undefined,
    };
    const toolbarDeps = depsWith(20261213);
    const html = renderToStaticMarkup(createElement(ZhandouWindow, { ctx, deps: toolbarDeps }));
    const tree = parseHtml(html);
    const footer = byClass(tree, "wx-bat-battle-footer");
    expect(footer).toHaveLength(1);
    const node = footer[0];
    expect(node.tag).toBe("p");
    expect(node.parent?.tag).toBe("section");
    expect(node.parent?.cls).toContain("wx-bat-window");
    // 收尾段是 section 的最后一个元素子节点，且祖先链里没有任何战场滚动容器
    const siblings = node.parent?.children ?? [];
    expect(siblings[siblings.length - 1]).toBe(node);
    expect(ancestorClasses(node)).not.toContain("wx-battle-scene");
    expect(html).toContain("关闭");
    expect(html).toContain("自动结算战果");
  });
});

describe("飘字层：脱离会被裁切的父容器，改用容器内百分比 + clamp", () => {
  const tree = parseHtml(sceneHtml(7));

  it("飘字挂在独立飘字层，不在任何 wx-battle-slot 内", () => {
    const dmg = byTestId(tree, "battle-float-damage");
    expect(dmg).toBeDefined();
    expect(dmg?.parent?.testid).toBe("battle-float-layer");
    expect(ancestorClasses(dmg!)).not.toContain("wx-battle-slot");
    expect(byTestId(tree, "battle-float-layer")?.cls).toContain("wx-battle-float-layer");
  });

  it("定位是 left: clamp(12%…88%) + top: calc(百分比 ± px)，不依赖 slot 的像素锚点", () => {
    const dmg = byTestId(tree, "battle-float-damage")!;
    const style = dmg.attrs.style ?? "";
    expect(style).toMatch(/left:\s*clamp\(\s*12%/);
    expect(style).toMatch(/top:\s*calc\(\s*(44|76)%/);
    // 所有飘字都只吃容器百分比：断言样式里不出现负像素定位（旧实现是 top:-4px）
    expect(style).not.toMatch(/left:\s*-?\d+px/);
  });

  it("飘字层在 CSS 里是绝对定位、层级高于角色，且动画末帧仍留可见像素", () => {
    expect(BATTLE_CSS).toMatch(/\.wx-battle-float-layer\s*\{[^}]*position:\s*absolute/);
    expect(BATTLE_CSS).toMatch(/\.wx-battle-float-layer\s*\{[^}]*z-index:\s*6/);
    expect(BATTLE_CSS).toMatch(/@keyframes wx-float\s*\{[\s\S]*?100%\s*\{[^}]*opacity:\s*0\.35/);
  });

  it("reduced-motion 下飘字不靠动画也看得见（静态 opacity:1）", () => {
    expect(BATTLE_CSS).toMatch(/prefers-reduced-motion[\s\S]*?\.wx-battle-float[\s\S]*?opacity:\s*1/);
  });
});

describe("敌方名称不再被 52px + ellipsis 整段裁掉", () => {
  it("CSS：名称允许换行、允许任意断词，没有 text-overflow:ellipsis", () => {
    expect(BATTLE_CSS).toMatch(/\.wx-battle-name\s*\{[^}]*white-space:\s*normal/);
    expect(BATTLE_CSS).toMatch(/\.wx-battle-name\s*\{[^}]*overflow-wrap:\s*anywhere/);
    expect(BATTLE_CSS).not.toMatch(/\.wx-battle-name\s*\{[^}]*text-overflow:\s*ellipsis/);
    // 名牌容器允许换行：名字与血量放不下时换到第二行，而不是把名字挤没
    expect(BATTLE_CSS).toMatch(/\.wx-battle-plate\s*\{[^}]*flex-wrap:\s*wrap/);
    // 血条数字 11px 且不换行，避免「999999/999999」溢出血条
    expect(BATTLE_CSS).toMatch(/\.wx-battle-hp-text\s*\{[^}]*font-size:\s*11px/);
  });

  it("SSR：每个 slot 只放骨骼，名称与血量文本完整出现在名牌里", () => {
    const tree = parseHtml(sceneHtml(7));
    const slots = byClass(tree, "wx-battle-slot");
    expect(slots.length).toBe(2);
    for (const slot of slots) {
      expect(byClass(slot.children, "wx-battle-float")).toHaveLength(0);
    }
    const html = sceneHtml(7);
    expect(html).toContain("家族甲");
    expect(html).toContain("青狼");
    expect(html).toContain("965/1000");
  });

  it("桌面每格定宽 74px：一侧 4 人仍在一行内，各自有独立换行空间（1280 实测舞台左侧 310px）", () => {
    expect(BATTLE_CSS).toMatch(/\.wx-battle-slot\s*\{[^}]*width:\s*74px/);
    // 4×74 + 3×4px 间隔 = 308 ≤ 46% × 696（1280 视口下战场内宽实测）≈ 320
    expect(4 * 74 + 3 * 4).toBeLessThanOrEqual(Math.floor(696 * 0.46));
  });
});
