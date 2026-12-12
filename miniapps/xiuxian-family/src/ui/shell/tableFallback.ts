import lzGuardJson from "../../data/generated/tables/lz_guard.json";
import lzOpenJson from "../../data/generated/tables/lz_open.json";
import type { GameConfig } from "../../core/configRuntime.js";

/**
 * lz_open / lz_guard 的查表入口：优先走 configRuntime（契约 §4）；
 * 当前 configRuntime 的注册子集尚未包含这两张表（冻结文件，待 Bunny 集成时登记），
 * 登记前回落到生成表 JSON 本身（同一份真实表数据，不是手抄数值）。
 * Bunny 集成登记后本回落自然失效，行为不变。见回传集成清单。
 */

export interface OpenRow {
  id: number;
  type: number;
  name: string;
  num: number;
  img?: string;
  des?: string;
}

export interface GuardRow {
  id: number;
  name: string;
  img?: string;
}

function jsonRows(json: unknown): Array<Record<string, unknown>> {
  const t = json as { rows?: unknown };
  if (!Array.isArray(t.rows)) return [];
  return t.rows as Array<Record<string, unknown>>;
}

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function normalizeOpenRow(raw: Record<string, unknown>): OpenRow | null {
  const id = raw.id;
  if (typeof id !== "number" || !Number.isFinite(id)) return null;
  const row: OpenRow = {
    id,
    type: numOf(raw.type),
    name: typeof raw.name === "string" ? raw.name : "",
    num: numOf(raw.num),
  };
  if (typeof raw.img === "string") row.img = raw.img;
  if (typeof raw.des === "string") row.des = raw.des;
  return row;
}

function normalizeGuardRow(raw: Record<string, unknown>): GuardRow | null {
  const id = raw.id;
  if (typeof id !== "number" || !Number.isFinite(id)) return null;
  const row: GuardRow = { id, name: typeof raw.name === "string" ? raw.name : "" };
  if (typeof raw.img === "string") row.img = raw.img;
  return row;
}

const FALLBACK_OPEN_ROWS: OpenRow[] = jsonRows(lzOpenJson).flatMap((r) => {
  const n = normalizeOpenRow(r);
  return n ? [n] : [];
});

const FALLBACK_GUARD_ROWS: GuardRow[] = jsonRows(lzGuardJson).flatMap((r) => {
  const n = normalizeGuardRow(r);
  return n ? [n] : [];
});

export function getOpenRows(config: GameConfig): OpenRow[] {
  try {
    const rows = config.rows("lz_open") as unknown as Array<Record<string, unknown>>;
    const fromConfig = (rows ?? []).flatMap((r) => {
      const n = normalizeOpenRow(r);
      return n ? [n] : [];
    });
    if (fromConfig.length > 0) return fromConfig;
  } catch {
    // 配置未登记该表时回落生成表
  }
  return FALLBACK_OPEN_ROWS;
}

export function getOpenRow(config: GameConfig, openId: number): OpenRow | undefined {
  return getOpenRows(config).find((r) => r.id === openId);
}

export function getGuardRow(config: GameConfig, guardId: number): GuardRow | undefined {
  try {
    const row = config.row("lz_guard", guardId) as unknown as Record<string, unknown> | undefined;
    if (row) {
      const n = normalizeGuardRow(row);
      if (n) return n;
    }
  } catch {
    // 配置未登记该表时回落生成表
  }
  return FALLBACK_GUARD_ROWS.find((r) => r.id === guardId);
}
