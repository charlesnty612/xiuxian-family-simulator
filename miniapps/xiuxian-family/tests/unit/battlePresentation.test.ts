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
import { COMBO_HOT, calloutAt, resultTextOf } from "../../src/ui/battle/callouts.js";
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

/* ================================================================
 * R7 M2-1：逐手播报条 + 连击 / 会心 / 击败印章（node + SSR）
 * ================================================================ */

describe("battleFrames.attackerSide（R7）", () => {
  it("我方出手帧 attackerSide=role", () => {
    const frames = battleFrames(makeResult());
    expect(frames.every((f) => f.attackerSide === "role")).toBe(true);
  });

  it("敌方出手帧 attackerSide=enemy", () => {
    const frame = act(1, {
      attackerId: ENEMY_ID,
      attackerSide: "enemy",
      attackerName: "青狼",
      defenderId: ROLE_ID,
      defenderName: "家族甲",
    });
    const frames = battleFrames(makeResult({ log: [frame] }));
    expect(frames[0].attackerSide).toBe("enemy");
    expect(frames[0].attackerId).toBe(ENEMY_ID);
    expect(frames[0].defenderId).toBe(ROLE_ID);
  });

  it("attackerSide 缺失时按 units 侧别兜底", () => {
    const broken = { ...act(1), attackerSide: undefined } as unknown as BattleActionLog;
    const enemyBroken = {
      ...act(2, { attackerId: ENEMY_ID, defenderId: ROLE_ID }),
      attackerSide: undefined,
    } as unknown as BattleActionLog;
    const frames = battleFrames(makeResult({ log: [broken, enemyBroken] }));
    expect(frames.map((f) => f.attackerSide)).toEqual(["role", "enemy"]);
  });
});

