/**
 * 本地配置运行时：按表 id 读取 src/data/generated 的真实原表。
 * 结算代码只经此接口查表，不再手抄第二份常量；生成表文件本身保持只读基线。
 * 原表结构见 XXSJAuntTable.stTableObjectsst：values 按 k1..kN 顺序，
 * objs 为按分组键分好的子列表，xxTablegt(id) 查 k{id}，xxTablegt(id,idx>=0) 查 objs[id][idx]。
 */
import generatedIndex from "../data/generated/index.json";
import lzFlair from "../data/generated/tables/lz_flair.json";
import lzNumcd from "../data/generated/tables/lz_numcd.json";
import lzRealm from "../data/generated/tables/lz_realm.json";
import lzBody from "../data/generated/tables/lz_body.json";
import lzStamp from "../data/generated/tables/lz_stamp.json";
import lzGas from "../data/generated/tables/lz_gas.json";
import lzGather from "../data/generated/tables/lz_gather.json";
import lzDougie from "../data/generated/tables/lz_dougie.json";
import lzDongtian from "../data/generated/tables/lz_dongtian.json";
import lzJiedan from "../data/generated/tables/lz_jiedan.json";
import lzVein from "../data/generated/tables/lz_vein.json";
import lzLingwen from "../data/generated/tables/lz_lingwen.json";
import lzWbch from "../data/generated/tables/lz_wbch.json";
import lzPeak from "../data/generated/tables/lz_peak.json";
import lzEstate from "../data/generated/tables/lz_estate.json";
import lzGongUp from "../data/generated/tables/lz_gong_up.json";
import lzGong from "../data/generated/tables/lz_gong.json";
import lzNuptial from "../data/generated/tables/lz_nuptial.json";
import lzChild from "../data/generated/tables/lz_child.json";
import lzDz from "../data/generated/tables/lz_dz.json";
import lzClanTitle from "../data/generated/tables/lz_clan_title.json";
import lzGuardLv from "../data/generated/tables/lz_guard_lv.json";
import lzShenwu from "../data/generated/tables/lz_shenwu.json";
import lzName from "../data/generated/tables/lz_name.json";
import lzLilian from "../data/generated/tables/lz_lilian.json";
import lzEventRate from "../data/generated/tables/lz_event_rate.json";
import lzSmzdAward from "../data/generated/tables/lz_smzd_award.json";
import lzProp from "../data/generated/tables/lz_prop.json";
import lzOpen from "../data/generated/tables/lz_open.json";
import lzGuard from "../data/generated/tables/lz_guard.json";
import lzEstateUnlock from "../data/generated/tables/lz_estate_unlock.json";
import lzTraining from "../data/generated/tables/lz_training.json";
import lzBath from "../data/generated/tables/lz_bath.json";
import lzPromote from "../data/generated/tables/lz_promote.json";
import lzEat from "../data/generated/tables/lz_eat.json";
import lzDameng from "../data/generated/tables/lz_dameng.json";
import lzInfer from "../data/generated/tables/lz_infer.json";
import lzPrezzie from "../data/generated/tables/lz_prezzie.json";
import lzSayings from "../data/generated/tables/lz_sayings.json";
import lzGatherNum from "../data/generated/tables/lz_gather_num.json";
import lzDongtianNum from "../data/generated/tables/lz_dongtian_num.json";
import lzFrist from "../data/generated/tables/lz_frist.json";
import lzGeneration from "../data/generated/tables/lz_generation.json";
import lzRelation from "../data/generated/tables/lz_relation.json";
import lzPoRelation from "../data/generated/tables/lz_po_relation.json";
import lzBao from "../data/generated/tables/lz_bao.json";
import lzAlchemist from "../data/generated/tables/lz_alchemist.json";
import lzTalisman from "../data/generated/tables/lz_talisman.json";
import lzRefiner from "../data/generated/tables/lz_refiner.json";
import lzEnmityClan from "../data/generated/tables/lz_enmity_clan.json";
// P1 第二批集成补登（2026-12-12）：此前各线直接 import 生成表 JSON 回落，登记后统一走 config 正道
import lzGongBuy from "../data/generated/tables/lz_gong_buy.json";
import lzEstateEvent from "../data/generated/tables/lz_estate_event.json";
import lzGuardEvent from "../data/generated/tables/lz_guard_event.json";
import lzPropGet from "../data/generated/tables/lz_prop_get.json";
import lzTrader from "../data/generated/tables/lz_trader.json";
import lzTrade from "../data/generated/tables/lz_trade.json";
import lzDx from "../data/generated/tables/lz_dx.json";
import lzDxEvent from "../data/generated/tables/lz_dx_event.json";
import lzAwardBao from "../data/generated/tables/lz_award_bao.json";
// P2-A 集成补登（2026-12-13）：宝物/炼丹/制符/灵纹四条线实际依赖、此前未登记的四张表
import lzBaoEvent from "../data/generated/tables/lz_bao_event.json";
import lzPill from "../data/generated/tables/lz_pill.json";
import lzTally from "../data/generated/tables/lz_tally.json";
import lzLingwensj from "../data/generated/tables/lz_lingwensj.json";
// P2-B 集成补登（2026-12-13）：对手家族 / 历练掉落 / 战斗类事件实际依赖、此前未登记的六张表
import lzEnmityMember from "../data/generated/tables/lz_enmity_member.json";
import lzLilianAward from "../data/generated/tables/lz_lilian_award.json";
import lzChita from "../data/generated/tables/lz_chita.json";
import lzDuel from "../data/generated/tables/lz_duel.json";
import lzEvil from "../data/generated/tables/lz_evil.json";
import lzEvilType from "../data/generated/tables/lz_evil_type.json";
// P2-C 集成补登（2026-12-13）：成就 / 签到 / 乾坤宝箱 / 邮件四系统实际依赖、此前未登记的四张表
import lzMarvel from "../data/generated/tables/lz_marvel.json";
import lzQian from "../data/generated/tables/lz_qian.json";
import lzDati from "../data/generated/tables/lz_dati.json";
import lzGonggao from "../data/generated/tables/lz_gonggao.json";
import type { DayStepProvider, DayStepContext } from "./clock.js";

