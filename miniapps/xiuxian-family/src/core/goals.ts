/**
 * 家族目标（阶段目标 + 传承进度）：纯读派生，不新增存档字段、不写任何数值。
 *
 * 给玩家方向感：现在处于哪个阶段、当前阶段还差什么（在世族人 / 最高境界 / 家族纪年）、
 * 距离传承结局（立族满 LEGACY_END_YEAR 年）还剩多少年。
 * 阶段门槛与第 1 阶段的节奏标定对齐：10 人约 22 分钟、满编 39 人约 70 分钟、
 * 境 20 约 50 分钟、境 40 约 4.4 小时、百年传承。
 * 只在展示层（待办汇总 / 家族编年史 / 目标面板）使用，不改任何结算。
 */
import type { SaveData } from "./types.js";
import { LEGACY_END_YEAR } from "./endings.js";

export interface GoalRequirement {
  label: string;
  cur: number;
  need: number;
  done: boolean;
}

export interface GoalStep {
  id: string;
  title: string;
  /** 一句话说明这一步要达成什么。 */
  desc: string;
  done: boolean;
  requirements: GoalRequirement[];
}

export interface FamilyGoals {
  steps: GoalStep[];
  /** 当前进行中的阶段（第一项未完成；全部达成为 null）。 */
  current: GoalStep | null;
  /** 已达成阶段数。 */
  doneCount: number;
  /** 家族纪年（当前年份）。 */
  year: number;
  /** 传承门槛年数。 */
  legacyYear: number;
  /** 距传承结局还差年数（≥0；已达成 0）。 */
  yearsToLegacy: number;
  /** 传承结局已达成（立族满年数）。 */
  legacyReached: boolean;
  /** 已灭族（无在世成员且无胚胎且族谱曾有人）：目标暂停。 */
  extinct: boolean;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function aliveCount(data: SaveData): number {
  return Object.values(data.roleInfo1.objs).filter((r) => r && !num(r.death) && !num(r.embryonic)).length;
}

function maxJinjie(data: SaveData): number {
  let max = 0;
  for (const r of Object.values(data.roleInfo1.objs)) {
    if (!r || num(r.death) || num(r.embryonic)) continue;
    const v = num(r.jinjie);
    if (v > max) max = v;
  }
  return max;
}

function req(label: string, cur: number, need: number): GoalRequirement {
  const c = Math.max(0, Math.floor(cur));
  return { label, cur: c, need, done: c >= need };
}

/** 阶段定义（顺序即推进顺序；每步全部要求达成才算完成）。 */
function buildSteps(data: SaveData): GoalStep[] {
  const alive = aliveCount(data);
  const top = maxJinjie(data);
  const year = num(data.base.year);
  const raw: Array<{ id: string; title: string; desc: string; requirements: GoalRequirement[] }> = [
    {
      id: "settle",
      title: "立族安家",
      desc: "先让家族人丁渐旺：在世族人达到 5 人。",
      requirements: [req("在世族人", alive, 5)],
    },
    {
      id: "grow",
      title: "开枝散叶",
      desc: "人丁与修为齐头并进：在世族人 10 人，且有人修到 10 境。",
      requirements: [req("在世族人", alive, 10), req("最高境界", top, 10)],
    },
    {
      id: "renown",
      title: "小有名气",
      desc: "传家三十载、二十人同心：在世族人 20 人、最高境界 20 境、家族纪年满 30 年。",
      requirements: [req("在世族人", alive, 20), req("最高境界", top, 20), req("家族纪年", year, 30)],
    },
    {
      id: "clan",
      title: "一方望族",
      desc: "人丁兴旺、高手坐镇：在世族人满编 39 人，且有人修到 40 境。",
      requirements: [req("在世族人", alive, 39), req("最高境界", top, 40)],
    },
    {
      id: "legacy",
      title: "百年世家",
      desc: "立族满 100 年，迎来传承结局。",
      requirements: [req("家族纪年", year, LEGACY_END_YEAR)],
    },
  ];
  return raw.map((s) => ({
    id: s.id,
    title: s.title,
    desc: s.desc,
    done: s.requirements.every((r) => r.done),
    requirements: s.requirements,
  }));
}

/** base 分键内的阶段标记字段：已播报到的已完成阶段数（沿用既有 base 字段，不新增分键）。 */
export const GOAL_STAGE_FIELD = "goalStage";

/**
 * 每日结算后调用：返回本次新达成的阶段（按阶段顺序）并更新 base.goalStage。
 * - 首次见到该档（老档 / 新档，字段缺省）：只记基线不播报，避免一口气刷出一串「已达成」；
 * - doneCount 超过基线：返回 [prev, doneCount) 区间内已完成的阶段；
 * - 无变化或回退（读档异常等）：回退时静默对齐基线，不播报。
 */
export function consumeGoalMilestones(data: SaveData): GoalStep[] {
  const goals = familyGoals(data);
  const raw = data.base[GOAL_STAGE_FIELD];
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    data.base[GOAL_STAGE_FIELD] = goals.doneCount;
    return [];
  }
  const prev = Math.max(0, Math.min(goals.steps.length, Math.floor(raw)));
  if (goals.doneCount <= prev) {
    if (goals.doneCount !== prev) data.base[GOAL_STAGE_FIELD] = goals.doneCount;
    return [];
  }
  data.base[GOAL_STAGE_FIELD] = goals.doneCount;
  return goals.steps.slice(prev, goals.doneCount).filter((s) => s.done);
}

/** 汇总当前家族目标视图（纯读，不写存档、不掷随机）。 */
export function familyGoals(data: SaveData): FamilyGoals {
  const steps = buildSteps(data);
  const year = num(data.base.year);
  const alive = aliveCount(data);
  const embryos = Object.keys(data.embryonicRole?.objs ?? {}).length;
  const hadAnyone = Object.keys(data.roleInfo1.objs).length > 0;
  const extinct = alive === 0 && embryos === 0 && hadAnyone;
  const doneCount = steps.filter((s) => s.done).length;
  const current = extinct ? null : (steps.find((s) => !s.done) ?? null);
  const legacyReached = steps[steps.length - 1]?.done === true;
  const yearsToLegacy = Math.max(0, LEGACY_END_YEAR - year);
  return {
    steps,
    current,
    doneCount,
    year,
    legacyYear: LEGACY_END_YEAR,
    yearsToLegacy,
    legacyReached,
    extinct,
  };
}
