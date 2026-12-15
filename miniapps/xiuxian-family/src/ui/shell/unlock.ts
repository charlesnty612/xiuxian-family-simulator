import type { GameConfig } from "../../core/configRuntime.js";
import type { SaveData } from "../../core/types.js";
import { unlockMonthsFor } from "../../core/balance.js";
import { getOpenRow, getOpenRows, type OpenRow } from "./tableFallback.js";
import type { WindowEntry } from "./types.js";

/**
 * 功能解锁（原作 SJHomeh.clickAllEvent + checkxinggongn 语义）：
 * 总月数 ＝ 12*(year-1)+month；达到 lz_open.num 即解锁并登记 openIcon。
 * type=1 未解锁显示锁并可提示还需 N 月；type=2 未解锁隐藏；type=0 只登记不弹窗、不上功能栏。
 */

export function totalMonths(year: number, month: number): number {
  const y = Number.isFinite(year) && year >= 1 ? Math.floor(year) : 1;
  const m = Number.isFinite(month) ? Math.floor(month) : 1;
  return 12 * (y - 1) + Math.min(12, Math.max(1, m));
}

export function totalMonthsOf(data: Pick<SaveData, "base">): number {
  return totalMonths(data.base.year, data.base.month);
}

export type UnlockState =
  | { kind: "open" }
  | { kind: "locked"; remain: number; row: OpenRow }
  | { kind: "hidden"; row: OpenRow }
  | { kind: "registeredOnly"; row: OpenRow };

export function unlockStateFor(openId: number | undefined, months: number, config: GameConfig): UnlockState {
  if (openId === undefined) return { kind: "open" };
  const row = getOpenRow(config, openId);
  if (!row) return { kind: "open" };
  if (row.type === 0) return { kind: "registeredOnly", row };
  // 平衡层可覆盖解锁月份（默认不改；见 core/balance.ts unlockMonthsFor）。
  const required = unlockMonthsFor(row.id, row.num);
  if (months >= required) return { kind: "open" };
  const remain = required - months;
  if (row.type === 2) return { kind: "hidden", row };
  return { kind: "locked", remain, row };
}

export interface EntryAvailability {
  visible: boolean;
  locked: boolean;
  remain: number;
  row?: OpenRow;
}

export function entryAvailability(entry: WindowEntry, months: number, config: GameConfig): EntryAvailability {
  // 本地门槛（无 lz_open 行的系统，如乾坤宝箱 91 月）：未到期即隐藏入口，与原作隐藏图标一致。
  if (typeof entry.minMonths === "number" && months < entry.minMonths) {
    return { visible: false, locked: false, remain: entry.minMonths - months };
  }
  const state = unlockStateFor(entry.openId, months, config);
  if (state.kind === "open") return { visible: true, locked: false, remain: 0 };
  if (state.kind === "locked") return { visible: true, locked: true, remain: state.remain, row: state.row };
  return { visible: false, locked: false, remain: 0, row: state.row };
}

export interface UnlockDetection {
  /** 本次新达到门槛、需要登记进 openIcon 的行（type=0 也在内）。 */
  toRegister: OpenRow[];
  /** 需要弹新功能窗的行（仅 type>0）。 */
  toPopup: OpenRow[];
}

/**
 * 纯函数：按当前总月数与已登记 openIcon 算出待登记/待弹窗行，不修改存档。
 * `registeredOpenIds`（P2-A §6.2）：壳层实际注册到功能栏的 openId 集合。给出时，
 * 只对「有入口的」openId 弹新功能窗——否则会为一个玩家永远点不到的功能弹「已解锁」，
 * 等于空承诺；登记 openIcon 的口径不变（仍按 lz_open 全表登记）。
 * 不传时保持旧行为（全部 type>0 都弹），供既有测试与其它调用方兼容。
 */
export function detectUnlocks(
  data: Pick<SaveData, "base">,
  months: number,
  config: GameConfig,
  registeredOpenIds?: ReadonlySet<number>,
): UnlockDetection {
  const registered = new Set<number>((data.base.openIcon ?? []).filter((x): x is number => typeof x === "number"));
  const toRegister: OpenRow[] = [];
  const toPopup: OpenRow[] = [];
  for (const row of getOpenRows(config)) {
    if (registered.has(row.id)) continue;
    if (months < unlockMonthsFor(row.id, row.num)) continue;
    toRegister.push(row);
    if (row.type > 0 && (!registeredOpenIds || registeredOpenIds.has(row.id))) toPopup.push(row);
  }
  return { toRegister, toPopup };
}