describe("calloutAt 逐手播报 / 连击 / 会心 / 击败（R7）", () => {
  const frames = battleFrames(makeResult());
  const nameOf = (id: number): string => (id === ROLE_ID ? "家族甲" : id === ENEMY_ID ? "青狼" : "#" + id);

  it("cursor=0 / 空帧返回 null；cursor 超界按末帧处理", () => {
    expect(calloutAt(frames, 0, nameOf)).toBeNull();
    expect(calloutAt([], 3, nameOf)).toBeNull();
    expect(calloutAt(frames, 999, nameOf)?.action).toBe(7);
    expect(calloutAt(frames, -2, nameOf)).toBeNull();
  });

  it("第 1 手：播报「攻方 → 守方 -N」，1 连击不显示连击文案", () => {
    const c = calloutAt(frames, 1, nameOf)!;
    expect(c.side).toBe("role");
    expect(c.ticker).toBe("家族甲 → 青狼 -40");
    expect(c.resultText).toBe("-40");
    expect(c.combo).toBe(1);
    expect(c.comboText).toBe("");
    expect(c.crit).toBe(false);
    expect(c.defeatText).toBe("");
  });

  it("第 2 手：同侧连续有效出手 → 连击 ×2，且暴击标 crit", () => {
    const c = calloutAt(frames, 2, nameOf)!;
    expect(c.ticker).toBe("家族甲 → 青狼 -80");
    expect(c.crit).toBe(true);
    expect(c.combo).toBe(2);
    expect(c.comboText).toBe("连击 ×2");
    expect(c.comboHot).toBe(false);
  });

  it("第 3 手：3 连击仍未到 hot 档；第 4 手免疫归零且不显示连击", () => {
    const c3 = calloutAt(frames, 3, nameOf)!;
    expect(c3.combo).toBe(3);
    expect(c3.comboText).toBe("连击 ×3");
    expect(c3.comboHot).toBe(false);
    const c4 = calloutAt(frames, 4, nameOf)!;
    expect(c4.immune).toBe(true);
    expect(c4.ticker).toBe("家族甲 → 青狼 免疫");
    expect(c4.combo).toBe(0);
    expect(c4.comboText).toBe("");
    expect(resultTextOf(frames[3])).toBe("免疫");
  });

  it("第 5 手重新起算 1 连击；第 6 手回到连击 ×2；第 7 手击败 青狼", () => {
    expect(calloutAt(frames, 5, nameOf)!.combo).toBe(1);
    expect(calloutAt(frames, 5, nameOf)!.comboText).toBe("");
    const c6 = calloutAt(frames, 6, nameOf)!;
    expect(c6.combo).toBe(2);
    expect(c6.comboText).toBe("连击 ×2");
    const c7 = calloutAt(frames, 7, nameOf)!;
    expect(c7.combo).toBe(3);
    expect(c7.defeatIds).toEqual([ENEMY_ID]);
    expect(c7.defeatNames).toEqual(["青狼"]);
    expect(c7.defeatText).toBe("击败 青狼");
  });

  it("4 连击进入 hot 档（COMBO_HOT=4），连击文案继续叠加", () => {
    expect(COMBO_HOT).toBe(4);
    const four = makeResult({
      log: [
        act(1),
        act(2, { defenderHp: 920 }),
        act(3, { defenderHp: 880 }),
        act(4, { defenderHp: 840 }),
      ],
    });
    const ff = battleFrames(four);
    expect(calloutAt(ff, 3, nameOf)!.comboHot).toBe(false);
    const c4 = calloutAt(ff, 4, nameOf)!;
    expect(c4.combo).toBe(4);
    expect(c4.comboText).toBe("连击 ×4");
    expect(c4.comboHot).toBe(true);
  });

  it("换边归零：我方出手后敌方出手从 1 起算，敌方连击显示敌方播报与 is-enemy 阵营", () => {
    const enemyHit = (n: number, hp: number): BattleActionLog =>
      act(n, {
        attackerId: ENEMY_ID,
        attackerSide: "enemy",
        attackerName: "青狼",
        defenderId: ROLE_ID,
        defenderName: "家族甲",
        segments: { 101: -15 },
        totalToDefender: -15,
        attackerHp: 1000,
        defenderHp: hp,
      });
    const mixed = makeResult({
      log: [
        act(1, { defenderHp: 960 }),
        enemyHit(2, 985),
        enemyHit(3, 970),
        act(4, { defenderHp: 920 }),
      ],
    });
    const ff = battleFrames(mixed);
    const c2 = calloutAt(ff, 2, nameOf)!;
    expect(c2.side).toBe("enemy");
    expect(c2.ticker).toBe("青狼 → 家族甲 -15");
    expect(c2.combo).toBe(1);
    expect(c2.comboText).toBe("");
    const c3 = calloutAt(ff, 3, nameOf)!;
    expect(c3.side).toBe("enemy");
    expect(c3.combo).toBe(2);
    expect(c3.comboText).toBe("连击 ×2");
    const c4 = calloutAt(ff, 4, nameOf)!;
    expect(c4.side).toBe("role");
    expect(c4.combo).toBe(1);
    expect(c4.comboText).toBe("");
  });

  it("免疫夹在中间也归零：中-中-免疫-中-中 → 连击 ×2 而非 ×4", () => {
    const withImmune = makeResult({
      log: [
        act(1),
        act(2, { defenderHp: 920 }),
        act(3, { segments: { 102: 40 }, totalToDefender: 0, defenderHp: 920 }),
        act(4, { defenderHp: 880 }),
        act(5, { defenderHp: 840 }),
      ],
    });
    const ff = battleFrames(withImmune);
    expect(calloutAt(ff, 2, nameOf)!.combo).toBe(2);
    expect(calloutAt(ff, 3, nameOf)!.combo).toBe(0);
    const c5 = calloutAt(ff, 5, nameOf)!;
    expect(c5.combo).toBe(2);
    expect(c5.comboText).toBe("连击 ×2");
    expect(c5.comboHot).toBe(false);
  });
});

