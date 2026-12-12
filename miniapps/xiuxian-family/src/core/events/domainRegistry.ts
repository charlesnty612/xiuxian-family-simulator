/**
 * 领域事件注册表（P1-第二批接口与边界 §3 的接入面）。
 * 每条领域线只在自己的 src/core/events/domain/<线>.ts 里导出统一形状的 domain 常量
 * （{ line, handlers, appliers }），由集成层（或该线测试）调用 registerDomainEvents 一次性：
 *   1) 把 handlers 登记进 chain 的运行时 registry（setEventHandler）；
 *   2) 把 appliers 登记进 apply 的自定义结算器表（setEventApplier）；
 *   3) 把 EVENT_SLOTS 对应槽位元信息改为已实现（implemented=true、ownerLine=line、
 *      reason 清空、handler 挂上），使 slotStatus()/集成检查能如实反映。
 * 重复登记同一 domain 幂等（结果不变、不重复追加）。clearDomainEvents() 供测试隔离与
 * 集成回滚：把登记过的槽位连同处理器/结算器复原到本模块加载时的基线。
 * 本模块只登记元信息，不实现任何领域事件。
 */
import { clearEventApplier, getEventApplier, setEventApplier } from "./apply.js";
import { clearEventHandler, setEventHandler } from "./chain.js";
import { EVENT_SLOTS } from "./slots.js";
import type { EventApplier, EventHandler } from "./types.js";

/** 领域线导出的统一形状（与 P1-第二批接口与边界 §3 的 domain 常量一致）。 */
export interface DomainEvents {
  /** 归属线名，登记时写进槽位表的 ownerLine */
  line: string;
  /** type(1..33) → 处理器（未命中返回 null） */
  handlers: Record<number, EventHandler>;
  /** type(1..33) → 结算器（自动结算型可不填） */
  appliers?: Record<number, EventApplier>;
}

/** 一次登记的结果：本次涉及的槽位 type 与归属线，便于集成日志/测试断言。 */
export interface DomainRegistrationResult {
  line: string;
  types: number[];
}

interface SlotBaseline {
  implemented: boolean;
  ownerLine: string;
  reason: string;
  handler: EventHandler | null;
}

/** 模块加载时的槽位元信息基线（首次登记前快照，clearDomainEvents 复原到这里）。 */
const baseline = new Map<number, SlotBaseline>();
for (const slot of EVENT_SLOTS) {
  baseline.set(slot.type, {
    implemented: slot.implemented,
    ownerLine: slot.ownerLine,
    reason: slot.reason,
    handler: slot.handler ?? null,
  });
}

/** 已被领域线改写过的槽位 type（clearDomainEvents 只复原这些，避免误动未登记槽位）。 */
const touched = new Set<number>();

function assertType(type: number, line: string): void {
  if (!Number.isInteger(type) || type < 1 || type > 33) {
    throw new Error('domain "' + line + '" registers event type out of range: ' + type);
  }
}

function assertHandler(type: number, line: string, handler: unknown): void {
  if (typeof handler !== "function") {
    throw new Error('domain "' + line + '" handler for type ' + type + " must be a function");
  }
}

function assertApplier(type: number, line: string, applier: unknown): void {
  if (typeof applier !== "function") {
    throw new Error('domain "' + line + '" applier for type ' + type + " must be a function");
  }
}

function slotOfType(type: number) {
  const slot = EVENT_SLOTS.find((s) => s.type === type);
  if (!slot) throw new Error("event slot missing for type: " + type);
  return slot;
}

/**
 * 登记一条领域线的处理器与结算器，并把槽位元信息改为已实现。
 * 重复登记同一 domain 幂等；同一槽位被后一条线登记时以最后一次为准（ownerLine 随之改写）。
 */
export function registerDomainEvents(domain: DomainEvents): DomainRegistrationResult {
  if (!domain || typeof domain !== "object") throw new Error("domain registration must be an object");
  const line = domain.line;
  if (typeof line !== "string" || line.trim() === "") throw new Error("domain registration requires a non-empty line name");
  const handlers = domain.handlers ?? {};
  const appliers = domain.appliers ?? {};
  if (typeof handlers !== "object" || handlers === null) throw new Error('domain "' + line + '" handlers must be an object');
  if (typeof appliers !== "object" || appliers === null) throw new Error('domain "' + line + '" appliers must be an object');

  const types: number[] = [];
  for (const key of Object.keys(handlers)) {
    const type = Number(key);
    assertType(type, line);
    assertHandler(type, line, (handlers as Record<number, unknown>)[type]);
    types.push(type);
  }
  for (const key of Object.keys(appliers)) {
    const type = Number(key);
    assertType(type, line);
    assertApplier(type, line, (appliers as Record<number, unknown>)[type]);
    if (!types.includes(type)) types.push(type);
  }
  types.sort((a, b) => a - b);

  for (const type of types) {
    const handler = (handlers as Record<number, EventHandler | undefined>)[type];
    const applier = (appliers as Record<number, EventApplier | undefined>)[type];
    if (handler) setEventHandler(type, handler);
    if (applier) setEventApplier(type, applier);
    const slot = slotOfType(type);
    slot.implemented = true;
    slot.ownerLine = line;
    slot.reason = "";
    if (handler) slot.handler = handler;
    touched.add(type);
  }
  return { line, types };
}

/**
 * 清理领域线登记：登记过的槽位复原为基线元信息，处理器与结算器一并复原
 * （内置槽位回到 handlers.ts 的默认实现，未实现槽位回到「无处理器」）。
 * 供测试隔离与集成回滚使用；未登记过时为空操作。
 */
export function clearDomainEvents(): void {
  for (const type of Array.from(touched)) {
    const base = baseline.get(type);
    if (base) {
      const slot = slotOfType(type);
      slot.implemented = base.implemented;
      slot.ownerLine = base.ownerLine;
      slot.reason = base.reason;
      slot.handler = base.handler;
    }
    clearEventHandler(type);
    clearEventApplier(type);
  }
  touched.clear();
}

/** 当前仍处于领域线登记状态的槽位 type（升序）。 */
export function registeredDomainTypes(): number[] {
  return Array.from(touched).sort((a, b) => a - b);
}

/** 某槽位当前挂的结算器（测试与集成检查用）。 */
export function domainApplierOf(type: number): EventApplier | null {
  return getEventApplier(type);
}
