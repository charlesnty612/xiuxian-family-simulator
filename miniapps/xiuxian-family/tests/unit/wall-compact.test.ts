// @vitest-environment jsdom
/**
 * 第 28 批「压缩两处墙」：祖地随行名单折叠 + 对手未解锁地域折叠。
 *
 * 口径（SSR renderToStaticMarkup + jsdom 真渲染）：
 * - 祖地：Section 折叠态（defaultOpen 由 preview 人数决定：0 不可折叠 / 1..6 展开 / 7+ 收起），
 *   body 的 hidden 属性随折叠态切换；动作行在 Section 之外、折叠态仍在可见子树；
 *   已前往走独立 Section（默认收起）。
 * - 对手：未解锁地域由 Notice 改为默认收起的 Section，信息与既有 testid 全部保留。
 */
import { describe, expect, it } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";
import { ZudiWindowView } from "../../src/ui/windows/ZudiWindow.js";
import { DuishouWindowView } from "../../src/ui/windows/DuishouWindow.js";
import { ensureZudiState } from "../../src/core/zudi.js";
import { clanRows } from "../../src/core/duishou.js";
import type { SaveData } from "../../src/core/types.js";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const deps = depsWith(20261215);

function ctxOf(data: SaveData) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: (_id: string, _payload?: unknown) => undefined,
    payload: undefined as unknown,
    refresh: () => undefined,
  };
}

function zudiHtml(data: SaveData): string {
  return renderToStaticMarkup(createElement(ZudiWindowView, { ctx: ctxOf(data), deps } as never));
}

function duishouHtml(data: SaveData): string {
  return renderToStaticMarkup(createElement(DuishouWindowView, { ctx: ctxOf(data), deps }));
}

/** jsdom 真渲染，返回宿主节点与卸载函数。 */
function mount(element: ReactElement): { host: HTMLElement; unmount: () => void } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(element);
  });
  return {
    host,
    unmount: () => {
      act(() => root.unmount());
      host.remove();
    },
  };
}

/** 取某个 testid 的 <section> 整段（这些 Section 内部无嵌套 section）。 */
function sectionHtml(html: string, testId: string): string {
  const start = html.indexOf('data-testid="' + testId + '"');
  if (start < 0) return "";
  const openAt = html.lastIndexOf("<section", start);
  const closeAt = html.indexOf("</section>", start);
  if (openAt < 0 || closeAt < 0) return "";
  return html.slice(openAt, closeAt + "</section>".length);
}

/** 取某个 testid 所在元素的开标签。 */
function openTagOf(html: string, testId: string): string {
  const i = html.indexOf('data-testid="' + testId + '"');
  if (i < 0) return "";
  const start = html.lastIndexOf("<", i);
  const end = html.indexOf(">", i);
  if (start < 0 || end < 0) return "";
  return html.slice(start, end + 1);
}

/** 取 Section 的 body 容器开标签（hidden 属性挂在它身上，不在标题 Glyph 的 aria-hidden 上）。 */
function sectionBodyTag(secHtml: string): string {
  return secHtml.match(/<div[^>]*class="wx-section-body"[^>]*>/)?.[0] ?? "";
}

/** 合格成员（jinjie>=34、在世非胚胎）。 */
function addQualified(data: SaveData, n: number, jinjie = 34): number[] {
  const ids: number[] = [];
  for (let i = 0; i < n; i++) {
    ids.push(addMember(data, { xing: "祖", ming: String(i), jinjie, death: 0, embryonic: 0 } as never));
  }
  return ids;
}

