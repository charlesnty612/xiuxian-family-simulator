/**
 * 图腾奇物祭（仅奇物祭；牲祭属 P2 猎兽，本模块不提供牲祭入口）。
 * 依据原作 WJiazututen 与报告 §7.6：
 * - 底料＝库房 lz_prop type=1 奇物（id 4101–4124）；结算按 use_award 给推演点、按 guard_exp 给图腾经验并扣库存；
 * - 冷却 jzttInfo.qwTime=30（天），由月刷新清零（timeSettlement.monthRefresh 已实现，本模块只置位）；
 * - 自动勾选：冷却为 0 且首次打开时，按道具 id 降序自动勾前 titId+3 件（含同种多件展开计数），手动上限同值；
 * - 图腾升级复用 settlement.tutenGainExp（while 下一档 guard_exp<=exp 扣减并 lv+1，增量门槛）。
 */
import type { GameConfig } from "./configRuntime.js";
import { addConst, tutenGainExp } from "./settlement.js";
import type { SaveData } from "./types.js";
import { ensurePropRow, parseAwardPair, propNum, propTableRow } from "./propStore.js";

export interface TotemDeps { config: GameConfig; rng: unknown }

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 奇物祭冷却天数（原作结算置 qwTime=30）。 */
export const QIWU_COOLDOWN_DAYS = 30;

/** 祭祀可选上限/自动勾选件数 = titId+3（原作 lvNum）。 */
export function totemSelectLimit(data: SaveData): number {
  return numOf(data.shijiaInfo.titId) + 3;
}

export function totemCooldownLeft(data: SaveData): number {
  return Math.max(0, numOf(data.jzttInfo.qwTime));
}

export interface QiwuItemView {
  propId: number;
  name: string;
  grade: number;
  num: number;
  /** 单件祭产 [资源类型, 数量]。 */
  useAward: [number, number] | null;
  guardExp: number;
}

/** 奇物库存视图（type=1 且 num>0），按 propId 降序（与原作自动勾选同序）。 */
export function listQiwuProps(data: SaveData, deps: TotemDeps): QiwuItemView[] {
  const out: QiwuItemView[] = [];
  for (const row of Object.values(data.kfInfo.objs)) {
    const n = numOf(row.num);
    if (n <= 0) continue;
    const t = propTableRow(deps.config, row.id);
    if (!t || numOf(t.type) !== 1) continue;
    out.push({
      propId: row.id,
      name: typeof t.name === "string" ? t.name : ("奇物" + row.id),
      grade: numOf(t.grade),
      num: n,
      useAward: parseAwardPair(t.use_award),
      guardExp: numOf(t.guard_exp),
    });
  }
  out.sort((a, b) => b.propId - a.propId);
  return out;
}

/**
 * 自动勾选（纯计算，不改档）：冷却为 0 且 isFirst=true 时，按道具 id 降序取前 titId+3 件，
 * 件按展开计数（同种多件可多占名额，与原作 infoList 一致）。条件不满足返回空数组。
 */
export function autoSelectQiwu(data: SaveData, deps: TotemDeps, isFirst: boolean): number[] {
  if (totemCooldownLeft(data) > 0) return [];
  if (!isFirst) return [];
  let room = totemSelectLimit(data);
  const picked: number[] = [];
  for (const item of listQiwuProps(data, deps)) {
    for (let i = 0; i < item.num && room > 0; i++) {
      picked.push(item.propId);
      room -= 1;
    }
    if (room <= 0) break;
  }
  return picked;
}

export interface QiwuSettleResult {
  ok: boolean;
  reason?: string;
  /** 实际到账 [资源类型, 总量]。 */
  gained?: [number, number];
  /** 累计图腾经验（guard_exp 按件求和）。 */
  expGain?: number;
  /** 图腾连升次数。 */
  levelUps?: number;
  /** 各道具消耗件数。 */
  consumed?: Record<number, number>;
}

/**
 * 奇物祭结算（原作 endEven 面）：校验冷却/上限/库存后，
 * 按 use_award 累加推演点、按 guard_exp 累加图腾经验并扣库存，置 qwTime=30。
 * 任一环节不足整体失败不部分扣除。
 */
export function settleQiwuSacrifice(data: SaveData, deps: TotemDeps, propIds: number[]): QiwuSettleResult {
  if (totemCooldownLeft(data) > 0) return { ok: false, reason: "奇物祭尚在冷却（每月一次）" };
  if (!Array.isArray(propIds) || propIds.length === 0) return { ok: false, reason: "未供奉任何奇物" };
  if (propIds.length > totemSelectLimit(data)) return { ok: false, reason: "供奉件数超过当前可选上限" };

  const consumed: Record<number, number> = {};
  for (const id of propIds) consumed[id] = (consumed[id] ?? 0) + 1;

  let totalExp = 0;
  let gainedType = 0;
  let gainedCount = 0;
  for (const [key, count] of Object.entries(consumed)) {
    const propId = Number(key);
    const t = propTableRow(deps.config, propId);
    if (!t || numOf(t.type) !== 1) return { ok: false, reason: "供奉物必须是奇物" };
    if (propNum(data, propId) < count) return { ok: false, reason: "库房奇物库存不足" };
    const ua = parseAwardPair(t.use_award);
    if (!ua) return { ok: false, reason: "该奇物无祭产" };
    if (gainedType === 0) gainedType = ua[0];
    else if (gainedType !== ua[0]) return { ok: false, reason: "祭产类型不一致" };
    gainedCount += ua[1] * count;
    totalExp += numOf(t.guard_exp) * count;
  }

  for (const [key, count] of Object.entries(consumed)) {
    ensurePropRow(data, Number(key)).num -= count;
  }

  let levelUps = 0;
  if (gainedType !== 0 && gainedCount > 0) {
    addConst(data, [gainedType, gainedCount]);
  }
  if (totalExp > 0) {
    const r = tutenGainExp(data, deps as never, totalExp);
    levelUps = r.ups;
  }
  data.jzttInfo.qwTime = QIWU_COOLDOWN_DAYS;

  return {
    ok: true,
    gained: gainedType !== 0 ? [gainedType, gainedCount] : undefined,
    expGain: totalExp,
    levelUps,
    consumed,
  };
}

/** 图腾当前行（lz_guard_lv：guard_id=jzttInfo.id、lv=jzttInfo.lv）。 */
export function totemLevelRow(data: SaveData, deps: TotemDeps) {
  return deps.config.groupRow("lz_guard_lv", numOf(data.jzttInfo.id), "guard_id", numOf(data.jzttInfo.lv));
}

/** 图腾名（lz_guard；未选定图腾返回空串）。lz_guard 未注册进冻结运行时时由窗口以 id 兜底展示，见回传清单。 */
export function totemName(deps: TotemDeps, totemId: number): string {
  if (!totemId) return "";
  const row = deps.config.row("lz_guard", totemId) as unknown as { name?: unknown } | undefined;
  return typeof row?.name === "string" ? row.name : "";
}

/** 仅供测试/调试：按月刷新口径清奇物祭冷却（与 timeSettlement.monthRefresh 同效，不替代其挂载）。 */
export function resetQiwuCooldown(data: SaveData): void {
  if (numOf(data.jzttInfo.qwTime) > 0) data.jzttInfo.qwTime = 0;
}

