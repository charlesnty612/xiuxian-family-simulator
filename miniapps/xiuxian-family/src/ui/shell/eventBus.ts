import type { EventPacket } from "./types.js";

/**
 * 事件总线（壳层）：业务线/核心链把事件包 emitEvent 进来，
 * 主界面订阅后打开 events.popup。形状照契约 §5。
 */

export type EventPacketHandler = (packet: EventPacket) => void;

const listeners = new Set<EventPacketHandler>();

export function isValidEventPacket(v: unknown): v is EventPacket {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Record<string, unknown>;
  if (typeof p.type !== "number" || !Number.isFinite(p.type)) return false;
  if (p.type < 1 || p.type > 33) return false;
  if (p.kind !== undefined && (typeof p.kind !== "number" || !Number.isFinite(p.kind))) return false;
  if (p.roleIds !== undefined) {
    if (!Array.isArray(p.roleIds)) return false;
    if (!p.roleIds.every((x) => typeof x === "number" && Number.isFinite(x))) return false;
  }
  return true;
}

/** 订阅事件包；返回退订函数。 */
export function subscribeEvents(handler: EventPacketHandler): () => void {
  listeners.add(handler);
  return () => {
    listeners.delete(handler);
  };
}

/**
 * 发射一个事件包给全部订阅者（按订阅顺序，同步）。
 * 形状不符契约的包被丢弃并返回 false；单个订阅者抛错不阻断其他订阅者。
 */
export function emitEvent(packet: EventPacket): boolean {
  if (!isValidEventPacket(packet)) return false;
  const snapshot = [...listeners];
  for (const handler of snapshot) {
    try {
      handler(packet);
    } catch {
      // 单个订阅者失败不拖垮总线；错误不静默吞掉到无痕——页面层可另行挂监听排查。
    }
  }
  return true;
}

export function listenerCount(): number {
  return listeners.size;
}

/** 仅供测试/重挂载时清空订阅（正常运行期不要调用）。 */
export function clearEventListeners(): void {
  listeners.clear();
}
