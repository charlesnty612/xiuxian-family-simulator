import { useState } from "react";
import type { CSSProperties } from "react";
import type { SaveData } from "../../core/types.js";
import { totalMonthsOf } from "../shell/unlock.js";

/**
 * 时间加速卡（shell.jiasu，原作 WJiasu：openId 100010、总月数 20 解锁、
 * 耗 10 仙晶（资源 2）、infoOt.qTime=1,800,000ms＝30 分钟、期间日步长减半即 2 倍速）。
 *
 * - 成本/时长常量与 GameSession 的原作口径导出（同名）保持一致；此处先本地声明，原因是
 *   GameSession 正由负责人在并行施工期修改，窗口不依赖其在途导出，避免半成品模块拖住本窗的
 *   类型检查与单测（数值以契约 §5.3 与 WJiasu 为准：10 仙晶、1,800,000ms）。
 * - 购买优先走宿主注入的 ctx.activateAcceleration?.()（GameSession.tryActivateAcceleration：
 *   扣费＋qTime＋倍率＋落盘＋重复拦截）。仅当该回调不存在时才走本地兜底 applyLocalAcceleration，
 *   只扣费与置 qTime（不做 qTime 递减，倍率与到期恢复由 GameSession 负责）；
 *   回调存在但返回 false 时只提示失败，不另行扣费。
 * - 总月数口径复用 shell/unlock.totalMonthsOf，与功能栏解锁同一套算法。
 */

export interface JiasuWindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
  activateAcceleration?: () => boolean;
}

export interface AccelerationCheck {
  ok: boolean;
  reason: string;
}

/** 解锁门槛（lz_open 100010 的 num）。 */
export const ACCELERATION_UNLOCK_MONTHS = 20;

/** 一次加速消耗的仙晶（WJiasu cost=[2,10]；与 GameSession.ACCELERATION_COST_DIAMOND 同值）。 */
export const ACCELERATION_COST_DIAMOND = 10;

/** 一次加速的时长（ms）：1,800,000＝30 分钟（WJiasu qTime；与 GameSession.ACCELERATION_DURATION_MS 同值）。 */
export const ACCELERATION_DURATION_MS = 1_800_000;

/**
 * A 素材线（src/ui/assets/index.ts）尚未落地：先给与 iconForResource(2) 等价的本地地址
 * （manifest: res_2 → icon/res_2.webp，ART_BASE=/assets/art/）。
 * A 交付后改为 import { iconForResource } from "../assets/index.js" 取 .url 即可（路径以内部约定 §1 为准）。
 */
export const RESOURCE_DIAMOND_ICON = "/assets/art/icon/res_2.webp";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 数值显示：存档里的仙晶可能到 6 位数，加千分位避免看错量级。 */
export function groupAmount(v: unknown): string {
  const n = Math.max(0, Math.trunc(num(v)));
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** 剩余时间 mm:ss（qTime 毫秒；不足 1 秒按 0 秒显示）。 */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(num(ms) / 1000));
  const mm = Math.floor(total / 60);
  const ss = total % 60;
  return String(mm).padStart(2, "0") + ":" + String(ss).padStart(2, "0");
}

/** 四态判定：未解锁 / 进行中 / 仙晶不足 / 可购买（原作 WJiasu 拦截口径）。 */
export function canActivateAcceleration(data: SaveData, totalMonths: number): AccelerationCheck {
  const months = Math.floor(num(totalMonths));
  if (months < ACCELERATION_UNLOCK_MONTHS) {
    return { ok: false, reason: "未解锁：总月数需达到 " + ACCELERATION_UNLOCK_MONTHS + "（当前 " + months + "）" };
  }
  const qTime = num(data.infoOt.qTime);
  if (qTime > 0) {
    return { ok: false, reason: "进行中：加速还剩 " + formatRemaining(qTime) + "，到期后才能再次购买" };
  }
  const diamond = num(data.base.diamond);
  if (diamond < ACCELERATION_COST_DIAMOND) {
    return { ok: false, reason: "仙晶不足：需 " + ACCELERATION_COST_DIAMOND + "，当前 " + groupAmount(diamond) };
  }
  return {
    ok: true,
    reason: "可购买：消耗 " + ACCELERATION_COST_DIAMOND + " 仙晶，" + Math.round(ACCELERATION_DURATION_MS / 60000) + " 分钟内日步长减半（2 倍速）",
  };
}

/**
 * 本地兜底购买（宿主没有 activateAcceleration 时用）：qTime>0 或仙晶不足返回 false 且不改档，
 * 成功则扣 ACCELERATION_COST_DIAMOND 并置 qTime。只落存档字段，不含倍率/到期恢复。
 */
export function applyLocalAcceleration(data: SaveData): boolean {
  if (num(data.infoOt.qTime) > 0) return false;
  const diamond = num(data.base.diamond);
  if (diamond < ACCELERATION_COST_DIAMOND) return false;
  data.base.diamond = diamond - ACCELERATION_COST_DIAMOND;
  data.infoOt.qTime = ACCELERATION_DURATION_MS;
  return true;
}

