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

export function isInstanceModal(instance: WindowInstance, byId: ReadonlyMap<string, WindowDescriptor>): boolean {
  const desc = byId.get(instance.descriptorId);
  return desc ? desc.modal !== false : true;
}

export function countModalWindows(stack: readonly WindowInstance[], byId: ReadonlyMap<string, WindowDescriptor>): number {
  return stack.filter((inst) => isInstanceModal(inst, byId)).length;
}

export function hasOpenWindow(stack: readonly WindowInstance[], descriptorId: string): boolean {
  return stack.some((inst) => inst.descriptorId === descriptorId);
}
