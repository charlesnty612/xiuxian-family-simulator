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
 * P3 表现层（P3-接口与边界 §6.2 第 5 项）：
 * - 迎请图标：原作老版入口图标 100012（`iconForOpen(100012)`，lz_open 行 100012 天降神物）；
 *   本机没有逐件神物立绘，缺图时自动用 `inferArt`（气运推演插图）按行 id 兜底，
 *   两者都缺再退统一 fallback——不出现破图/白圆盘。
 * - 「天降神物」横幅：原作开窗时的显物提示（shoushenwu 抽 6 件后 bindList），本窗用横幅通栏
 *   展示「天降神物 · 本年 N 件 · 已迎请 M 件」，并把迎请结果 toast + award 音效。
 *
 * 本地差异（逐条登记进回传台账）：
 * 1) 6 级视频档 → 「免费」必成（单机不做广告/网络层）。
 * 2) `WTianjiangshenwu1` 的成员展示合并进本窗（原作为另一 window），领取后在本窗列出受益人。
 * 3) 效果文案由 core/shenwu.shenwuEffectText 自撰（原作文案取静态串表，静态未知）。
 * 4) 不可用按钮一律保留并置灰 + 原因文案（P2-A 台账 D19 口径），不隐藏按钮。
 * 5) 窗口不挂功能栏 entry（原文 100012 为 type=0，只在年度事件直开）。
 *
 * 纯 Node 下 renderToString 不抛错：无 useEffect、无墙钟、无 DOM API；保留既有 data-testid。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { resourceLabel } from "../../core/resourceLabels.js";
import { checkConst } from "../../core/settlement.js";
import {
  isShenwuUnlocked, receiveShenwu, shenwuCost, shenwuEffectText, shenwuGradeLabel,
  shenwuOffers, shenwuTypeLabel, type ShenwuDeps,
} from "../../core/shenwu.js";
import type { SaveData } from "../../core/types.js";
import { iconForOpen, inferArt } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import { ArtImg, EmptyState, Icon, ScrollRegion, Tag, WxButton } from "../components/index.js";
import { toast } from "../feedback/index.js";

/** 契约 §3 窗口上下文（照抄进本文件，不从 shell 导入）。 */
export interface ShenwuWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/**
 * 神物行插图（纯函数）：原作迎请按钮的入口图是 lz_open 100012（天降神物），本机的对应文件是
 * `icon/open_100012aa`（`iconForOpen(100012)`）；本机没有逐件神物立绘，故按神物 type 取气运推演图
 * `inferArt(20000{type})` 作为行插图（type 1/2/3 分别对应「修炼速度/修为定额/天资福泽」三系）。
 * 两者都缺时由 A 的素材层统一回落，不产生破图。
 */
export function shenwuOfferArt(row: { id: number; type: number }) {
  const infer = inferArt(200000 + Math.max(1, Math.min(6, Math.trunc(row.type) || 1)));
  if (infer.key !== "ui/frame_popup") return infer;
  return iconForOpen(100012);
}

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
    <div data-testid="shenwu-beneficiaries" className="wx-sys-note">
      <p>福泽所及（{members.length} 人）：</p>
      <ul className="wx-sys-inline-list">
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
  const claimedCount = offers.filter((o) => o.you > 0).length;

  const doReceive = (id: number): void => {
    playSfx("click");
    let text = "";
    let ok = false;
    let members: number[] = [];
    ctx.mutate(() => {
      const r = receiveShenwu(data, deps, id);
      text = r.text;
      ok = r.ok;
      members = r.members && r.members.length > 0 ? r.members : [];
      setHint({ text, error: !ok });
      setLastMembers(members);
      ctx.refresh();
    });
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "award" : "error");
  };

  return (
    <section aria-label="天降神物" data-testid="shenwu-window" className="wx-sys-window wx-sys-window-fill">
      <h2 className="wx-sys-title">
        <Icon art={iconForOpen(100012)} size={26} className="wx-sys-title-icon" />
        天降神物
      </h2>

      <div className="wx-sys-banner wx-sys-banner-gold" role="status" data-testid="shenwu-banner">
        <ArtImg art={iconForOpen(100012)} alt="" className="wx-sys-banner-art" />
        <span className="wx-sys-banner-main">
          天降神物 · 本年 {offers.length} 件 · 已迎请 {claimedCount} 件。
          {unlocked ? "" : "（神物尚未降临此界：需先解锁「天降神物」。）"}
        </span>
      </div>

      <p className="wx-sys-meta">
        本年累积：修炼增益 +{speed}% · 修为定额 +{expFix} · 天资福泽 {tianzPool}
        （修炼增益与修为定额在当月结算生效；天资福泽迎请时已即时派发给族人，此计数仅供查看）。
      </p>

      {hint.text ? (
        <p className={hint.error ? "wx-sys-warn" : "wx-sys-ok"} role="alert" data-testid="shenwu-hint">{hint.text}</p>
      ) : null}

      {offers.length === 0 ? (
        <EmptyState text="本年神物尚未显现。每年正月初一，天降神物才会降临族中。" />
      ) : (
        <ScrollRegion className="wx-sys-scroll" testId="shenwu-scroll">
          <div className="wx-sys-offers">
            {offers.map(({ row, you }) => {
              const cost = shenwuCost(data, deps, row.id);
              const affordable = cost === null || checkConst(data, [cost.type, cost.amount]);
              const claimed = you > 0;
              const held = cost ? heldOf(data, cost.type) : 0;
              const reason = claimed
                ? "本年已迎请，不可重复"
                : !affordable && cost
                  ? resourceLabel(cost.type) + "不足：现有 " + held + "，需 " + cost.amount
                  : undefined;
              return (
                <article key={row.id} className="wx-sys-offer" data-testid={"shenwu-offer-" + row.id}>
                  <ArtImg art={shenwuOfferArt(row)} alt={row.name} className="wx-sys-offer-art" />
                  <div className="wx-sys-offer-main">
                    <div className="wx-sys-offer-head">
                      <strong>{row.name}</strong>
                      <Tag tone="gold">{shenwuGradeLabel(row.grade)}</Tag>
                      <Tag tone="jade">{shenwuTypeLabel(row.type)}</Tag>
                      {claimed ? <Tag tone="muted">已迎请</Tag> : null}
                    </div>
                    <p>{shenwuEffectText(row)}</p>
                    <p className="wx-sys-meta">
                      消耗：{cost ? resourceLabel(cost.type) + " " + cost.amount : "免费（六品天赐，必定成功）"}
                    </p>
                  </div>
                  <div className="wx-sys-offer-actions">
                    <WxButton
                      variant={claimed ? "normal" : "primary"}
                      disabled={claimed || !affordable}
                      disabledReason={reason}
                      testId={"shenwu-receive-" + row.id}
                      onClick={() => doReceive(row.id)}
                    >
                      {claimed ? "已迎请" : "迎请"}
                    </WxButton>
                    {reason ? <span className="wx-sys-meta">{reason}</span> : null}
                  </div>
                </article>
              );
            })}
          </div>
        </ScrollRegion>
      )}

      <ShenwuBeneficiaries data={data} members={lastMembers} />

      <div className="wx-sys-toolbar">
        <WxButton onClick={() => ctx.close()}>关闭</WxButton>
      </div>
    </section>
  );
}

export default ShenwuWindowView;
