/**
 * 邮件详情窗（youjian.detail）：标题 / 时间 / 正文 / 附件两格 +
 * 「领取附件」（无附件或已领禁用 + 原因）+「删除」（独立确认窗）。
 *
 * 原文依据：WYoujian2.showWYoujian2（YMLayout2 附件区、btn_yes 仅 enclosure&&state==1、
 * 按逗号拆两对 cfigIconNeed、content/xxSysjTimeStr(create_time)）、
 * btn_no（**state==1 && enclosure 时先开独立确认窗** `xxOpenWsj(WQueren, {_func, str, showNot:true})`；
 * tab2 换另一句文案 xxNolStrgt(5)，tab1 用 xxNolStrgt(4)；确认后按 id splice；否则直接 splice）、
 * btn_yes（两对各 addConst → state=2 → 回调(true) 返回列表）、
 * init 的 guanbi（回调(false)：WYoujian1.bindItem 对无附件邮件置 state=3）。
 *
 * P3 收口（P3-接口与边界 §6.2 第 3 项）：把 P2 的「窗内二次确认按钮」改为通用独立确认框
 * `confirmAction({danger:true})`（H 线 FeedbackHost 渲染），文案逐字取原作 xxNolStrgt(4)/(5)。
 * 确认框是弹窗层，不新增业务窗样式，也不改存档口径。
 *
 * 约束：纯 Node renderToString 可渲染；全部按钮经 ctx.mutate 写存档，操作后 ctx.close 返回列表；
 * 保留既有 data-testid。
 */
import { useState, type ReactElement } from "react";
import {
  claimMail,
  deleteMail,
  mailDetail,
  markMailRead,
  type YoujianDeps,
} from "../../core/youjian.js";
import { resourceLabel } from "../../core/resourceLabels.js";
import type { SaveData } from "../../core/types.js";
import { playSfx } from "../audio/index.js";
import { EmptyState, ScrollRegion, Tag, WxButton } from "../components/index.js";
import { confirmAction, toast } from "../feedback/index.js";

export interface YoujianCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/** 原作文案：xxNolStrgt(4) 邮件 / (5) 告示，均为「删除后未领取的奖励消失」。 */
export const MAIL_DELETE_TEXT_TAB1 = "您确定要删除该邮件吗？删除后未领取的奖励消失。";
export const MAIL_DELETE_TEXT_TAB2 = "您确定要删除该告示吗？删除后未领取的奖励消失。";

/** 邮件 id 解析（详情窗 payload {tab, id}）。 */
export function mailPayloadOf(payload: unknown): { tab: 1 | 2; id: number } {
  const p = (payload ?? {}) as { tab?: unknown; id?: unknown };
  return { tab: Number(p.tab) === 2 ? 2 : 1, id: Number(p.id) || 0 };
}

/**
 * 删除确认文案（纯函数）：有未领附件时用原作 WQueren 的独立确认（tab1 → xxNolStrgt(4)、
 * tab2 → xxNolStrgt(5)）；无附件/已领取时原文直接 splice，这里也不弹确认。
 * @returns 需要确认时的 options；不需要确认时返回 null（调用方直接删除）
 */
export function mailDeleteConfirm(
  tab: 1 | 2,
  title: string,
  needConfirm: boolean,
): { title: string; body: string; confirmLabel: string; cancelLabel: string } | null {
  if (!needConfirm) return null;
  return {
    title: "删除「" + title + "」",
    body: tab === 2 ? MAIL_DELETE_TEXT_TAB2 : MAIL_DELETE_TEXT_TAB1,
    confirmLabel: "删除",
    cancelLabel: "取消",
  };
}

export interface MailDeleteIo {
  mutate: (fn: () => void) => void;
  close: () => void;
}

/**
 * 删除流程（可测入口）：需要确认时先 await confirmAction（默认走 H 线的通用确认框，danger），
 * 确认后才 mutate 删除并关闭详情窗；取消则不动存档。
 * @returns 是否真的删除了
 */
