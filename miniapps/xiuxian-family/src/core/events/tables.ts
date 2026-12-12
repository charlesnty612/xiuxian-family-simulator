/**
 * 事件小表读取层。
 * 基座 configRuntime 只注册了 28 张表（见其 RAW_TABLES），事件专属小表
 * （lz_training/lz_bath/lz_promote/lz_eat/lz_dameng/lz_infer/lz_prezzie/
 * lz_gas/lz_gather/lz_dougie/lz_jiedan/lz_dongtian/lz_gather_num/
 * lz_dongtian_num/lz_sayings 等）尚未注册。本模块先走 deps.config，
 * 不命中时回退到生成表 JSON 直读（只读基线，不手抄数值）；字段语义与
 * GameConfig 的 row/rows/group 一致。集成时把这些表名补进 configRuntime
 * 的 RAW_TABLES 后，本回退自然失效、无需改调用方（见回传集成清单）。
 */
import type { ConfigRow, GameConfig } from "../configRuntime.js";
import lzTraining from "../../data/generated/tables/lz_training.json";
import lzBath from "../../data/generated/tables/lz_bath.json";
import lzPromote from "../../data/generated/tables/lz_promote.json";
import lzEat from "../../data/generated/tables/lz_eat.json";
import lzDameng from "../../data/generated/tables/lz_dameng.json";
import lzInfer from "../../data/generated/tables/lz_infer.json";
import lzPrezzie from "../../data/generated/tables/lz_prezzie.json";
import lzSayings from "../../data/generated/tables/lz_sayings.json";
import lzGas from "../../data/generated/tables/lz_gas.json";
import lzGather from "../../data/generated/tables/lz_gather.json";
import lzDougie from "../../data/generated/tables/lz_dougie.json";
import lzJiedan from "../../data/generated/tables/lz_jiedan.json";
import lzDongtian from "../../data/generated/tables/lz_dongtian.json";
import lzGatherNum from "../../data/generated/tables/lz_gather_num.json";
import lzDongtianNum from "../../data/generated/tables/lz_dongtian_num.json";

export function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
export function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

interface RawTable { rows: ConfigRow[] }

const JSON_TABLES: Record<string, readonly ConfigRow[]> = {
  lz_training: (lzTraining as unknown as RawTable).rows,
  lz_bath: (lzBath as unknown as RawTable).rows,
  lz_promote: (lzPromote as unknown as RawTable).rows,
  lz_eat: (lzEat as unknown as RawTable).rows,
  lz_dameng: (lzDameng as unknown as RawTable).rows,
  lz_infer: (lzInfer as unknown as RawTable).rows,
  lz_prezzie: (lzPrezzie as unknown as RawTable).rows,
  lz_sayings: (lzSayings as unknown as RawTable).rows,
  lz_gas: (lzGas as unknown as RawTable).rows,
  lz_gather: (lzGather as unknown as RawTable).rows,
  lz_dougie: (lzDougie as unknown as RawTable).rows,
  lz_jiedan: (lzJiedan as unknown as RawTable).rows,
  lz_dongtian: (lzDongtian as unknown as RawTable).rows,
  lz_gather_num: (lzGatherNum as unknown as RawTable).rows,
  lz_dongtian_num: (lzDongtianNum as unknown as RawTable).rows,
};

/** 优先走注入 config（集成注册后即走正道），否则回退生成表直读。 */
export function tableRows<T = ConfigRow>(config: GameConfig, table: string): T[] {
  const fromConfig = config.rows(table) as T[];
  if (fromConfig.length > 0) return fromConfig;
  return ((JSON_TABLES[table] ?? []) as T[]);
}

export function tableRow<T = ConfigRow>(config: GameConfig, table: string, id: number): T | undefined {
  const fromConfig = config.row(table, id) as T | undefined;
  if (fromConfig) return fromConfig;
  return tableRows<T>(config, table).find((r) => (r as ConfigRow).id === id);
}

export function tableWhere<T = ConfigRow>(
  config: GameConfig, table: string, pred: (row: T) => boolean,
): T[] {
  return tableRows<T>(config, table).filter(pred);
}

export function tableGroup<T = ConfigRow>(
  config: GameConfig, table: string, key: string | number, field: string,
): T[] {
  const fromConfig = config.group(table, key, field) as T[];
  if (fromConfig.length > 0) return fromConfig;
  return tableRows<T>(config, table).filter((r) => String((r as unknown as ConfigRow)[field]) === String(key));
}
