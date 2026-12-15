/**
 * 第 14 轮：缘分相遇「对方资质卡」的只读视图模型（纯函数，不碰存档、不消耗随机）。
 *
 * 配偶在婚礼末步 settleWedding 才 createRole，相遇/婚礼包只通过 payload.details.spouse
 * 携带 SpouseSpec；因此卡片只读这个快照，不查 roleInfo1、也不把配偶塞进 roleIds。
 * 展示字段与婚后真人同源（同一套 lz_realm / lz_body / lz_stamp / lz_flair 表查找），
 * 绝不展示 dxId / dxRoll / encounterId / correct / answers / rerolls 等内部骰点。
 * 旧包或手造包缺 spouse 时返回 null（不渲染卡片、不抛错）。
 */
import { defaultGameConfig, type GameConfig } from "../../../core/configRuntime.js";
import type { EventPacket } from "../../../core/events/types.js";
import type { AvatarRoleInput } from "../../assets/index.js";
import { formatNumber } from "../../components/index.js";

export interface SpouseCardView {
  name: string;
  sexText: string;
  ageText: string;
  realmName: string;
  tianzText: string;
  /** 天资档区间提示（lz_flair 缺行时为空串）。 */
  tianzTierText: string;
  bodyText: string;
  stampText: string;
  zhuyan: boolean;
  avatar: AvatarRoleInput;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 单行查表：缺表 / 缺行 / 脏配置一律回落 undefined，不抛错。 */
function safeRow(config: GameConfig | undefined | null, table: string, id: number): Record<string, unknown> | undefined {
  if (!config || !Number.isFinite(id) || id <= 0) return undefined;
  try {
    const row = config.row(table, id) as unknown;
    return row && typeof row === "object" && !Array.isArray(row) ? (row as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** 相遇步（type 1 / stage meet）才出卡；缺 spouse 或非相遇步返回 null。 */
export function spouseCardOf(
  packet: EventPacket | null | undefined,
  config: GameConfig = defaultGameConfig,
): SpouseCardView | null {
  if (!packet || packet.type !== 1) return null;
  const d = (packet.payload?.details ?? {}) as Record<string, unknown>;
  if (d.stage !== "meet") return null;
  const sp = d.spouse as Record<string, unknown> | undefined;
  if (!sp || typeof sp !== "object" || Array.isArray(sp)) return null;

  const name = (str(sp.xing) + str(sp.ming)).trim() || "有缘人";

  const sex = num(sp.sex);
  const sexText = sex === 2 ? "女" : sex === 1 ? "男" : "未知";

  const rawAge = typeof sp.age === "number" && Number.isFinite(sp.age) ? Math.trunc(sp.age) : -1;
  const ageText = rawAge >= 0 ? rawAge + " 岁" : "未知";
  const zhuyan = num(sp.zhuyan) > 0;

  const realmRow = safeRow(config, "lz_realm", num(sp.jinjie));
  const realmName = str(realmRow?.name) || "未知境界";

  const bodyId = num(sp.body);
  const bodyRow = safeRow(config, "lz_body", bodyId);
  const bodyText =
    bodyId <= 0
      ? "暂无灵根"
      : bodyRow && str(bodyRow.name)
        ? str(bodyRow.name) + "（" + num(bodyRow.grade) + " 品 · " + num(bodyRow.lv) + " 级灵根）"
        : "灵根（暂无资料）";

  const stampId = num(sp.stamp);
  const stampRow = safeRow(config, "lz_stamp", stampId);
  const stampText =
    stampId <= 0
      ? "尚未觉醒"
      : stampRow && str(stampRow.name)
        ? str(stampRow.name) + "（" + num(stampRow.grade) + " 品）"
        : "印记（暂无资料）";

  const tianzText = formatNumber(num(sp.tianz));
  const flairRow = safeRow(config, "lz_flair", num(sp.flairId));
  const flairLo = num(flairRow?.flair1);
  const flairHi = num(flairRow?.flair2);
  // 末段天资档常是单值（如 219–219），此时区间提示没有信息量，不显示。
  const tianzTierText = flairRow && flairHi > flairLo ? "区间 " + flairLo + "–" + flairHi : "";

  const rawBuwei = sp.buwei;
  const buwei =
    rawBuwei && typeof rawBuwei === "object" && !Array.isArray(rawBuwei)
      ? (rawBuwei as Record<string, number>)
      : undefined;

  // 预览头像与婚后 createRole 同脸：婚后角色同样带 buwei/zhuyan/sex/age，avatarForRole 优先按 buwei 定变体。
  const avatar: AvatarRoleInput = {
    id: 0,
    sex,
    age: rawAge >= 0 ? rawAge : 18,
    zhuyan: zhuyan ? 1 : 0,
    embryonic: 0,
    ...(buwei ? { buwei } : {}),
  };

  return { name, sexText, ageText, realmName, tianzText, tianzTierText, bodyText, stampText, zhuyan, avatar };
}
