import { useState, type CSSProperties } from "react";
import type { SaveData } from "../../core/index.js";
import { addConst } from "../../core/settlement.js";
import { parseOfflinePayload } from "../shell/offline.js";

/**
 * 离线结算窗（shell.offline）：payload 由主界面按离开时长算好
 * （见 shell/offline.ts，公式复用 settlement.offlineAward）。
 * 普通领取 1× 发放神源与仙晶；原作「看广告 2 倍」在本机改为本地免费双倍（P3 §5.2），
 * 与 1× 走同一条发放路径（creditOfflineAward），只把数值乘 2，不接广告、不加倍率道具。
 * 类型口径以模块原文为准：WLixian.dealResult 发 [4,神源] 与 [2,仙晶]，
 * XXSJUncleFather.addConst 中类型 2（diamondType）发仙晶（base.diamond）。
 */

export interface OfflineWindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const pStyle: CSSProperties = { fontSize: 14, lineHeight: 1.7, color: "#4d4230", margin: "0 0 10px" };
const awardRowStyle: CSSProperties = { display: "flex", justifyContent: "space-between", padding: "8px 12px", border: "1px solid #eee3c8", borderRadius: 6, marginBottom: 8, background: "#fffdf6" };
const btnStyle: CSSProperties = { minHeight: 44, minWidth: 44, padding: "10px 18px", borderRadius: 6, border: "1px solid #b8a678", background: "#fffdf6", cursor: "pointer", fontFamily: "inherit", fontSize: 14 };
const primaryStyle: CSSProperties = { ...btnStyle, background: "#e8d9ae", fontWeight: 600 };
const disabledStyle: CSSProperties = { ...btnStyle, opacity: 0.55, cursor: "default" };

/** 离线领取入账（纯函数）：神源走类型 4、第二笔走类型 2 仙晶（base.diamond），不入灵石。 */
export function creditOfflineAward(data: SaveData, award: { shenyuan: number; diamond: number }): void {
  addConst(data, [4, award.shenyuan]);
  addConst(data, [2, award.diamond]);
}

export function OfflineWindow({ ctx }: { ctx: OfflineWindowContext }) {
  const [claimed, setClaimed] = useState(false);
  const award = parseOfflinePayload(ctx.payload);
  if (!award) {
    return (
      <div data-testid="offline-window">
        <p style={pStyle}>暂无可领取的离线奖励。</p>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" style={btnStyle} data-testid="offline-close" onClick={() => ctx.close()}>关闭</button>
        </div>
      </div>
    );
  }
  const claim = (multiplier: 1 | 2): void => {
    if (claimed) return;
    setClaimed(true);
    const amount = { shenyuan: award.shenyuan * multiplier, diamond: award.diamond * multiplier };
    ctx.mutate(() => creditOfflineAward(ctx.data, amount));
    ctx.close();
  };
  return (
    <div data-testid="offline-window">
      <p style={pStyle}>
        {"你离开了约 " + award.minutes + " 分钟。家族为你备下了一份离线收获：神源 " + award.shenyuan + "、仙晶 " + award.diamond + "。领取后立即入账；双倍领取不需要观看广告。"}
      </p>
      <div style={awardRowStyle}>
        <span>神源</span>
        <b data-testid="offline-shenyuan">{award.shenyuan}</b>
      </div>
      <div style={awardRowStyle}>
        <span>仙晶</span>
        <b data-testid="offline-diamond">{award.diamond}</b>
      </div>
      <p style={{ ...pStyle, color: "#8a7a52", fontSize: 13 }} data-testid="offline-double-note">
        {"双倍可领：神源 " + award.shenyuan * 2 + "、仙晶 " + award.diamond * 2 + "。"}
      </p>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        <button type="button" style={btnStyle} data-testid="btn-offline-later" onClick={() => ctx.close()}>稍后再看</button>
        <button type="button" style={claimed ? disabledStyle : btnStyle} data-testid="btn-offline-claim" disabled={claimed} onClick={() => claim(1)}>
          {claimed ? "已领取" : "领取奖励"}
        </button>
        <button type="button" style={claimed ? disabledStyle : primaryStyle} data-testid="offline-claim2" disabled={claimed} onClick={() => claim(2)}>
          {claimed ? "已领取" : "领取双倍"}
        </button>
      </div>
    </div>
  );
}
