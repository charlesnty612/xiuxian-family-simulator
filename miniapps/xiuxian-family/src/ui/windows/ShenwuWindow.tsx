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
 * 2) `WTianjiangshenwu1` 的成员展示合并进本窗，且就地长在已迎请的 type3 卡片里（受益人名单随行落盘）。
 * 3) 效果文案由 core/shenwu.shenwuEffectText 自撰（原作文案取静态串表，静态未知）。
 * 4) 不可用按钮一律保留并置灰 + 原因文案（P2-A 台账 D19 口径），不隐藏按钮。
 * 5) 窗口不挂功能栏 entry（原文 100012 为 type=0，只在年度事件直开）。
 * 6) 第 15 轮高光：六品天赐卡带金印，五/六品迎请成功起 celebrate 金光并配 award 音效；
 *    成功只留全局 toast（窗内 Notice 收起，不重复播报），失败保留窗内错误 Notice 与 error toast。
 *
 * 纯 Node 下 renderToString 不抛错：无 useEffect、无墙钟、无 DOM API；保留既有 data-testid。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { resourceLabel } from "../../core/resourceLabels.js";
import { checkConst } from "../../core/settlement.js";
import {
  autoReceiveShenwu, isShenwuUnlocked, receiveShenwu, shenwuCost, shenwuEffectText, shenwuGradeLabel,
  shenwuOffers, shenwuTypeLabel, type ShenwuAutoResult, type ShenwuAutoWin, type ShenwuDeps,
} from "../../core/shenwu.js";
import type { SaveData } from "../../core/types.js";
import { iconForOpen, inferArt } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import {
  ArtImg, EmptyState, Notice, ScrollRegion, StatGrid, Tag, WxButton,
} from "../components/index.js";
import { celebrate, toast } from "../feedback/index.js";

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

/**
 * 迎请成功的「高光档」：只有五品、六品神物触发 celebrate 金光播报（六品天赐免费档另带金印）。
 * 一~四品属于日常领赏，只留窗内结果，不打断玩家。
 */
export function isShenwuHighlight(grade: number): boolean {
  return grade === 5 || grade === 6;
}

/** 六品天赐：卡片带金印与金线描边（本年免费档）。 */
export function isShenwuBlessed(grade: number): boolean {
  return grade === 6;
}

/** 高光播报文案（title / detail）：type3 且带受益人时点出「福泽 N 人」。 */
export function shenwuCelebrateCopy(
  row: { name?: unknown; grade?: unknown; type?: unknown },
  memberCount = 0,
): { title: string; detail: string } {
  const grade = Number(row.grade) || 0;
  const name = typeof row.name === "string" && row.name.trim() !== "" ? row.name.trim() : "神物";
  const kind = grade === 6 ? "天赐神物" : "神物";
  const tail = (Number(row.type) || 0) === 3 && memberCount > 0 ? "福泽 " + memberCount + " 人" : "已入族中";
  return { title: "迎请 " + name, detail: shenwuGradeLabel(grade) + kind + " · " + tail };
}

/**
 * 已迎请的 type3 神物受益人名单（只读派生）：优先取 receiveShenwu 落盘在
 * tjshenwuInfo.objs[id].members 的 id 列表；旧档/脏字段返回空数组不崩。
 */
