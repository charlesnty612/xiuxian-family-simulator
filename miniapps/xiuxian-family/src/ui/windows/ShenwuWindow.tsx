/**
 * 天降神物窗（shenwu.panel）：本年 6 件神物的品阶 / 效果 / 消耗 / 领取态与迎请。
 *
 * 原文出处（只读反编译 APK分析中间产物/modules）：
 * - `WTianjiangshenwu.bindList/shouViewbind`：逐行渲染 lz_shenwu 行（品阶 + 名称 + 效果文案），
 *   非 6 级且未领显示付费档（[2, need] 仙晶，按 checkConst 置灰），6 级显示视频档按钮；
 *   已领（you=1）两个按钮都不显示。
 * - `WTianjiangshenwu.dealResult`：点按钮 → 落盘 + 立即生效 + 刷新列表；type3 另开
 *   `WTianjiangshenwu1` 展示受益成员。
 *
 * 本地差异（逐条登记进回传台账）：
 * 1) 6 级视频档 → 「免费」必成（单机不做广告/网络层）。
 * 2) `WTianjiangshenwu1` 的成员展示合并进本窗（原作为另一 window），领取后在本窗列出受益人。
 * 3) 效果文案由 core/shenwu.shenwuEffectText 自撰（原作文案取静态串表，静态未知）。
 * 4) 不可用按钮一律保留并置灰 + 原因文案（P2-A 台账 D19 口径），不隐藏按钮。
 * 5) 窗口不挂功能栏 entry（原文 100012 为 type=0，只在年度事件直开）。
 *
 * 纯 Node 下 renderToString 不抛错：无 useEffect、无墙钟、无 DOM API。
 */
import { useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import { resourceLabel } from "../../core/resourceLabels.js";
import { checkConst } from "../../core/settlement.js";
import {
  isShenwuUnlocked, receiveShenwu, shenwuCost, shenwuEffectText, shenwuGradeLabel,
  shenwuOffers, shenwuTypeLabel, type ShenwuDeps,
} from "../../core/shenwu.js";
import type { SaveData } from "../../core/types.js";

/** 契约 §3 窗口上下文（照抄进本文件，不从 shell 导入）。 */
export interface ShenwuWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 720 };
const rowBox: CSSProperties = { borderTop: "1px solid #ddd", marginTop: 8, paddingTop: 8 };
const warn: CSSProperties = { color: "#a33" };

function roleNameOf(data: SaveData, id: number): string {
  const r = data.roleInfo1.objs[String(id)];
  if (!r) return "#" + id;
  return r.xing + r.ming || "#" + id;
}

/** 资源现值（用于「不足」原因文案；与 settlement.checkConst 的 type 口径一致）。 */
function heldOf(data: SaveData, type: number): number {
  if (type === 1) return data.base.gold;
  if (type === 2) return data.base.diamond;
  if (type === 3) return data.base.tuiyan;
  if (type === 4) return data.base.shenyuan;
  if (type === 5) return data.dazhenInfo.num || 0;
  return 0;
}

/** type3 领取后的受益成员列表（原 WTianjiangshenwu1 的展示面，合并进本窗）。 */
export function ShenwuBeneficiaries(props: { data: SaveData; members: number[] }): ReactElement | null {
  const { data, members } = props;
  if (members.length === 0) return null;
  return (
    <div data-testid="shenwu-beneficiaries" style={rowBox}>
      <p>福泽所及（{members.length} 人）：</p>
      <ul>
        {members.map((id) => (<li key={id}>{roleNameOf(data, id)}</li>))}
      </ul>
    </div>
  );
}

export function ShenwuWindowView(props: { ctx: ShenwuWindowCtx; deps: ShenwuDeps }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const offers = shenwuOffers(data, deps);
  const bag = data.tjshenwuInfo as unknown as Record<string, number>;
  const [hint, setHint] = useState<{ text: string; error: boolean }>({ text: "", error: false });
  const [lastMembers, setLastMembers] = useState<number[]>([]);
  const unlocked = isShenwuUnlocked(data);
  const speed = bag[1] || 0;
  const expFix = bag[2] || 0;
  const tianzPool = bag[3] || 0;

  const doReceive = (id: number): void => {
    ctx.mutate(() => {
      const r = receiveShenwu(data, deps, id);
      setHint({ text: r.text, error: !r.ok });
      setLastMembers(r.members && r.members.length > 0 ? r.members : []);
      ctx.refresh();
    });
  };

  return (
    <section aria-label="天降神物" data-testid="shenwu-window" style={box}>
      <h2>天降神物</h2>
      <p>
        每年正月初一显物，本年共 {offers.length} 件。已迎请 {offers.filter((o) => o.you > 0).length} 件。
        {unlocked ? "" : "（神物尚未降临此界：需先解锁「天降神物」。）"}
      </p>
      <p>
        本年累积：修炼增益 +{speed}% · 修为定额 +{expFix} · 天资福泽 {tianzPool}
        （修炼增益与修为定额在当月结算生效；天资福泽迎请时已即时派发给族人，此计数仅供查看）。
      </p>

      {hint.text ? (
        <p role="alert" aria-live="polite" style={{ color: hint.error ? "#b00020" : "#1b5e20", border: "1px solid #d8c", borderRadius: 6, padding: "6px 10px" }}>
          {hint.text}
        </p>
      ) : null}

      {offers.length === 0 ? (
        <p>本年神物尚未显现。每年正月初一，天降神物才会降临族中。</p>
      ) : (
        offers.map(({ row, you }) => {
          const cost = shenwuCost(data, deps, row.id);
          const affordable = cost === null || checkConst(data, [cost.type, cost.amount]);
          const claimed = you > 0;
          const held = cost ? heldOf(data, cost.type) : 0;
          return (
            <div key={row.id} style={rowBox} data-testid={"shenwu-offer-" + row.id}>
              <p>
                <strong>{row.name}</strong> · {shenwuGradeLabel(row.grade)} · {shenwuTypeLabel(row.type)}
                {claimed ? " · 已迎请" : ""}
              </p>
              <p>{shenwuEffectText(row)}</p>
              <p>
                消耗：{cost ? resourceLabel(cost.type) + " " + cost.amount : "免费（六品天赐，单机必成）"}
              </p>
              <p>
                <button type="button" disabled={claimed || !affordable} onClick={() => doReceive(row.id)}>
                  {claimed ? "已迎请" : "迎请"}
                </button>{" "}
                {claimed ? <span>（本年已迎请，不可重复）</span> : null}
                {!claimed && !affordable && cost ? (
                  <span style={warn}>（{resourceLabel(cost.type)}不足：现有 {held}，需 {cost.amount}）</span>
                ) : null}
              </p>
            </div>
          );
        })
      )}

      <ShenwuBeneficiaries data={data} members={lastMembers} />

      <p style={{ marginTop: 12 }}>
        <button type="button" onClick={() => ctx.close()}>关闭</button>
      </p>
    </section>
  );
}

export default ShenwuWindowView;
