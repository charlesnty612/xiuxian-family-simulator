import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import { Icon } from "../components/index.js";
import { iconForOpen, uiArt } from "../assets/index.js";
import { entryAvailability } from "./unlock.js";
import { guideAnchorForWindow } from "./guideAnchors.js";
import { glyphForLabel, splitNav, type ResolvedNavEntry } from "./nav.js";
import { WINDOW_GROUPS } from "./registry.js";
import type { WindowDescriptor, WindowGroup } from "./types.js";

/**
 * 底部导航（改造规范 §7.2）：
 * - 主栏 5 槽：成员 / 功法 / 产业 / 对手 / 更多；前 4 槽由 nav.ts 优先级表取已解锁入口；
 * - 「更多」抽屉：竖排单列分组列表，每行图标 + 入口名 + 右侧状态；未解锁整行灰显，
 *   右侧写可读解锁条件（「约 N 年后开启」，不写「还需 N 月」）；
 * - 旧的「6 个分组按钮 + 横向浮层面板」形态整体废弃。
 *
 * 引导联动：focusAnchor 命中抽屉内入口时自动打开抽屉并滚动到该行（保留原自动展开行为）。
 * data-testid（feature-bar / feature-{id} / feature-group-*）与 data-guide-id 锚点全部保留。
 */

export interface FeatureBarProps {
  descriptors: WindowDescriptor[];
  totalMonths: number;
  config: GameConfig;
  onOpen: (id: string) => void;
  onLocked: (label: string, remain: number) => void;
  /** 引导当前步的 data-guide-id；命中抽屉入口时自动打开抽屉。 */
  focusAnchor?: string | null;
}

const barStyle: CSSProperties = {
  position: "relative",
  display: "flex",
  alignItems: "flex-end",
  flexWrap: "wrap",
  flexShrink: 0,
};

/** 总月数 → 可读解锁条件：按月折成年，不足一年按一年计。 */
export function unlockConditionText(remain: number): string {
  const years = Math.max(1, Math.ceil(remain / 12));
  return "约 " + years + " 年后开启";
}

export function resolveFeatureEntries(props: FeatureBarProps): ResolvedNavEntry[] {
  const resolved: ResolvedNavEntry[] = [];
  for (const descriptor of props.descriptors) {
    const entry = descriptor.entry;
    if (!entry) continue;
    const avail = entryAvailability(entry, props.totalMonths, props.config);
    if (!avail.visible) continue;
    resolved.push({
      descriptor,
      group: entry.group,
      label: entry.label,
      order: entry.order,
      locked: avail.locked,
      remain: avail.remain,
    });
  }
  const groupIdx = (g: WindowGroup): number => WINDOW_GROUPS.indexOf(g);
  resolved.sort((a, b) => groupIdx(a.group) - groupIdx(b.group) || a.order - b.order || a.label.localeCompare(b.label, "zh-CN"));
  return resolved;
}

/**
 * 引导锚点落在哪个分组：命中返回该组，未命中（锚点为空或在别处）返回 null。
 * 抽成纯函数，自动展开靠 useEffect 触发，SSR 单测看不到，逻辑本身要能被断言。
 */
export function groupForAnchor(entries: readonly ResolvedNavEntry[], anchor: string | null | undefined): WindowGroup | null {
  if (!anchor) return null;
  const hit = entries.find((e) => guideAnchorForWindow(e.descriptor.id) === anchor);
  return hit ? hit.group : null;
}