describe("祖地：本次将前往 / 本次已前往 改为 Section + 独立动作行", () => {
  it("① 新档无合格成员：Section 不可折叠（无 aria-expanded）、含无人可往、出发按钮仍在", () => {
    const html = zudiHtml(newSave());
    const sec = sectionHtml(html, "zudi-preview-section");
    expect(sec).not.toBe("");
    const head = sec.split('class="wx-section-body"')[0] ?? "";
    expect(head).toContain("本次将前往");
    expect(head).not.toContain("aria-expanded");
    expect(sec).toContain("无人可往");
    expect(html).toContain('data-testid="zudi-explore"');
  });

  it("② 7 名合格成员：默认收起（aria-expanded=false、无 wx-section-open），summary 给口径与人数，名单仍在 hidden 的 body 内且出发按钮在 Section 外可见", () => {
    const data = newSave();
    addQualified(data, 7);
    const html = zudiHtml(data);
    const sec = sectionHtml(html, "zudi-preview-section");
    expect(sec).toContain('aria-expanded="false"');
    expect(openTagOf(html, "zudi-preview-section")).not.toContain("wx-section-open");
    expect(sec).toContain("境界 34 层及以上的在世族人 7 人");
    expect(sec).toContain("点开看随行名单");
    expect(sec).toContain('data-testid="zudi-preview"');
    // SSR：折叠态 body 开标签带 hidden
    const bodyTag = sectionBodyTag(sec);
    expect(bodyTag).toContain("wx-section-body");
    expect(bodyTag).toContain("hidden");
    expect(html).toContain('data-testid="zudi-explore"');

    // jsdom：动作行在 Section 之外，且折叠态下按钮不在任何 hidden 祖先内；body 自身带 hidden
    const { host, unmount } = mount(createElement(ZudiWindowView, { ctx: ctxOf(data), deps } as never));
    try {
      const sectionEl = host.querySelector('[data-testid="zudi-preview-section"]');
      const explore = host.querySelector('[data-testid="zudi-explore"]');
      expect(sectionEl).not.toBeNull();
      expect(explore).not.toBeNull();
      expect(sectionEl!.contains(explore)).toBe(false);
      expect(explore!.closest("[hidden]")).toBeNull();
      const body = sectionEl!.querySelector(".wx-section-body");
      expect(body).not.toBeNull();
      expect(body!.hasAttribute("hidden")).toBe(true);
      expect(body!.querySelector('[data-testid="zudi-preview"]')).not.toBeNull();
    } finally {
      unmount();
    }
  });

  it("② 3 名合格成员：列表默认展开（aria-expanded=true、带 wx-section-open、body 不带 hidden）", () => {
    const data = newSave();
    addQualified(data, 3, 40);
    const html = zudiHtml(data);
    const sec = sectionHtml(html, "zudi-preview-section");
    expect(sec).toContain('aria-expanded="true"');
    expect(openTagOf(html, "zudi-preview-section")).toContain("wx-section-open");
    expect(sec).toContain("3 人 / 上限 30");
    const bodyTag = sectionBodyTag(sec);
    expect(bodyTag).toContain("wx-section-body");
    expect(bodyTag).not.toContain("hidden");
  });

  it("③ 已前往：本次已前往默认收起、summary 含已派 2 人前往、名单保留在 hidden 的 body 内、不再有出发按钮", () => {
    const data = newSave();
    const ids = addQualified(data, 2);
    const st = ensureZudiState(data);
    st.state = 1;
    st.arr = ids;
    const html = zudiHtml(data);
    const sec = sectionHtml(html, "zudi-dispatched-section");
    expect(sec).toContain('aria-expanded="false"');
    expect(sec).toContain("已派 2 人前往");
    expect(sec).toContain('data-testid="zudi-dispatched"');
    expect(sectionBodyTag(sec)).toContain("hidden");
    expect(html).not.toContain('data-testid="zudi-explore"');
  });
});

describe("对手：未解锁地域 Notice 改为默认收起的 Section", () => {
  it("④ 新档：range-lock 默认收起、summary 列出未解锁地域名，明细与页签/四行动/征讨仍在", () => {
    const html = duishouHtml(newSave());
    const sec = sectionHtml(html, "duishou-range-lock");
    expect(sec).not.toBe("");
    expect(sec).toContain('aria-expanded="false"');
    expect(sec).toContain("尚未解锁");
    expect(sec).toContain("东岭");
    expect(html).toContain("wx-bat-range-lock-list");
    expect(html).toContain("已了结 0 / 需");
    expect((html.match(/data-testid="duishou-range"/g) ?? []).length).toBe(6);
    expect(html).toContain("四行动");
    expect(html).toContain("征讨");
  });

  it("⑤ 全部地域解锁：未解锁地域 Section 不再渲染", () => {
    const data = newSave();
    // duishouOverview 口径：rangeUnlock 只看 base.duisNum >= 前置家族行数累计；
    // 设为家族总数（96）必然覆盖第 6 页所需的前 5 页累计（80），即全部解锁。
    data.base.duisNum = clanRows(deps).length;
    const html = duishouHtml(data);
    expect(html).not.toContain('data-testid="duishou-range-lock"');
    expect((html.match(/data-testid="duishou-range"/g) ?? []).length).toBe(6);
  });
});
