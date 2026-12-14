import type { WindowDescriptor, WindowInstance } from "./types.js";

/** 窗口栈纯逻辑：栈式开关、实例 id 分配与 modal 计数（modal 开窗暂停时间由主界面的时钟联动负责）。 */

export function pushWindow(stack: readonly WindowInstance[], descriptorId: string, payload: unknown): WindowInstance[] {
  let maxId = 0;
  for (const inst of stack) maxId = Math.max(maxId, inst.instanceId);
  return [...stack, { instanceId: maxId + 1, descriptorId, payload }];
}

export function removeWindow(stack: readonly WindowInstance[], instanceId: number): WindowInstance[] {
  return stack.filter((inst) => inst.instanceId !== instanceId);
}

/**
 * 域内页签切换（V2 §1.1）：把指定实例就地换成同域的另一个子系统窗口，实例 id 不变。
 * 不触发「关窗」语义（引导的关窗收口只在真正关窗时发生），也不会让栈叠高一层。
 */
export function replaceWindow(
  stack: readonly WindowInstance[],
  instanceId: number,
  descriptorId: string,
  payload: unknown,
): WindowInstance[] {
  return stack.map((inst) => (inst.instanceId === instanceId ? { instanceId: inst.instanceId, descriptorId, payload } : inst));
}

export function isInstanceModal(instance: WindowInstance, byId: ReadonlyMap<string, WindowDescriptor>): boolean {
  const desc = byId.get(instance.descriptorId);
  return desc ? desc.modal !== false : true;
}

export function countModalWindows(stack: readonly WindowInstance[], byId: ReadonlyMap<string, WindowDescriptor>): number {
  return stack.filter((inst) => isInstanceModal(inst, byId)).length;
}

/**
 * 强制阻塞窗口（V2.1「看面板时保持时间流动」用）：弹窗层与不可关闭的窗口
 * （事件抉择、离线结算、新功能、驻颜询问、开局向导）——这些必须暂停时间；
 * 普通面板窗口在开启该偏好后不再暂停。
 */
export function isInstanceBlocking(instance: WindowInstance, byId: ReadonlyMap<string, WindowDescriptor>): boolean {
  const desc = byId.get(instance.descriptorId);
  if (!desc) return true;
  return desc.layer === "popup" || desc.dismissible === false;
}

export function countBlockingWindows(stack: readonly WindowInstance[], byId: ReadonlyMap<string, WindowDescriptor>): number {
  return stack.filter((inst) => isInstanceBlocking(inst, byId)).length;
}

export function hasOpenWindow(stack: readonly WindowInstance[], descriptorId: string): boolean {
  return stack.some((inst) => inst.descriptorId === descriptorId);
}