export async function requestMailDelete(
  io: MailDeleteIo,
  data: SaveData,
  tab: 1 | 2,
  id: number,
  title: string,
  needConfirm: boolean,
  confirm: (options: {
    title: string; body: string; danger?: boolean; confirmLabel?: string; cancelLabel?: string;
  }) => Promise<boolean> = confirmAction,
): Promise<boolean> {
  const opts = mailDeleteConfirm(tab, title, needConfirm);
  if (opts) {
    const yes = await confirm({ ...opts, danger: true });
    if (!yes) {
      playSfx("cancel");
      return false;
    }
  }
  io.mutate(() => { deleteMail(data, tab, id); });
  playSfx("confirm");
  toast("邮件已删除。", "success");
  io.close();
  return true;
}

function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function YoujianDetailWindow({ ctx, deps }: { ctx: YoujianCtx; deps: YoujianDeps }): ReactElement {
  const { tab, id } = mailPayloadOf(ctx.payload);
  const [msg, setMsg] = useState<string>("");

  const detail = mailDetail(ctx.data, tab, id);
  if (!detail.ok || !detail.mail) {
    return (
      <section aria-label="邮件详情" data-testid="youjian-detail" className="wx-sys-window">
        <h2 className="wx-sys-title">邮件详情</h2>
        <EmptyState text="这封邮件不存在或已被删除。" />
        <div className="wx-sys-toolbar">
          <WxButton onClick={() => ctx.close()}>关闭</WxButton>
        </div>
      </section>
    );
  }

  const mail = detail.mail;
  const hasPairs = mail.enclosurePairs.length > 0;
  const canClaim = mail.state === 1 && hasPairs;
  const claimReason = mail.state === 2
    ? "附件已领取"
    : !hasPairs
      ? "这封邮件没有附件"
      : mail.state !== 1
        ? "当前状态不可领取"
        : "";
  // 原文 btn_no：仅 state==1 && enclosure 时先弹 WQueren 确认。
  const needConfirm = mail.state === 1 && hasPairs;

  const onClaim = (): void => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = claimMail(ctx.data, deps, tab, id);
      text = res.text;
      ok = res.ok;
    });
    setMsg(text);
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "award" : "error");
  };

  const onDelete = (): void => {
    playSfx("click");
    void requestMailDelete(ctx, ctx.data, tab, id, mail.title, needConfirm);
  };

  const onClose = (): void => {
    // 原文 _func(false)：关闭无附件邮件时置 state=3。
    if (!hasPairs && mail.state === 1) ctx.mutate(() => markMailRead(ctx.data, tab, id));
    ctx.close();
  };

  return (
    <section aria-label="邮件详情" data-testid="youjian-detail" className="wx-sys-window">
      <h2 className="wx-sys-title">{mail.title}</h2>
      <p className="wx-sys-meta">
        {formatTime(mail.createTime)}
        {mail.state === 2 ? <Tag tone="jade">已领取</Tag> : null}
      </p>

      <ScrollRegion className="wx-sys-scroll" testId="youjian-detail-scroll">
        <div className="wx-sys-letter">{mail.content || "（无正文）"}</div>

        {hasPairs ? (
          <div className="wx-sys-pairs">
            {mail.enclosurePairs.map((pair, i) => (
              <div key={i} className="wx-sys-pair" data-testid="youjian-enclosure">
                <span className="wx-sys-meta">附件 {i + 1}</span>
                <strong>{resourceLabel(pair.type)}</strong>
                <span>×{pair.amount}</span>
              </div>
            ))}
          </div>
        ) : null}
      </ScrollRegion>

      {msg ? <p className={msg.includes("不") ? "wx-sys-warn" : "wx-sys-ok"} role="status">{msg}</p> : null}

      <div className="wx-sys-toolbar">
        <WxButton
          variant="primary"
          disabled={!canClaim}
          disabledReason={claimReason}
          testId="youjian-claim"
          onClick={onClaim}
        >
          领取附件
        </WxButton>
        {!canClaim ? <span className="wx-sys-meta">{claimReason}</span> : null}
        <WxButton variant="danger" testId="youjian-delete" onClick={onDelete}>删除</WxButton>
        <WxButton onClick={onClose}>关闭</WxButton>
      </div>
      <p className="wx-sys-meta">
        删除带未领取附件的邮件或告示时会先弹确认框，提示「删除后未领取的奖励消失」；
        无附件或奖励已领完的邮件会直接删除，不再二次确认。
      </p>
    </section>
  );
}

export default YoujianDetailWindow;
