import type { WindowDescriptor, WindowGroup } from "./types.js";

/**
 * 注册表发现与形状校验：主界面用 import.meta.glob 读取各线 *.registry.tsx 的
 * windows 导出，经本模块校验后使用；形状不合契约的条目被过滤，绝不抛错。
 * 主界面不写死任何业务窗口清单。
 */

const GROUPS: ReadonlySet<string> = new Set(["修炼", "经营", "对外", "装备", "成员", "系统"]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function validateWindowDescriptor(raw: unknown): WindowDescriptor | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== "string" || raw.id.trim() === "") return null;
  if (typeof raw.title !== "string" || raw.title.trim() === "") return null;
  if (typeof raw.render !== "function") return null;
  if (raw.layer !== undefined && raw.layer !== "window" && raw.layer !== "popup") return null;
  if (raw.modal !== undefined && typeof raw.modal !== "boolean") return null;
  if (raw.dismissible !== undefined && typeof raw.dismissible !== "boolean") return null;
  if (raw.size !== undefined && raw.size !== "sm" && raw.size !== "md" && raw.size !== "lg") return null;
  if (raw.entry !== undefined) {
    if (!isRecord(raw.entry)) return null;
    const e = raw.entry;
    if (typeof e.group !== "string" || !GROUPS.has(e.group)) return null;
    if (typeof e.label !== "string" || e.label.trim() === "") return null;
    if (typeof e.order !== "number" || !Number.isFinite(e.order)) return null;
    if (e.openId !== undefined && (typeof e.openId !== "number" || !Number.isFinite(e.openId))) return null;
    if (e.minMonths !== undefined && (typeof e.minMonths !== "number" || !Number.isFinite(e.minMonths))) return null;
  }
  return raw as unknown as WindowDescriptor;
}

export function collectWindows(modules: Record<string, unknown>): WindowDescriptor[] {
  const out: WindowDescriptor[] = [];
  const seen = new Set<string>();
  for (const mod of Object.values(modules)) {
    if (!isRecord(mod)) continue;
    const list = (mod as Record<string, unknown>).windows;
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const desc = validateWindowDescriptor(raw);
      if (!desc) continue;
      if (seen.has(desc.id)) continue;
      seen.add(desc.id);
      out.push(desc);
    }
  }
  return out;
}

export function buildWindowIndex(descriptors: readonly WindowDescriptor[]): Map<string, WindowDescriptor> {
  const map = new Map<string, WindowDescriptor>();
  for (const d of descriptors) {
    if (!map.has(d.id)) map.set(d.id, d);
  }
  return map;
}

export function findWindowById(descriptors: readonly WindowDescriptor[], id: string): WindowDescriptor | undefined {
  return descriptors.find((d) => d.id === id);
}

/** 按功能栏标签包含关系找窗口（供图腾/评价等顶部入口在不写死 id 的前提下绑定）。 */
export function findWindowByEntryLabel(descriptors: readonly WindowDescriptor[], needle: string): WindowDescriptor | undefined {
  return descriptors.find((d) => d.entry?.label.includes(needle));
}

/**
 * 主屏时间条「图腾」入口（totem-entry）的落点窗口（第 58 批）：先按入口标签找「图腾」窗（奇物祭），
 * 缺位时退回「评价」窗（老兜底，图腾未接入时曾落到评价）；两者都缺返回 undefined（调用方走 toast）。
 */
export function totemEntryWindow(descriptors: readonly WindowDescriptor[]): WindowDescriptor | undefined {
  return findWindowByEntryLabel(descriptors, "图腾") ?? findWindowByEntryLabel(descriptors, "评价");
}

export const WINDOW_GROUPS: readonly WindowGroup[] = ["修炼", "经营", "对外", "装备", "成员", "系统"];
