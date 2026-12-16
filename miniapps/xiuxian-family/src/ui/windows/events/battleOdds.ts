/**
 * 战斗事件选项的胜率预估（展示层只读；不改事件包、不消耗事件 rng、不写存档）。
 *
 * 做法：用与事件窗同一份开战计划（core/events/battleRelay.eventBattlePlanOf），
 * 以确定性种子重复模拟若干场（battleFlow.runBattle，同一套数值面），回报「我方胜」占比。
 * 同一屏同一状态结果稳定（同一签名走缓存），不随每次渲染抖动。
 */
import type { GameConfig } from "../../../core/configRuntime.js";
import type { SaveData } from "../../../core/types.js";
import type { EventPacket } from "../../../core/events/types.js";
import { eventBattlePlanOf } from "../../../core/events/battleRelay.js";
import { runBattle } from "../../../core/battleFlow.js";
import { createSeededRandom } from "../../../core/random.js";

/** 模拟样本数：120 场足够稳定（约 ±3%），且只在打开战斗事件屏时算一次。 */
export const BATTLE_ODDS_SAMPLES = 120;

function fnv1a(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  }
  return h >>> 0;
}

const cache = new Map<string, number | null>();

function roleSig(data: SaveData, id: number): string {
  const r1 = data.roleInfo1.objs[String(id)];
  const r2 = data.roleInfo2.objs[String(id)];
  if (!r1) return id + ":?";
  return [id, r1.jinjie, r1.exp, r1.tianz, r1.body, r1.stamp, r1.season ?? "", r2?.att, r2?.hp, r2?.def, r2?.speed].join(":");
}

/**
 * 估算当前事件包某战斗选项的我方胜率（0–100 的整数）；非战斗选项 / 缺名单 / 建场失败返回 null。
 */
export function battleWinRateOf(
  data: SaveData,
  config: GameConfig,
  packet: EventPacket,
  optionId: string,
  samples = BATTLE_ODDS_SAMPLES,
): number | null {
  const date = { year: data.base.year, month: data.base.month, day: data.base.day };
  const deps0 = { config, rng: createSeededRandom(1) };
  let plan: ReturnType<typeof eventBattlePlanOf>;
  try {
    plan = eventBattlePlanOf({ data, deps: deps0, date }, packet, optionId);
  } catch {
    return null;
  }
  if (!plan) return null;
  const key = [
    packet.type,
    optionId,
    packet.payload?.title ?? "",
    plan.roleIds.map((id) => roleSig(data, id)).join(","),
    JSON.stringify(plan.enemies),
    date.year,
    date.month,
    date.day,
  ].join("|");
  if (cache.has(key)) return cache.get(key) ?? null;
  let result: number | null = null;
  try {
    const spec = {
      kind: plan.kind,
      roleIds: plan.roleIds,
      enemies: plan.enemies.map((e) => ({ name: e.name, stats: { ...e.stats } })),
    };
    const base = fnv1a(key);
    const count = Math.max(10, Math.min(400, Math.floor(samples)));
    let wins = 0;
    let played = 0;
    for (let i = 0; i < count; i += 1) {
      const seed = (base ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;
      const rng = createSeededRandom(seed);
      try {
        const outcome = runBattle(data, { config, rng }, spec, rng);
        played += 1;
        if (outcome.winner === "role") wins += 1;
      } catch {
        result = null;
        played = 0;
        break;
      }
    }
    if (played > 0) result = Math.round((wins / played) * 100);
  } catch {
    result = null;
  }
  if (cache.size > 256) cache.clear();
  cache.set(key, result);
  return result;
}

/** 胜率标签色调（与成功率同一分档：≥70 青玉、40–69 赭黄、<40 深绯）。 */
export function battleWinRateTone(rate: number): "success" | "warn" | "danger" {
  if (rate >= 70) return "success";
  if (rate >= 40) return "warn";
  return "danger";
}