export type ConfigRow = Record<string, unknown> & { id: number };
export type TableName = keyof typeof generatedIndex.tables;

interface RawTable { table: string; fields: string[]; rows: ConfigRow[] }

function asRaw(v: unknown): RawTable {
  const t = v as RawTable;
  return { table: t.table, fields: t.fields, rows: t.rows };
}

const RAW_TABLES: Record<string, RawTable> = {
  lz_flair: asRaw(lzFlair),
  lz_numcd: asRaw(lzNumcd),
  lz_realm: asRaw(lzRealm),
  lz_body: asRaw(lzBody),
  lz_stamp: asRaw(lzStamp),
  lz_gas: asRaw(lzGas),
  lz_gather: asRaw(lzGather),
  lz_dougie: asRaw(lzDougie),
  lz_dongtian: asRaw(lzDongtian),
  lz_jiedan: asRaw(lzJiedan),
  lz_vein: asRaw(lzVein),
  lz_lingwen: asRaw(lzLingwen),
  lz_wbch: asRaw(lzWbch),
  lz_peak: asRaw(lzPeak),
  lz_estate: asRaw(lzEstate),
  lz_gong_up: asRaw(lzGongUp),
  lz_gong: asRaw(lzGong),
  lz_nuptial: asRaw(lzNuptial),
  lz_child: asRaw(lzChild),
  lz_dz: asRaw(lzDz),
  lz_clan_title: asRaw(lzClanTitle),
  lz_guard_lv: asRaw(lzGuardLv),
  lz_shenwu: asRaw(lzShenwu),
  lz_name: asRaw(lzName),
  lz_lilian: asRaw(lzLilian),
  lz_event_rate: asRaw(lzEventRate),
  lz_smzd_award: asRaw(lzSmzdAward),
  lz_prop: asRaw(lzProp),
  // P1 集成补登（2026-12-12）：各线实际依赖表，此前走生成表 JSON 回落，登记后走 config 正道
  lz_open: asRaw(lzOpen),
  lz_guard: asRaw(lzGuard),
  lz_estate_unlock: asRaw(lzEstateUnlock),
  lz_training: asRaw(lzTraining),
  lz_bath: asRaw(lzBath),
  lz_promote: asRaw(lzPromote),
  lz_eat: asRaw(lzEat),
  lz_dameng: asRaw(lzDameng),
  lz_infer: asRaw(lzInfer),
  lz_prezzie: asRaw(lzPrezzie),
  lz_sayings: asRaw(lzSayings),
  lz_gather_num: asRaw(lzGatherNum),
  lz_dongtian_num: asRaw(lzDongtianNum),
  lz_frist: asRaw(lzFrist),
  lz_generation: asRaw(lzGeneration),
  lz_relation: asRaw(lzRelation),
  lz_po_relation: asRaw(lzPoRelation),
  lz_bao: asRaw(lzBao),
  lz_alchemist: asRaw(lzAlchemist),
  lz_talisman: asRaw(lzTalisman),
  lz_refiner: asRaw(lzRefiner),
  lz_enmity_clan: asRaw(lzEnmityClan),
  // P1 第二批领域事件与婚育线实际依赖的九张表（hasFullBaseline 只比对生成基线的 81 表 / 17693 行，与本清单无关）
  lz_gong_buy: asRaw(lzGongBuy),
  lz_estate_event: asRaw(lzEstateEvent),
  lz_guard_event: asRaw(lzGuardEvent),
  lz_prop_get: asRaw(lzPropGet),
  lz_trader: asRaw(lzTrader),
  lz_trade: asRaw(lzTrade),
  lz_dx: asRaw(lzDx),
  lz_dx_event: asRaw(lzDxEvent),
  lz_award_bao: asRaw(lzAwardBao),
  // P2-A 集成补登：宝物事件表、丹方表、符箓表、灵纹随机档表（字段与生成表一致，只读）
  lz_bao_event: asRaw(lzBaoEvent),
  lz_pill: asRaw(lzPill),
  lz_tally: asRaw(lzTally),
  lz_lingwensj: asRaw(lzLingwensj),
  // P2-B 集成补登：对手家族成员池、历练掉落段、猎兽 / 切磋 / 除恶的敌人表
  lz_enmity_member: asRaw(lzEnmityMember),
  lz_lilian_award: asRaw(lzLilianAward),
  lz_chita: asRaw(lzChita),
  lz_duel: asRaw(lzDuel),
  lz_evil: asRaw(lzEvil),
  lz_evil_type: asRaw(lzEvilType),
  // P2-C 集成补登：成就阈值表、签到奖励表、乾坤宝箱答题表、公告表
  lz_marvel: asRaw(lzMarvel),
  lz_qian: asRaw(lzQian),
  lz_dati: asRaw(lzDati),
  lz_gonggao: asRaw(lzGonggao),
};

