/**
 * 邮件列表窗（youjian.panel）：两个 tab（系统邮件 arr1 / 渠道公告 arr2）+ 列表 +
 * 未读红点 + 不同空态文案 + 点行开详情窗。
 *
 * 原文依据：WYoujian1.load（tab 点击回调 topIdx=e 后 showWYoujian1）、
 * showWYoujian1（tab0→arr1 / tab1→arr2，node_2 空态 + xxNolStrgt(2)/(3)），
 * bindItem（title / xxSysjTimeStr(create_time) / state==1 红点 / 点行 xxOpenWsj(WYoujian2,{type,info,_func})）、
 * redFunc（emailXXSJyOUJIAN(1/2) tab 未读标记）。
 *
 * 约束：纯 Node renderToString 可渲染（useState 仅本地 tab，无墙钟/DOM）；
 * 所有操作通过 ctx 写存档，关闭走 ctx.close。
 */
import { useState, type CSSProperties, type ReactElement } from "react";
import {
  YOUJIAN_DETAIL_WINDOW_ID,
  ensureYoujian,
  mailList,
  unreadCount,
} from "../../core/youjian.js";
import type { SaveData } from "../../core/types.js";

export interface YoujianCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 640 };
const tabs: CSSProperties = { display: "flex", gap: 8, margin: "8px 0" };
const meta: CSSProperties = { color: "#666", fontSize: 13 };
const list: CSSProperties = { listStyle: "none", padding: 0, margin: 0 };
const row: CSSProperties = { borderTop: "1px solid #ddd", padding: "8px 0" };
const rowBtn: CSSProperties = { display: "block", width: "100%", textAlign: "left", background: "none", border: 0, cursor: "pointer", padding: 0, font: "inherit" };
const dot: CSSProperties = { display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: "#c22", marginRight: 6 };
const tabBtn = (active: boolean): CSSProperties => ({
  padding: "6px 14px", cursor: "pointer",
  border: active ? "2px solid #369" : "1px solid #ccc",
  background: active ? "#eef4fa" : "#fff",
});

/** 毫秒时间戳 →「YYYY-MM-DD HH:mm」；0/非法显示「—」（无墙钟依赖）。 */
function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function YoujianWindow({ ctx }: { ctx: YoujianCtx }): ReactElement {
  ensureYoujian(ctx.data);
  const [tab, setTab] = useState<1 | 2>(1);
  const rows = mailList(ctx.data, tab);
  const unread = unreadCount(ctx.data);
  const emptyText = tab === 1
    ? "暂无系统邮件。家族大事与事件奖励会投递到这里。"
    : "暂无渠道公告。公告会按开放时间出现在这里。";

  return (
    <section aria-label="邮件" style={box}>
      <h2>邮件</h2>
      <div role="tablist" style={tabs}>
        <button type="button" role="tab" aria-selected={tab === 1} style={tabBtn(tab === 1)} onClick={() => setTab(1)}>
          系统邮件{unread.tab1 > 0 ? <span aria-label="未读" style={dot} /> : null}
        </button>
        <button type="button" role="tab" aria-selected={tab === 2} style={tabBtn(tab === 2)} onClick={() => setTab(2)}>
          渠道公告{unread.tab2 > 0 ? <span aria-label="未读" style={dot} /> : null}
        </button>
      </div>

      {rows.length === 0 ? (
        <p style={meta}>{emptyText}</p>
      ) : (
        <ul style={list}>
          {rows.map((m) => (
            <li key={m.id} style={row}>
              <button
                type="button"
                style={rowBtn}
                onClick={() => ctx.open(YOUJIAN_DETAIL_WINDOW_ID, { tab, id: m.id })}
              >
                {m.state === 1 ? <span aria-label="未读" style={dot} /> : null}
                <strong>{m.title}</strong>
                {m.hasEnclosure ? <span style={{ color: "#a60", marginLeft: 8 }}>附件</span> : null}
                <div style={meta}>{formatTime(m.createTime)}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p><button type="button" onClick={() => ctx.close()}>关闭</button></p>
    </section>
  );
}
