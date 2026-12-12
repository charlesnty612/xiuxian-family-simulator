import type { GameConfig } from "../../core/configRuntime.js";
import type { SaveData } from "../../core/types.js";
import { getGuardRow } from "./tableFallback.js";

/**
 * 顶部资源条取值（原作 SJHomeh.shuaqian 面）：
 * 灵石/仙晶/推演点/神源取 base 对应字段，黑曜宝玉取 dazhenInfo.num。
 */

export type ResourceKey = "gold" | "diamond" | "tuiyan" | "shenyuan" | "dazhen";

export interface ResourceView {
  key: ResourceKey;
  label: string;
  value: number;
}

function finiteOr0(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function getResourceView(data: SaveData): ResourceView[] {
  return [
    { key: "gold", label: "灵石", value: finiteOr0(data.base.gold) },
    { key: "diamond", label: "仙晶", value: finiteOr0(data.base.diamond) },
    { key: "tuiyan", label: "推演点", value: finiteOr0(data.base.tuiyan) },
    { key: "shenyuan", label: "神源", value: finiteOr0(data.base.shenyuan) },
    { key: "dazhen", label: "黑曜宝玉", value: finiteOr0(data.dazhenInfo?.num) },
  ];
}

export interface TotemView {
  guardId: number;
  guardName: string;
  lv: number;
  exp: number;
  titId: number;
  titleName: string;
  star: number;
  grade: number;
  impetus: number;
}

/** 图腾与评价入口的展示数据：图腾名+等级（jzttInfo）与家族评价阶（lz_clan_title）。 */
export function getTotemView(data: SaveData, config: GameConfig): TotemView {
  const guardId = finiteOr0(data.jzttInfo?.id);
  const guard = guardId > 0 ? getGuardRow(config, guardId) : undefined;
  const titId = finiteOr0(data.shijiaInfo?.titId) || 1;
  let titleName = "";
  let star = 0;
  let grade = 0;
  try {
    const row = config.row("lz_clan_title", titId) as unknown as Record<string, unknown> | undefined;
    if (row) {
      titleName = typeof row.title === "string" ? row.title : "";
      star = finiteOr0(row.star);
      grade = finiteOr0(row.grade);
    }
  } catch {
    // 评价表不可用时入口仍可展示图腾面
  }
  return {
    guardId,
    guardName: guard?.name || (guardId > 0 ? "图腾" : "未立图腾"),
    lv: finiteOr0(data.jzttInfo?.lv) || 1,
    exp: finiteOr0(data.jzttInfo?.exp),
    titId,
    titleName,
    star,
    grade,
    impetus: finiteOr0(data.shijiaInfo?.impetus),
  };
}

export function formatCount(n: number): string {
  const v = Number.isFinite(n) ? Math.floor(n) : 0;
  return v.toLocaleString("en-US");
}