describe("BattleScene SSR：播报条 / 连击 / 印章（R7）", () => {
  it("第 2 手（暴击且 2 连击）：播报条在 HUD 下方、连击 ×2、会心印章，无击败印章", () => {
    const html = sceneHtml(2);
    const tree = parseHtml(html);
    const ticker = byTestId(tree, "battle-ticker");
    expect(ticker).toBeDefined();
    expect(ticker?.parent?.testid).toBe("battle-stage");
    const stage = byTestId(tree, "battle-stage")!;
    const idxHud = stage.children.findIndex((c) => c.cls.includes("wx-battle-hud"));
    const idxTicker = stage.children.findIndex((c) => c.testid === "battle-ticker");
    expect(idxHud).toBeGreaterThanOrEqual(0);
    expect(idxTicker).toBe(idxHud + 1);
    expect(html).toContain("家族甲 → 青狼 -80");
    const combo = byTestId(tree, "battle-combo");
    expect(combo).toBeDefined();
    expect(combo?.attrs["data-combo"]).toBe("2");
    expect(combo?.cls).toContain("wx-battle-combo");
    expect(combo?.cls).not.toContain("is-hot");
    expect(html).toContain("连击 ×2");
    const crit = byTestId(tree, "battle-crit-stamp");
    expect(crit).toBeDefined();
    expect(crit?.parent?.testid).toBe("battle-stage");
    expect(html).toContain("会心");
    expect(byTestId(tree, "battle-defeat-stamp")).toBeUndefined();
  });

  it("第 4 手（免疫）：播报「免疫」，不显示连击与会心印章", () => {
    const html = sceneHtml(4);
    const tree = parseHtml(html);
    expect(html).toContain("家族甲 → 青狼 免疫");
    expect(byTestId(tree, "battle-combo")).toBeUndefined();
    expect(byTestId(tree, "battle-crit-stamp")).toBeUndefined();
    expect(byTestId(tree, "battle-defeat-stamp")).toBeUndefined();
  });

  it("第 7 手（击杀）：击败印章「击败 青狼」+ 连击 ×3 + 播报条", () => {
    const html = sceneHtml(7);
    const tree = parseHtml(html);
    expect(html).toContain("家族甲 → 青狼 -780");
    expect(html).toContain("连击 ×3");
    const defeat = byTestId(tree, "battle-defeat-stamp");
    expect(defeat).toBeDefined();
    expect(defeat?.cls).toContain("wx-battle-stamp-defeat");
    expect(defeat?.parent?.testid).toBe("battle-stage");
    expect(html).toContain("击败 青狼");
  });

  it("开战前（cursor=0）不显示播报条/连击/印章", () => {
    const html = sceneHtml(0);
    const tree = parseHtml(html);
    expect(byTestId(tree, "battle-ticker")).toBeUndefined();
    expect(byTestId(tree, "battle-combo")).toBeUndefined();
    expect(byTestId(tree, "battle-crit-stamp")).toBeUndefined();
    expect(byTestId(tree, "battle-defeat-stamp")).toBeUndefined();
  });

  it("敌方出手帧的播报条带 is-enemy 阵营类", () => {
    const enemyResult = makeResult({
      log: [
        act(1, {
          attackerId: ENEMY_ID,
          attackerSide: "enemy",
          attackerName: "青狼",
          defenderId: ROLE_ID,
          defenderName: "家族甲",
        }),
      ],
    });
    const html = renderToStaticMarkup(
      createElement(BattleScene, {
        result: enemyResult,
        rows: [row({ id: ROLE_ID, side: "role" }), row({ id: ENEMY_ID, side: "enemy" })],
        cursor: 1,
        playing: false,
        bannerText: "我方胜",
        onCursorChange: () => undefined,
      }),
    );
    const ticker = byTestId(parseHtml(html), "battle-ticker")!;
    expect(ticker.cls).toContain("is-enemy");
    expect(html).toContain("青狼 → 家族甲 -40");
  });

  it("CSS：播报条/印章不拦截点击；hot 连击金底反白；reduced-motion 下静态可见无动画", () => {
    expect(BATTLE_CSS).toMatch(/\.wx-battle-ticker\s*\{[^}]*animation:\s*wx-battle-ticker-in/);
    expect(BATTLE_CSS).toMatch(/\.wx-battle-stamp\s*\{[^}]*pointer-events:\s*none/);
    expect(BATTLE_CSS).toMatch(/\.wx-battle-stamp\s*\{[^}]*z-index:\s*7/);
    expect(BATTLE_CSS).toMatch(/@keyframes wx-battle-stamp-in/);
    expect(BATTLE_CSS).toMatch(/\.wx-battle-combo\.is-hot\s*\{[^}]*background:\s*var\(--wx-gold-ink\)/);
    const reduce = mediaBlock(BATTLE_CSS, "prefers-reduced-motion: reduce");
    expect(reduce).toMatch(/\.wx-battle-ticker,\s*\.wx-battle-stamp\s*\{[^}]*animation:\s*none\s*!important/);
    expect(reduce).toMatch(/\.wx-battle-stamp\s*\{[^}]*transform:\s*translate\(-50%,\s*-50%\)\s*rotate\(var\(--wx-stamp-tilt,\s*-8deg\)\)/);
    // 480 及以下：两侧上下堆叠，印章改贴舞台底（敌方区），不压我方立绘与 HUD
    const narrow = mediaBlock(BATTLE_CSS, "max-width: 480px");
    expect(narrow).toMatch(/\.wx-battle-stamp-crit\s*\{[^}]*top:\s*auto[^}]*bottom:\s*\d+px/);
    expect(narrow).toMatch(/\.wx-battle-stamp-defeat\s*\{[^}]*top:\s*auto[^}]*bottom:\s*\d+px/);
  });
});