export interface GameConfig {
  /** 按行 id 查表（原作 xxTablegt(id)）；缺行返回 undefined，不抛错。 */
  row<T extends ConfigRow = ConfigRow>(table: string, id: number): T | undefined;
  /** 表的全部行（原作 values），顺序与生成表 rows 一致。 */
  rows<T extends ConfigRow = ConfigRow>(table: string): readonly T[];
  /** 按谓词过滤行（原作 values.find/filter 的等价面）。 */
  where<T extends ConfigRow = ConfigRow>(table: string, pred: (row: T) => boolean): T[];
  /** 按分组键取子列表（原作 objs[key]，如 lz_dz 按 type、lz_peak 按 id 全等级）。 */
  group<T extends ConfigRow = ConfigRow>(table: string, key: string | number, field: string): readonly T[];
  /** 分组子列表的第 idx 行（原作 xxTablegt(key, idx)）。 */
  groupRow<T extends ConfigRow = ConfigRow>(table: string, key: string | number, field: string, idx: number): T | undefined;
  /** 已注册表名（生成表 81 表清单中的结算已接入子集）。 */
  tableNames(): string[];
  /** 生成表 81 表 / 17693 行基线是否完整（运行时自检）。 */
  hasFullBaseline(): boolean;
}

export function parseNeed(v: unknown): number[] {
  if (typeof v === "string" && v.includes("|")) return v.split("|").map((s) => parseInt(s, 10));
  if (typeof v === "number") return [v];
  return [];
}

