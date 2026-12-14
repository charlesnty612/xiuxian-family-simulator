/**
 * 存档导出/导入（43 分键整包，不新增存档分键、不改 SaveStore 语义）。
 *
 * 格式：{ format: "xxsj-save", version: 1, exportedAt, keys: { <分表名>: "<该键原始 JSON 字符串>" } }
 * 只搬 xxsj_ 前缀的 43 个分键；导入前校验格式、版本与键集合，任一不符整包拒绝（fail-closed），
 * 不做部分写入，避免半套存档落盘。
 */
import { SAVE_GAME_KEY, SAVE_KEYS, saveStorageKey } from "../core/saveKeys.js";
import type { KeyValueStorage } from "../core/storage.js";

export const SAVE_EXPORT_FORMAT = "xxsj-save";
export const SAVE_EXPORT_VERSION = 1;

export interface SaveExport {
  format: string;
  version: number;
  exportedAt: number;
  keys: Record<string, string>;
}

export type ParseResult =
  | { ok: true; data: SaveExport }
  | { ok: false; reason: string };

const KEY_SET = new Set<string>(SAVE_KEYS);

/** 从存储读出 43 分键（跳过空串），返回可序列化对象；一个键都没有时返回 null。 */
export function exportSave(storage: KeyValueStorage, now: number = Date.now()): SaveExport | null {
  const keys: Record<string, string> = {};
  for (const key of SAVE_KEYS) {
    const raw = storage.getItem(saveStorageKey(key));
    if (typeof raw === "string" && raw.length > 0) keys[key] = raw;
  }
  if (Object.keys(keys).length === 0) return null;
  return { format: SAVE_EXPORT_FORMAT, version: SAVE_EXPORT_VERSION, exportedAt: now, keys };
}

export function serializeSave(data: SaveExport): string {
  return JSON.stringify(data, null, 2);
}

/** 解析并校验；失败给玩家可读原因。 */
export function parseSaveExport(text: unknown): ParseResult {
  if (typeof text !== "string" || text.trim() === "") return { ok: false, reason: "文件是空的。" };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: "不是有效的存档文件（JSON 解析失败）。" };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, reason: "不是有效的存档文件。" };
  const obj = raw as Record<string, unknown>;
  if (obj.format !== SAVE_EXPORT_FORMAT) return { ok: false, reason: "不是本游戏的存档文件。" };
  if (obj.version !== SAVE_EXPORT_VERSION) return { ok: false, reason: "存档版本不兼容：本机只支持版本 " + SAVE_EXPORT_VERSION + "。" };
  const keys = obj.keys;
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) return { ok: false, reason: "存档缺少分表数据。" };
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(keys as Record<string, unknown>)) {
    if (!KEY_SET.has(key)) return { ok: false, reason: "存档里有未知分表：" + key + "。" };
    if (typeof value !== "string" || value.length === 0) return { ok: false, reason: "分表 " + key + " 数据为空。" };
    try {
      JSON.parse(value);
    } catch {
      return { ok: false, reason: "分表 " + key + " 数据损坏。" };
    }
    out[key] = value;
  }
  if (Object.keys(out).length === 0) return { ok: false, reason: "存档没有任何分表数据。" };
  return {
    ok: true,
    data: { format: SAVE_EXPORT_FORMAT, version: SAVE_EXPORT_VERSION, exportedAt: Number(obj.exportedAt) || 0, keys: out },
  };
}

/** 写入 43 分键（只覆盖存档里出现的键）；返回写入个数。 */
export function importSave(storage: KeyValueStorage, data: SaveExport): { ok: boolean; written: number; reason?: string } {
  const parsed = parseSaveExport(serializeSave(data));
  if (!parsed.ok) return { ok: false, written: 0, reason: parsed.reason };
  let written = 0;
  for (const [key, value] of Object.entries(parsed.data.keys)) {
    storage.setItem(saveStorageKey(key as (typeof SAVE_KEYS)[number]), value);
    written += 1;
  }
  return { ok: true, written };
}

void SAVE_GAME_KEY;