export function FeatureBar(props: FeatureBarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const entries = resolveFeatureEntries(props);
  const { main, drawer } = splitNav(entries);
  const barBg = uiArt("bar_bottom");

  // 引导指向的入口若在抽屉里，自动打开抽屉并滚动到该行。
  useEffect(() => {
    const anchor = props.focusAnchor;
    if (!anchor) return;
    const hit = entries.find((e) => guideAnchorForWindow(e.descriptor.id) === anchor);
    if (!hit) return;
    setDrawerOpen(true);
    const row = rowRefs.current[hit.descriptor.id];
    row?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focusAnchor, props.totalMonths]);

  // 点栏外或按 Esc 收起抽屉。
  useEffect(() => {
    if (!drawerOpen) return;
    const onPointerDown = (ev: PointerEvent): void => {
      const nav = navRef.current;
      const target = ev.target;
      if (nav && target instanceof Node && nav.contains(target)) return;
      setDrawerOpen(false);
    };
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [drawerOpen]);

  const handleEntry = (e: ResolvedNavEntry): void => {
    if (e.locked) {
      props.onLocked(e.label, e.remain);
      return;
    }
    props.onOpen(e.descriptor.id);
  };

  const renderSlot = (e: ResolvedNavEntry): ReactNode => {
    const openId = e.descriptor.entry?.openId;
    const anchor = guideAnchorForWindow(e.descriptor.id);
    return (
      <button
        key={e.descriptor.id}
        type="button"
        className="wx-shell-feature-slot"
        data-testid={"feature-" + e.descriptor.id}
        data-guide-id={anchor}
        onClick={() => handleEntry(e)}
      >
        <Icon art={iconForOpen(openId ?? "")} size={24} fallbackGlyph={glyphForLabel(e.label)} className="wx-shell-feature-slot-icon" />
        <span className="wx-shell-feature-slot-label">{e.label}</span>
      </button>
    );
  };

  const renderRow = (e: ResolvedNavEntry): ReactNode => {
    const openId = e.descriptor.entry?.openId;
    const anchor = guideAnchorForWindow(e.descriptor.id);
    return (
      <button
        key={e.descriptor.id}
        ref={(el) => {
          rowRefs.current[e.descriptor.id] = el;
        }}
        type="button"
        className={"wx-shell-feature-row" + (e.locked ? " wx-shell-feature-row-locked" : "")}
        data-testid={"feature-" + e.descriptor.id}
        data-locked={e.locked ? "true" : "false"}
        data-guide-id={anchor}
        onClick={() => handleEntry(e)}
      >
        <Icon
          art={iconForOpen(openId ?? "")}
          size={22}
          fallbackGlyph={glyphForLabel(e.label)}
          className={"wx-shell-feature-row-icon" + (e.locked ? " wx-shell-feature-row-icon-locked" : "")}
        />
        <span className="wx-shell-feature-row-label">{e.label}</span>
        <span className="wx-shell-feature-row-state">{e.locked ? unlockConditionText(e.remain) : ""}</span>
      </button>
    );
  };

  return (
    <nav
      ref={navRef}
      style={{ ...barStyle, backgroundImage: "url(" + barBg.url + ")", backgroundSize: "cover", backgroundPosition: "center" }}
      className="wx-shell-feature-bar"
      data-testid="feature-bar"
      aria-label="底部功能栏"
    >
      <div className="wx-shell-feature-main" data-testid="feature-main">
        {main.map((m) => renderSlot(m.entry))}
        <button
          type="button"
          className={"wx-shell-feature-more" + (drawerOpen ? " wx-shell-feature-more-open" : "")}
          data-testid="feature-more"
          aria-expanded={drawerOpen}
          aria-controls="feature-drawer"
          onClick={() => setDrawerOpen((v) => !v)}
        >
          <Icon art={iconForOpen("")} size={24} fallbackGlyph="filter" className="wx-shell-feature-more-icon" />
          <span className="wx-shell-feature-more-label">更多</span>
        </button>
      </div>

      <div
        id="feature-drawer"
        className="wx-shell-feature-drawer"
        role="group"
        aria-label="全部功能入口"
        data-testid="feature-drawer"
        data-open={drawerOpen ? "true" : "false"}
        aria-hidden={!drawerOpen}
      >
        {drawer.map(({ group, list }) => (
          <section key={group} className="wx-shell-drawer-group" data-testid={"feature-group-" + group}>
            <h3 className="wx-shell-drawer-group-title">{group}</h3>
            <div className="wx-shell-drawer-rows">{list.map(renderRow)}</div>
          </section>
        ))}
      </div>
    </nav>
  );
}