export function shenwuClaimMembers(data: SaveData, id: number): number[] {
  const entry = data.tjshenwuInfo?.objs?.[String(id)] as { members?: unknown } | undefined;
  const raw = entry?.members;
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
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

/** type3 领取后的受益成员列表（原 WTianjiangshenwu1 的展示面，合并进本窗并就地长在卡片里）。 */
export function ShenwuBeneficiaries(props: {
  data: SaveData; members: number[]; offerId?: number; className?: string;
}): ReactElement | null {
  const { data, members, offerId, className } = props;
  if (members.length === 0) return null;
  return (
    <div
      data-testid="shenwu-beneficiaries"
      data-offer-id={offerId}
      className={"wx-bat-beneficiaries" + (className ? " " + className : "")}
    >
      <p className="wx-bat-lead">福泽所及（{members.length} 人）：</p>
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
  const [hint, setHint] = useState<{ text: string; tone: "success" | "warn" | "error" }>({ text: "", tone: "success" });
  const unlocked = isShenwuUnlocked(data);
  const speed = bag[1] || 0;
  const expFix = bag[2] || 0;
  const tianzPool = bag[3] || 0;
  const claimedCount = offers.filter((o) => o.you > 0).length;
  const pendingOffers = offers.filter((o) => o.you <= 0);
  const affordableOffers = pendingOffers.filter((o) => {
    const cost = shenwuCost(data, deps, o.row.id);
    return cost === null || checkConst(data, [cost.type, cost.amount]);
  });
  let autoDisabledReason: string | undefined;
  if (offers.length === 0) autoDisabledReason = "本年神物尚未显现";
  else if (pendingOffers.length === 0) autoDisabledReason = "本年神物已全部迎请";
  else if (affordableOffers.length === 0) {
    const cost = shenwuCost(data, deps, pendingOffers[0].row.id);
    autoDisabledReason = cost
      ? resourceLabel(cost.type) + "不足：现有 " + heldOf(data, cost.type) + "，需 " + cost.amount
      : "现有资源不足，暂无可迎请的神物";
  }

  const doReceive = (id: number): void => {
    playSfx("click");
    const offer = offers.find((o) => o.row.id === id);
    const grade = offer ? Number(offer.row.grade) : 0;
    let text = "";
    let ok = false;
    let members: number[] = [];
    ctx.mutate(() => {
      const r = receiveShenwu(data, deps, id);
      text = r.text;
      ok = r.ok;
      members = r.ok && Array.isArray(r.members) ? r.members : [];
      if (ok) {
        // 成功去重：只留全局 toast（固定在顶部，滚到第 6 张卡也看得见），窗内 Notice 收起。
        setHint({ text: "", tone: "success" });
      } else {
        setHint({ text, tone: "error" });
      }
      ctx.refresh();
    });
    toast(text, ok ? "success" : "error");
    if (!ok) {
      playSfx("error");
      return;
    }
    // 只有 5/6 品迎请成功才起金光播报，并配 award 重宝音；低品用轻确认音不打扰。
    if (isShenwuHighlight(grade)) {
      const copy = offer ? shenwuCelebrateCopy(offer.row, members.length) : { title: "迎请神物", detail: "已入族中" };
      celebrate(copy.title, copy.detail);
      playSfx("award");
    } else {
      playSfx("confirm");
    }
  };

  const doAuto = (): void => {
    playSfx("click");
    let res: ShenwuAutoResult = { ok: false, text: "", wins: [], skipped: [], spent: 0, spentShenyuan: 0 };
    ctx.mutate(() => {
      res = autoReceiveShenwu(data, deps);
      if (!res.ok) {
        setHint({ text: res.text, tone: "error" });
      } else if (res.skipped.length > 0) {
        // 成功但有的买不起：toast 报总结果，窗内 Notice 常驻列出被跳过的神物与原因。
        setHint({
          text: "已迎请 " + res.wins.length + " 件；未迎请：" + res.skipped.map((s) => s.name + "（" + s.reason + "）").join("；"),
          tone: "warn",
        });
      } else {
        setHint({ text: "", tone: "success" });
      }
      ctx.refresh();
    });
    toast(res.text, res.ok ? "success" : "error");
    if (!res.ok) {
      playSfx("error");
      return;
    }
    let top: ShenwuAutoWin | null = null;
    for (const w of res.wins) {
      if (!top || w.grade > top.grade) top = w;
    }
    if (top && isShenwuHighlight(top.grade)) {
      const copy = shenwuCelebrateCopy(top, top.members.length);
      celebrate(copy.title, copy.detail + (res.wins.length > 1 ? " · 共迎请 " + res.wins.length + " 件" : ""));
      playSfx("award");
    } else {
      playSfx("confirm");
    }
  };

  return (
    <section aria-label="天降神物" data-testid="shenwu-window" className="wx-bat-window">
      <div className="wx-bat-row-head" data-testid="shenwu-banner" role="status">
        <ArtImg art={iconForOpen(100012)} alt="" className="wx-bat-offer-art" />
        <span className="wx-bat-stack-sm">
          <strong>天降神物 · 本年 {offers.length} 件 · 已迎请 {claimedCount} 件。</strong>
          {unlocked ? null : <span className="wx-bat-lead">神物尚未降临此界：需先解锁「天降神物」。</span>}
        </span>
      </div>

      <StatGrid
        columns={3}
        items={[
          { label: "修炼增益", value: "+" + speed + "%" },
          { label: "修为定额", value: "+" + expFix },
          { label: "天资福泽", value: String(tianzPool) },
        ]}
      />
      <p className="wx-bat-lead">
        修炼增益与修为定额在当月结算生效；天资福泽迎请时已即时派发给族人，此计数仅供查看。
      </p>

      <div className="wx-bat-actions">
        <WxButton
          variant="primary"
          testId="shenwu-auto"
          disabled={autoDisabledReason !== undefined}
          disabledReason={autoDisabledReason}
          onClick={doAuto}
        >
          一键迎请
        </WxButton>
        <span className="wx-bat-lead">
          {"按列表顺序迎请所有未领且资源足够的神物；仙晶不足的会跳过，免费天赐仍会迎请。"}
        </span>
      </div>

      {hint.text ? (
        <Notice tone={hint.tone} testId="shenwu-hint">{hint.text}</Notice>
      ) : null}

      {offers.length === 0 ? (
        <EmptyState text="本年神物尚未显现。每年正月初一，天降神物才会降临族中。" />
      ) : (
        <ScrollRegion className="wx-bat-offers" testId="shenwu-scroll">
          {offers.map(({ row, you }) => {
            const cost = shenwuCost(data, deps, row.id);
            const affordable = cost === null || checkConst(data, [cost.type, cost.amount]);
            const claimed = you > 0;
            const held = cost ? heldOf(data, cost.type) : 0;
            const blessed = isShenwuBlessed(Number(row.grade));
            const claimMembers = Number(row.type) === 3 && claimed ? shenwuClaimMembers(data, row.id) : [];
            const reason = claimed
              ? "本年已迎请，不可重复"
              : !affordable && cost
                ? resourceLabel(cost.type) + "不足：现有 " + held + "，需 " + cost.amount
                : undefined;
            return (
              <article
                key={row.id}
                className={"wx-bat-offer" + (blessed ? " wx-bat-offer--blessed" : "")}
                data-testid={"shenwu-offer-" + row.id}
                data-grade={row.grade}
                data-blessed={blessed ? "1" : undefined}
              >
                <ArtImg art={shenwuOfferArt(row)} alt={row.name} className="wx-bat-offer-art" />
                <div className="wx-bat-offer-main">
                  <div className="wx-bat-row-head">
                    <strong>{row.name}</strong>
                    <Tag tone="gold">{shenwuGradeLabel(row.grade)}</Tag>
                    <Tag tone="jade">{shenwuTypeLabel(row.type)}</Tag>
                    {blessed ? (
                      <span className="wx-bat-offer-seal" data-testid={"shenwu-seal-" + row.id} aria-label="天赐金印">
                        天赐
                      </span>
                    ) : null}
                    {claimed ? <Tag tone="muted">已迎请</Tag> : null}
                  </div>
                  <p className="wx-bat-lead">{shenwuEffectText(row)}</p>
                  <p className="wx-bat-lead">
                    消耗：{cost ? resourceLabel(cost.type) + " " + cost.amount : "免费（六品天赐，必定成功）"}
                  </p>
                  {claimMembers.length > 0 ? (
                    <ShenwuBeneficiaries
                      data={data}
                      members={claimMembers}
                      offerId={row.id}
                      className="wx-bat-offer-beneficiaries"
                    />
                  ) : null}
                </div>
                <div className="wx-bat-offer-actions">
                  <WxButton
                    variant={claimed ? "secondary" : "primary"}
                    disabled={claimed || !affordable}
                    disabledReason={reason}
                    testId={"shenwu-receive-" + row.id}
                    onClick={() => doReceive(row.id)}
                  >
                    {claimed ? "已迎请" : "迎请"}
                  </WxButton>
                </div>
              </article>
            );
          })}
        </ScrollRegion>
      )}
    </section>
  );
}

export default ShenwuWindowView;