export function createGameConfig(): GameConfig {
  const byTable = new Map<string, RawTable>();
  const byId = new Map<string, Map<number, ConfigRow>>();
  const groups = new Map<string, Map<string, ConfigRow[]>>();
  for (const [name, raw] of Object.entries(RAW_TABLES)) {
    byTable.set(name, raw);
    const m = new Map<number, ConfigRow>();
    for (const r of raw.rows) m.set(r.id, r);
    byId.set(name, m);
  }
  function groupList(table: string, key: string | number, field: string): ConfigRow[] {
    const gk = table + "::" + field;
    let gm = groups.get(gk);
    if (!gm) {
      gm = new Map<string, ConfigRow[]>();
      const raw = byTable.get(table);
      if (raw) {
        for (const r of raw.rows) {
          const k = String(r[field]);
          const arr = gm.get(k) ?? [];
          arr.push(r);
          gm.set(k, arr);
        }
      }
      groups.set(gk, gm);
    }
    return gm.get(String(key)) ?? [];
  }
  return {
    row(table, id) {
      return byId.get(table)?.get(id) as never;
    },
    rows(table) {
      return (byTable.get(table)?.rows ?? []) as never;
    },
    where(table, pred) {
      return (byTable.get(table)?.rows ?? []).filter(pred as never) as never;
    },
    group(table, key, field) {
      return groupList(table, key, field) as never;
    },
    groupRow(table, key, field, idx) {
      const list = groupList(table, key, field);
      return (idx >= 0 && idx < list.length ? list[idx] : undefined) as never;
    },
    tableNames() {
      return [...byTable.keys()];
    },
    hasFullBaseline() {
      const idx = generatedIndex as unknown as { totalTables: number; totalRows: number };
      return idx.totalTables === 81 && idx.totalRows === 17693;
    },
  };
}

export const defaultGameConfig: GameConfig = createGameConfig();

/** 真实 lz_numcd 日步长提供者（替换 LinearDayStepProvider 默认值）。 */
export class NumcdDayStepProvider implements DayStepProvider {
  constructor(private readonly config: GameConfig = defaultGameConfig) {}
  /** 活人数（不含胚胎由调用方保证）→ 命中行；找不到回退 values[0]（原作 sjTimeNumCd）。 */
  rowFor(aliveCount: number): ConfigRow {
    const rows = this.config.rows("lz_numcd") as unknown as Array<{ num1: number; num2: number; cd: number }>;
    const hit = rows.find((r) => r.num1 <= aliveCount && aliveCount <= r.num2);
    return (hit ?? rows[0]) as unknown as ConfigRow;
  }
  /** 厘秒步长：cd*100；qTime>0 时原作乘数 50 而非 100（等效两倍），由时钟速度层另行表达时勿重复。 */
  dayStepCentiseconds(ctx: DayStepContext): number {
    const row = this.rowFor(ctx.aliveCount) as unknown as { cd: number };
    return Math.round(row.cd * 100);
  }
  /** 含加速口径的 base.sec（厘秒）：qTime>0 得 cd*50，否则 cd*100。 */
  secFor(aliveCount: number, qTime: number): number {
    const row = this.rowFor(aliveCount) as unknown as { cd: number };
    return Math.round(row.cd * (qTime > 0 ? 50 : 100));
  }
}

export const defaultDayStepProviderFromConfig: DayStepProvider = new NumcdDayStepProvider(defaultGameConfig);
