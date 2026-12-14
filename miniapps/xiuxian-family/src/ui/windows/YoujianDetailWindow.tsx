/**
 * 邮件详情窗（youjian.detail）：正文 + 附件领取 + 删除亲友来信。
 *
 * 原文依据：WYoujian2.showInfo（title/content/create_time）、领取附件（成对发放 desc/pair）、
 * 删除亲友邮件（无附件时把通知态回填 state=3）。存档侧：core/youjian.ts 封装
 * claimMail / deleteMail / markMailRead；本窗只渲染与收口。
 */
import { useState, type ReactElement } from "react";
import {
  YOUJIAN_DETAIL_WINDOW_ID,
  ensureYoujian,
  mailDetail,
  claimMail,
  deleteMail,
  markMailRead,
  type YoujianDeps,
} from "../../core/youjian.js";
import { resourceLabel } from "../../core/resourceLabels.js";
import type { SaveData } from "../../core/types.js";
import { playSfx } from "../audio/index.js";
import { Card, EmptyState, Notice, StickyFooter, WxButton } from "../components/index.js";
import { confirmAction, toast } from "../feedback/index.js";

export const DETAIL_MAIL = YOUJIAN_DETAIL_WINDOW_ID;

export interface YoujianDetailCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/** 从 payload 解析邮件 tab 与 id（详情窗 open 的 payload＝{ tab, id }）。 */
export function detailMailTarget(payload: unknown): { tab: 1 | 2; id: number } | null {
  const p = mailPayloadOf(payload);
  if (!Number.isFinite(p.id) || p.id <= 0) return null;
  return p;
}

/** 删除确认文案（原作 xxNolStrgt(4)/(5)；核心 youjian.ts 不存文案，本窗承接）。 */
export const MAIL_DELETE_TEXT_TAB1 = "您确定要删除该邮件吗？删除后未领取的奖励消失。";
export const MAIL_DELETE_TEXT_TAB2 = "您确定要删除该告示吗？删除后未领取的奖励消失。";

export interface MailConfirmOptions {
  title: string;
  body: string;
  danger: boolean;
  confirmLabel: string;
  cancelLabel: string;
}

/** payload 解析：tab 非 2 一律 1，id 非法为 0（与旧窗口契约一致，供单测断言）。 */
export function mailPayloadOf(payload: unknown): { tab: 1 | 2; id: number } {
  if (typeof payload !== "object" || payload === null) return { tab: 1, id: 0 };
  const p = payload as Record<string, unknown>;
  const tab = p.tab === 2 ? 2 : 1;
  const n = typeof p.id === "number" ? p.id : Number(p.id);
  const id = Number.isFinite(n) ? n : 0;
  return { tab, id };
}

/** 组装删除确认选项；无需确认时返回 null（原文无附件/已领直接删除）。 */
export function mailDeleteConfirm(
  tab: 1 | 2,
  _title: string,
  needConfirm: boolean,
): MailConfirmOptions | null {
  if (!needConfirm) return null;
  return {
    title: "删除邮件",
    body: tab === 2 ? MAIL_DELETE_TEXT_TAB2 : MAIL_DELETE_TEXT_TAB1,
    danger: true,
    confirmLabel: "删除",
    cancelLabel: "取消",
  };
}

/**
 * 删除请求收口：先按 mailDeleteConfirm 走确认（注入的 confirmAction），取消不删不关；
 * 确认后经 mutate 调 deleteMail，再关闭详情窗。返回是否真的删除。
 */
export async function requestMailDelete(
  ctx: { mutate: (fn: () => void) => void; close: () => void },
  data: SaveData,
  tab: 1 | 2,
  id: number,
  _title: string,
  needConfirm: boolean,
  confirm: (options: MailConfirmOptions) => Promise<boolean>,
): Promise<boolean> {
  const options = mailDeleteConfirm(tab, _title, needConfirm);
  if (options) {
    const ok = await confirm(options);
    if (!ok) return false;
  }
  ctx.mutate(() => {
    deleteMail(data, tab, id);
  });
  ctx.close();
  return true;
}

export function YoujianDetailWindow({
  ctx,
  deps,
}: {
  ctx: YoujianDetailCtx;
  deps: YoujianDeps;
}): ReactElement {
  const data = ctx.data;
  ensureYoujian(data);
  const target = detailMailTarget(ctx.payload);
  const result = target ? mailDetail(data, target.tab, target.id) : { ok: false as const };
  const mail = result.ok ? result.mail : undefined;
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!target || !mail) {
    return (
      <section aria-label="邮件详情" data-testid="youjian-detail" className="wx-sys-window">
        <EmptyState title="这封邮件不存在或已被删除" />
        <div className="wx-row wx-row-between">
          <span />
          <WxButton variant="secondary" onClick={() => ctx.close()}>
            返回列表
          </WxButton>
        </div>
      </section>
    );
  }

  const body = (mail.content ?? "").trim();
  const hasPairs = mail.enclosurePairs.length > 0;
  const claimed = mail.state === 2;
  const claimReason = !hasPairs
    ? "这封邮件没有可领取的附件"
    : claimed
      ? "附件已领取"
      : null;

  const onClaim = (): void => {
    let res: { ok: boolean; text: string } = { ok: false, text: "" };
    ctx.mutate(() => {
      res = claimMail(data, deps, target.tab, mail.id);
    });
    setMsg(res);
    toast(res.text, res.ok ? "success" : "error");
    playSfx(res.ok ? "award" : "error");
    ctx.refresh();
  };

  const onDelete = async (): Promise<void> => {
    await requestMailDelete(ctx, data, target.tab, mail.id, mail.title, true, confirmAction);
    playSfx("click");
  };

  const onBack = (): void => {
    if (!hasPairs) markMailRead(data, target.tab, mail.id);
    ctx.close();
  };

  return (
    <section aria-label="邮件详情" data-testid="youjian-detail" className="wx-sys-window wx-sys-window-fill">
      <Card title={mail.title || "系统邮件"}>
        <p className="wx-sys-help-p">{body || "（邮件暂无正文内容）"}</p>
      </Card>

      {hasPairs ? (
        <Notice tone="info" testId="youjian-enclosure">
          <div className="wx-stack-sm">
            <span className="wx-sys-banner-main">{claimed ? "附件已领取" : "随信附有附件，领取后立即入账。"}</span>
            <div className="wx-sys-enclosure-list">
              {mail.enclosurePairs.map((pair, i) => (
                <span key={i} className="wx-chip">
                  {resourceLabel(pair.type)} ×{pair.amount}
                </span>
              ))}
            </div>
            <WxButton
              variant="primary"
              testId="youjian-claim"
              disabled={claimReason !== null}
              disabledReason={claimReason ?? undefined}
              onClick={onClaim}
            >
              领取附件
            </WxButton>
          </div>
        </Notice>
      ) : null}

      {msg ? (
        <Notice tone={msg.ok ? "success" : "error"} data-testid="youjian-msg">
          {msg.text}
        </Notice>
      ) : null}

      <StickyFooter>
        <WxButton variant="ghost" onClick={onBack}>
          返回列表
        </WxButton>
        <span className="wx-grow" />
        <WxButton
          variant="danger"
          testId="youjian-delete"
          disabled={mail.state === 3}
          disabledReason={mail.state === 3 ? "通知类邮件不可删除" : undefined}
          onClick={() => void onDelete()}
        >
          删除
        </WxButton>
      </StickyFooter>
    </section>
  );
}

export default YoujianDetailWindow;
