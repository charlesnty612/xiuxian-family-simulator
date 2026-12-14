/**
 * 邮件列表窗（youjian.panel）：两个 tab（系统邮件 arr1 / 渠道公告 arr2）+ 列表 +
 * 未读红点 + 不同空态文案 + 点行开详情窗。
 *
 * 原文依据：WYoujian1.load（tab 点击回调 topIdx=e 后 showWYoujian1）、
 * showWYoujian1（tab0→arr1 / tab1→arr2，node_2 空态 + xxNolStrgt(2)/(3)），
 * bindItem（title / xxSysjTimeStr(create_time) / state==1 红点 / 点行 xxOpenWsj(WYoujian2,{type,info,_func})）、
 * redFunc（emailXXSJyOUJIAN(1/2) tab 未读标记）。
 *
 * P3：表现层统一（WxButton/Icon/空态/toast/音效/≥44px/内滚），保留既有 data-testid；
 * 业务与存档口径不变（仍只经 ctx.mutate 写盘，关闭走 ctx.close）。
 */
import { useState, type ReactElement } from "react";
import {
  YOUJIAN_DETAIL_WINDOW_ID,
  ensureYoujian,
  mailList,
  unreadCount,
} from "../../core/youjian.js";
import type { SaveData } from "../../core/types.js";
import { iconForTop } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import { EmptyState, Icon, ScrollRegion, Tag, WxButton } from "../components/index.js";

export interface YoujianCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/** 毫秒时间戳 →「YYYY-MM-DD HH:mm」；0/非法显示「—」（无墙钟依赖）。 */
function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 空态文案：原文 xxNolStrgt(2)=「暂时还没有新邮件哦」、xxNolStrgt(3)=「暂时还没有公告哦」；
 * 前半句沿用 P2 既有文案（既有测试与本机旧档说明都以此为准），后半句补原作文案与投递说明。
 */
export const YOUJIAN_EMPTY_TAB1 = "暂无系统邮件（暂时还没有新邮件哦）。家族大事与事件奖励会投递到这里。";
export const YOUJIAN_EMPTY_TAB2 = "暂无渠道公告（暂时还没有公告哦）。公告会按开放时间出现在这里。";

export function YoujianWindow({ ctx }: { ctx: YoujianCtx }): ReactElement {
  ensureYoujian(ctx.data);
  const [tab, setTab] = useState<1 | 2>(1);
  const rows = mailList(ctx.data, tab);
  const unread = unreadCount(ctx.data);
  const emptyText = tab === 1 ? YOUJIAN_EMPTY_TAB1 : YOUJIAN_EMPTY_TAB2;

  const pickTab = (next: 1 | 2): void => {
    playSfx("click");
    setTab(next);
  };

  const openMail = (id: number): void => {
    playSfx("click");
    ctx.open(YOUJIAN_DETAIL_WINDOW_ID, { tab, id });
  };

  return (
    <section aria-label="邮件" data-testid="youjian-panel" className="wx-sys-window">
      <h2 className="wx-sys-title">
        <Icon art={iconForTop("youjian")} size={26} className="wx-sys-title-icon" />
        邮件
      </h2>
      <div role="tablist" aria-label="邮件分类" className="wx-sys-tabs">
        <WxButton
          variant={tab === 1 ? "primary" : "normal"}
          className="wx-sys-tab"
          testId="youjian-tab-1"
          onClick={() => pickTab(1)}
        >
          系统邮件
          {unread.tab1 > 0 ? <Tag tone="danger" className="wx-sys-dot">未读 {unread.tab1}</Tag> : null}
        </WxButton>
        <WxButton
          variant={tab === 2 ? "primary" : "normal"}
          className="wx-sys-tab"
          testId="youjian-tab-2"
          onClick={() => pickTab(2)}
        >
          渠道公告
          {unread.tab2 > 0 ? <Tag tone="danger" className="wx-sys-dot">未读 {unread.tab2}</Tag> : null}
        </WxButton>
      </div>

      {rows.length === 0 ? (
        <div data-testid="youjian-empty">
          <EmptyState text={emptyText} />
        </div>
      ) : (
        <ScrollRegion className="wx-sys-scroll" testId="youjian-scroll">
          <ul className="wx-sys-mail-list">
            {rows.map((m) => (
              <li key={m.id} className="wx-sys-mail-row" data-testid="youjian-row">
                <button
                  type="button"
                  className="wx-sys-mail-btn"
                  data-testid="youjian-open-mail"
                  onClick={() => openMail(m.id)}
                  title={"打开「" + m.title + "」"}
                >
                  <span className="wx-sys-mail-head">
                    {m.state === 1 ? <span className="wx-sys-unread" aria-label="未读" /> : null}
                    <strong className="wx-sys-mail-title">{m.title}</strong>
                    {m.hasEnclosure ? <Tag tone="gold">附件</Tag> : null}
                  </span>
                  <span className="wx-sys-meta">{formatTime(m.createTime)}</span>
                </button>
              </li>
            ))}
          </ul>
        </ScrollRegion>
      )}
      <div className="wx-sys-toolbar">
        <WxButton onClick={() => ctx.close()}>关闭</WxButton>
      </div>
    </section>
  );
}

export default YoujianWindow;
