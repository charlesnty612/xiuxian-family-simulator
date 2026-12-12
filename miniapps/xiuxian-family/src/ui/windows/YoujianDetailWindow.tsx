/**
 * 邮件详情窗（youjian.detail）：标题 / 时间 / 正文 / 附件两格 +
 * 「领取附件」（无附件或已领禁用 + 原因）+「删除」（有未领附件时窗内二次确认）。
 *
 * 原文依据：WYoujian2.showWYoujian2（YMLayout2 附件区、btn_yes 仅 enclosure&&state==1、
 * 按逗号拆两对 cfigIconNeed、content/xxSysjTimeStr(create_time)）、
 * btn_no（state==1&&enclosure → WQueren 二次确认，tab2 换文案；否则按 id splice）、
 * btn_yes（两对各 addConst → state=2 → 回调(true) 返回列表）、
 * init 的 guanbi（回调(false)：WYoujian1.bindItem 对无附件邮件置 state=3）。
 *
 * 约束：纯 Node renderToString 可渲染；二次确认在本窗内用 useState 完成，不开第三方窗；
 * 全部按钮经 ctx.mutate 写存档，操作后 ctx.close 返回列表。
 */
import { useState, type CSSProperties, type ReactElement } from "react";
import {
  claimMail,
  deleteMail,
  mailDetail,
  markMailRead,
  type YoujianDeps,
} from "../../core/youjian.js";
import { resourceLabel } from "../../core/resourceLabels.js";
import type { SaveData } from "../../core/types.js";

export interface YoujianCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 560 };
const meta: CSSProperties = { color: "#666", fontSize: 13 };
const content: CSSProperties = { whiteSpace: "pre-wrap", lineHeight: 1.6, margin: "12px 0", minHeight: 48 };
const cell: CSSProperties = { border: "1px solid #ddd", borderRadius: 6, padding: "8px 12px", minWidth: 120, textAlign: "center" };
const cells: CSSProperties = { display: "flex", gap: 10, margin: "10px 0" };
const actions: CSSProperties = { display: "flex", gap: 10, marginTop: 16 };
const warn: CSSProperties = { color: "#a33", fontSize: 13 };

function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function YoujianDetailWindow({ ctx, deps }: { ctx: YoujianCtx; deps: YoujianDeps }): ReactElement {
  const payload = (ctx.payload ?? {}) as { tab?: unknown; id?: unknown };
  const tab: 1 | 2 = Number(payload.tab) === 2 ? 2 : 1;
  const id = Number(payload.id) || 0;
  const [confirming, setConfirming] = useState(false);
  const [msg, setMsg] = useState<string>("");

  const detail = mailDetail(ctx.data, tab, id);
  if (!detail.ok || !detail.mail) {
    return (
      <section aria-label="邮件详情" style={box}>
        <h2>邮件详情</h2>
        <p style={meta}>这封邮件不存在或已被删除。</p>
        <p><button type="button" onClick={() => ctx.close()}>关闭</button></p>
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
  const needConfirm = mail.state === 1 && hasPairs;

  const onClaim = (): void => {
    let text = "";
    ctx.mutate(() => { text = claimMail(ctx.data, deps, tab, id).text; });
    setMsg(text);
  };
  const doDelete = (): void => {
    ctx.mutate(() => { deleteMail(ctx.data, tab, id); });
    ctx.close();
  };
  const onDelete = (): void => {
    if (needConfirm && !confirming) { setConfirming(true); return; }
    doDelete();
  };
  const onClose = (): void => {
    // 原文 _func(false)：关闭无附件邮件时置 state=3。
    if (!hasPairs && mail.state === 1) ctx.mutate(() => markMailRead(ctx.data, tab, id));
    ctx.close();
  };

  return (
    <section aria-label="邮件详情" style={box}>
      <h2>{mail.title}</h2>
      <p style={meta}>{formatTime(mail.createTime)}</p>
      <div style={content}>{mail.content || "（无正文）"}</div>

      {hasPairs ? (
        <div style={cells}>
          {mail.enclosurePairs.map((pair, i) => (
            <div key={i} style={cell}>
              <div style={{ fontSize: 13, color: "#666" }}>附件 {i + 1}</div>
              <div>{resourceLabel(pair.type)}</div>
              <div>×{pair.amount}</div>
            </div>
          ))}
        </div>
      ) : null}

      {msg ? <p style={meta}>{msg}</p> : null}
      {confirming ? (
        <p style={warn}>这封邮件有尚未领取的附件，删除后不可恢复。再次点「删除」确认，或点「取消」。</p>
      ) : null}

      <div style={actions}>
        <button type="button" disabled={!canClaim} title={claimReason || undefined} onClick={onClaim}>
          领取附件
        </button>
        {!canClaim ? <span style={warn}>{claimReason}</span> : null}
        <button type="button" onClick={onDelete}>{confirming ? "确认删除" : "删除"}</button>
        {confirming ? <button type="button" onClick={() => setConfirming(false)}>取消</button> : null}
        <button type="button" onClick={onClose}>关闭</button>
      </div>
    </section>
  );
}
