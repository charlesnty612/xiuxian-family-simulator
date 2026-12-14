/**
 * 邮件（系统/亲友）列表窗（youjian.panel）。
 *
 * 原文依据：WYoujian1.load 双 tab（1 系统邮件 / 2 亲友来信）、条目按时间排序、
 * 未读红点；点击条目开 WYoujian2 详情（YOUJIAN_DETAIL_WINDOW_ID，payload { tab, id }）。
 * 本地保留：未读状态（state 1 未读 / 2 已读 / 3 通知）、领取附件、删除亲友邮件。
 */
import { useState, type ReactElement } from "react";
import {
  YOUJIAN_DETAIL_WINDOW_ID,
  ensureYoujian,
  mailList,
  unreadCount,
  type MailSummary,
} from "../../core/youjian.js";
import type { SaveData } from "../../core/types.js";
import { playSfx } from "../audio/index.js";
import { EmptyState, ListItem, ScrollRegion, Tabs } from "../components/index.js";

export const OPEN_MAIL = YOUJIAN_DETAIL_WINDOW_ID;

export interface YoujianWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/** 邮件时间显示：原作按时间戳格式化成「YYYY-MM-DD HH:mm」；0／空值显示「—」。 */
export function mailTimeText(time: unknown): string {
  const n = typeof time === "number" ? time : Number(time);
  if (!Number.isFinite(n) || n <= 0) return "—";
  const d = new Date(n);
  const p = (x: number): string => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 未读数角标：0 不显示；>0 显示数字。 */
export function unreadBadgeText(data: SaveData, tab: 1 | 2): string {
  const n = unreadCount(data);
  const count = tab === 1 ? n.tab1 : n.tab2;
  return count > 0 ? String(count) : "";
}

/** 列表行点击：开详情窗（payload { tab, id }）；原 listOnEnter 的导航行为由窗口层承接。 */
export function mailOpenHandler(ctx: YoujianWindowCtx, row: MailSummary, tab: 1 | 2): void {
  playSfx("click");
  ctx.open(OPEN_MAIL, { tab, id: row.id });
}

export function YoujianWindow({ ctx }: { ctx: YoujianWindowCtx }): ReactElement {
  const data = ctx.data;
  const [tab, setTab] = useState<1 | 2>(1);
  ensureYoujian(data);
  const rows = mailList(data, tab);
  const badge1 = unreadBadgeText(data, 1);
  const badge2 = unreadBadgeText(data, 2);

  return (
    <section aria-label="邮件" data-testid="youjian-panel" className="wx-sys-window wx-sys-window-fill">
      <Tabs
        ariaLabel="邮件分类"
        value={String(tab)}
        onChange={(key) => setTab(key === "2" ? 2 : 1)}
        items={[
          {
            key: "1",
            label: "系统邮件",
            badge: badge1 || undefined,
            testId: "youjian-tab-1",
          },
          {
            key: "2",
            label: "亲友来信",
            badge: badge2 || undefined,
            testId: "youjian-tab-2",
          },
        ]}
      />

      {rows.length === 0 ? (
        <EmptyState
          testId="youjian-empty"
          icon="bag"
          title="暂无系统邮件"
          description="暂时还没有新邮件哦。"
        />
      ) : (
        <ScrollRegion className="wx-sys-scroll" testId="youjian-list-scroll">
          <ul className="wx-sys-list">
            {rows.map((row) => (
              <li key={row.id} data-testid="youjian-row">
                <ListItem
                  testId="youjian-open-mail"
                  icon="bag"
                  title={row.title || "系统邮件"}
                  subtitle={mailTimeText(row.createTime)}
                  meta={row.state === 1 ? "未读" : row.state === 3 ? "通知" : "已读"}
                  onClick={() => mailOpenHandler(ctx, row, tab)}
                />
              </li>
            ))}
          </ul>
        </ScrollRegion>
      )}
    </section>
  );
}

export default YoujianWindow;