/** 三态标签（未解锁 / 进行中 / 可购买，余额不足归到可购买态里的禁用说明）。 */
export function accelerationStateLabel(check: AccelerationCheck): string {
  if (check.ok) return "可购买";
  if (check.reason.startsWith("未解锁")) return "未解锁";
  if (check.reason.startsWith("进行中")) return "进行中";
  return "仙晶不足";
}

const pStyle: CSSProperties = { fontSize: 14, lineHeight: 1.7, color: "#4d4230", margin: "0 0 10px" };
const rowStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", border: "1px solid #eee3c8", borderRadius: 6, marginBottom: 8, background: "#fffdf6" };
const btnStyle: CSSProperties = { minHeight: 44, minWidth: 44, padding: "10px 18px", borderRadius: 8, border: "1px solid #b8a678", background: "#fffdf6", cursor: "pointer", fontFamily: "inherit", fontSize: 15 };
const primaryStyle: CSSProperties = { ...btnStyle, background: "#e8d9ae", fontWeight: 600 };
const disabledStyle: CSSProperties = { ...btnStyle, opacity: 0.55, cursor: "default" };
const iconStyle: CSSProperties = { display: "block", width: 22, height: 22, objectFit: "contain" };

export function JiasuWindow({ ctx }: { ctx: JiasuWindowContext }) {
  const data = ctx.data;
  const [message, setMessage] = useState<string>("");
  const months = totalMonthsOf(data);
  const qTime = num(data.infoOt.qTime);
  const check = canActivateAcceleration(data, months);
  const state = accelerationStateLabel(check);

  const buy = (): void => {
    // 用最新数据再判一次，避免渲染到点击之间状态已变（如别处已扣费）时重复扣。
    const fresh = canActivateAcceleration(ctx.data, totalMonthsOf(ctx.data));
    if (!fresh.ok) {
      setMessage(fresh.reason);
      return;
    }
    // 优先走宿主回调（已落地 tryActivateAcceleration 后由 B 线接上）；仅回调不存在时走本地兜底。
    if (typeof ctx.activateAcceleration === "function") {
      setMessage(
        ctx.activateAcceleration()
          ? "加速已开启：" + Math.round(ACCELERATION_DURATION_MS / 60000) + " 分钟内日步长减半（2 倍速），到期自动恢复。"
          : "加速开启失败：余额不足或已在加速中，请稍后再试。",
      );
      return;
    }
    let applied = false;
    ctx.mutate(() => {
      applied = applyLocalAcceleration(ctx.data);
    });
    setMessage(
      applied
        ? "加速已开启：已扣 " + ACCELERATION_COST_DIAMOND + " 仙晶，剩余时间置为 " + Math.round(ACCELERATION_DURATION_MS / 60000) + " 分钟。"
        : "加速开启失败：请检查仙晶与剩余时间。",
    );
  };

  return (
    <section aria-label="时间加速" data-testid="jiasu-window">
      <p style={pStyle} data-testid="jiasu-state">
        {"状态：" + state + "。" + check.reason.replace(/^[^：]*：/, "")}
      </p>
      <div style={rowStyle}>
        <img src={RESOURCE_DIAMOND_ICON} alt="仙晶" width={22} height={22} style={iconStyle} data-testid="jiasu-icon" />
        <span>仙晶</span>
        <b data-testid="jiasu-diamond">{groupAmount(data.base.diamond)}</b>
        <span style={{ color: "#8a7a52" }}>{"（本次消耗 " + ACCELERATION_COST_DIAMOND + "）"}</span>
      </div>
      <div style={rowStyle}>
        <span>剩余加速</span>
        <b data-testid="jiasu-remaining">{qTime > 0 ? formatRemaining(qTime) : "未开启"}</b>
      </div>
      <p style={pStyle} data-testid="jiasu-unlock">
        {"解锁进度：" + months + " / " + ACCELERATION_UNLOCK_MONTHS + " 个月"}
      </p>
      <p style={pStyle}>
        {"消耗 " + ACCELERATION_COST_DIAMOND + " 仙晶，开启后 " + Math.round(ACCELERATION_DURATION_MS / 60000) + " 分钟内日步长减半即 2 倍速；加速中重复购买会被拦截且不重复扣费。"}
      </p>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
        <button type="button" style={btnStyle} data-testid="jiasu-close" onClick={() => ctx.close()}>
          关闭
        </button>
        <button
          type="button"
          style={check.ok ? primaryStyle : disabledStyle}
          data-testid="jiasu-buy"
          disabled={!check.ok}
          onClick={buy}
        >
          {"开启加速（" + ACCELERATION_COST_DIAMOND + " 仙晶）"}
        </button>
      </div>
      {message ? (
        <p style={{ ...pStyle, marginTop: 10, color: "#3f6b45" }} data-testid="jiasu-msg" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
}

export default JiasuWindow;
