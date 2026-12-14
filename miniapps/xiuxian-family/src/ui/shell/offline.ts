import { offlineAward } from "../../core/settlement.js";

/**
 * 离线结算触发与补算（原作 WLixian + XXSJTimefhF.lxGetAward 语义，单机普通领取 1×）：
 * 回前台且离开 >60 秒、guideId>=1000、year>=2、非引导暂停时暂停并开窗；
 * 按真实分钟补算神源 min(60, floor(分钟/60*15)) 下限 1、仙晶 min(120, floor(分钟/60*30)) 下限 1
 * —— 公式直接复用 settlement.ts 的 offlineAward，不在此重复实现。
 */

export const OFFLINE_MIN_ELAPSED_MS = 60000;

export interface OfflineAwardView {
  minutes: number;
  elapsedMs: number;
  shenyuan: number;
  diamond: number;
}

export function computeOfflineAward(elapsedMs: number): OfflineAwardView {
  const ms = Number.isFinite(elapsedMs) && elapsedMs > 0 ? Math.floor(elapsedMs) : 0;
  const minutes = Math.floor(ms / 60000);
  const award = offlineAward(minutes);
  return { minutes, elapsedMs: ms, shenyuan: award.shenyuan, diamond: award.diamond };
}

export interface OfflineTriggerInput {
  elapsedMs: number;
  guideId: number;
  year: number;
  guidePaused: boolean;
}

export function shouldTriggerOffline(input: OfflineTriggerInput): boolean {
  if (!(input.elapsedMs > OFFLINE_MIN_ELAPSED_MS)) return false;
  if (!(input.guideId >= 1000)) return false;
  if (!(input.year >= 2)) return false;
  if (input.guidePaused) return false;
  return true;
}

/**
 * 消费离开时刻（返工⑧幂等）：离线窗一旦按某时间戳处理过，就把 config.outTime 改写为处理时刻，
 * 使同一段离开不会在刷新/再次回前台时重复发奖（同一时间戳只处理一次）。
 * 不新增存档分键：沿用既有 config.outTime。
 */
export function markOfflineHandled(data: { config: { outTime: number } }, nowMs: number): void {
  const now = Number.isFinite(nowMs) && nowMs > 0 ? Math.floor(nowMs) : Date.now();
  data.config.outTime = now;
}

/** OfflineWindow 的 payload 形状校验（主界面打开时传入 computeOfflineAward 的结果）。 */
export function parseOfflinePayload(payload: unknown): { minutes: number; shenyuan: number; diamond: number } | null {
  if (typeof payload !== "object" || payload === null) return null;
  const p = payload as Record<string, unknown>;
  const minutes = p.minutes;
  const shenyuan = p.shenyuan;
  const diamond = p.diamond;
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 0) return null;
  if (typeof shenyuan !== "number" || !Number.isFinite(shenyuan) || shenyuan < 0) return null;
  if (typeof diamond !== "number" || !Number.isFinite(diamond) || diamond < 0) return null;
  return { minutes: Math.floor(minutes), shenyuan: Math.floor(shenyuan), diamond: Math.floor(diamond) };
}
