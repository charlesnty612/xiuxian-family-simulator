import { useState } from "react";
import type { SaveData } from "../../core/index.js";
import { addConst } from "../../core/settlement.js";
import { EmptyState, StatGrid, WxButton, Notice, formatNumber, type StatItem } from "../components/index.js";
import { parseOfflinePayload } from "../shell/offline.js";

/**
 * 离线结算窗（shell.offline）：payload 由主界面按离开时长算好
 * （见 shell/offline.ts，公式复用 settlement.offlineAward）。
 * 普通领取 1× 发放神源与仙晶；原作「看广告 2 倍」在本机改为本地免费双倍（P3 §5.2），
 * 与 1× 走同一条发放路径（creditOfflineAward），只把数值乘 2，不接广告、不加倍率道具。
 */

export interface OfflineWindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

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
      <div className="wx-stack" data-testid="offline-window">
        <EmptyState text="暂无可领取的离线奖励。" />
        <div className="wx-row wx-row-between">
          <span />
          <WxButton variant="secondary" testId="offline-close" onClick={() => ctx.close()}>
            关闭
          </WxButton>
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

  const stats: StatItem[] = [
    { label: "神源", value: formatNumber(award.shenyuan), tone: "good" },
    { label: "仙晶", value: formatNumber(award.diamond), tone: "gold" },
  ];

  return (
    <div className="wx-stack" data-testid="offline-window">
      <p className="wx-sys-help-p">
        {"你离开了约 " + award.minutes + " 分钟。家族为你备下了一份离线收获，领取后立即入账；双倍领取不需要观看广告。"}
      </p>

      <StatGrid columns={2} items={stats} />

      <div className="wx-sys-offline-award">
        <span>神源</span>
        <strong data-testid="offline-shenyuan">{formatNumber(award.shenyuan)}</strong>
      </div>
      <div className="wx-sys-offline-award">
        <span>仙晶</span>
        <strong data-testid="offline-diamond">{formatNumber(award.diamond)}</strong>
      </div>

      <Notice tone="info" testId="offline-double-note">
        {"双倍可领：神源 " + formatNumber(award.shenyuan * 2) + "、仙晶 " + formatNumber(award.diamond * 2) + "。"}
      </Notice>

      <div className="wx-row wx-row-wrap">
        <WxButton variant="ghost" testId="btn-offline-later" onClick={() => ctx.close()}>
          稍后再看
        </WxButton>
        <span className="wx-grow" />
        <WxButton
          variant="secondary"
          testId="btn-offline-claim"
          disabled={claimed}
          disabledReason={claimed ? "奖励已领取" : undefined}
          onClick={() => claim(1)}
        >
          {claimed ? "已领取" : "领取奖励"}
        </WxButton>
        <WxButton
          variant="primary"
          testId="offline-claim2"
          disabled={claimed}
          disabledReason={claimed ? "奖励已领取" : undefined}
          onClick={() => claim(2)}
        >
          {claimed ? "已领取" : "领取双倍"}
        </WxButton>
      </div>
    </div>
  );
}
