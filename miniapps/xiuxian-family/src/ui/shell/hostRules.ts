/**
 * 壳层宿主规则（B）：开局向导打开条件、加速剩余时间格式化、ctx.activateAcceleration 接线。
 *
 * 全部是纯函数/纯适配，方便在 Node 下断言，也避免把业务判断散落在 App.tsx 的渲染里。
 * 口径出处：P3-内部接口约定 §4「B 壳层接线」。
 */
import type { SaveData } from "../../core/types.js";

/** 开局向导只在「尚无老祖」且没有其它窗口时打开（三页完成 guideId=1 时不得重开）。 */
export function shouldOpenStartWizard(
  data: Pick<SaveData, "shijiaInfo"> | null | undefined,
  stackEmpty: boolean,
): boolean {
  if (!stackEmpty) return false;
  const jzId = data?.shijiaInfo?.jzId;
  const hasAncestor = typeof jzId === "number" && Number.isFinite(jzId) && jzId > 0;
  return !hasAncestor;
}

/** 加速剩余时间显示：mm:ss（向下取整到秒，负数/非法值按 0）。 */
export function formatAccelRemaining(ms: number): string {
  const safe = typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? ms : 0;
  const totalSeconds = Math.floor(safe / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const pad = (v: number): string => (v < 10 ? "0" + v : String(v));
  return pad(minutes) + ":" + pad(seconds);
}

/** 加速是否处于进行中（qTime 剩余 > 0）。 */
export function accelActive(remainingMs: number): boolean {
  return typeof remainingMs === "number" && Number.isFinite(remainingMs) && remainingMs > 0;
}

/** App 注入 ctx.activateAcceleration 所需的最小宿主形状（GameSession 满足它）。 */
export interface AccelerationHost {
  tryActivateAcceleration(): boolean;
  flush?: () => void;
}

/**
 * ctxFor 的 activateAcceleration 实现：成功后 bump（并 flush 落盘），失败返回 false 不刷新。
 * 与 P3-内部接口约定 §4「成功后 bump+flush」一致。
 */
export function activateAccelerationVia(
  host: () => AccelerationHost | null,
  onBump: () => void,
): boolean {
  const current = host();
  const ok = current?.tryActivateAcceleration() ?? false;
  if (!ok) return false;
  current?.flush?.();
  onBump();
  return true;
}
