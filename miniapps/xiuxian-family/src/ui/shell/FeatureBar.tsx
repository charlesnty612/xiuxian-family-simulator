import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import { Icon } from "../components/index.js";
import { iconForOpen, uiArt } from "../assets/index.js";
import { entryAvailability } from "./unlock.js";
import { WINDOW_GROUPS } from "./registry.js";
import { guideAnchorForWindow } from "./guideAnchors.js";
import type { WindowDescriptor, WindowGroup } from "./types.js";

/**
 * 底部功能栏：由注册表 entry 生成，先按组（修炼/经营/对外/装备/成员/系统）收纳，
 * 组本身是一枚按钮——点一下展开该组的全部入口（含未解锁，灰显并标「还需 N 月开启」），
 * 再点一下或点栏外收起。栏上只留分组，主栏高度从两行压回一行，家谱区多出约 60px。
 *
 * 收纳口径（本轮）：入口一律留在自己 entry.group 声明的组里，不再把未解锁项抽到
 * 末尾的「未解锁 N」抽屉——原来 12 个未解锁入口脱离分组后，玩家长时间看不到
 * 「修炼」组里其实还有地脉/灵纹/大阵。
 *
 * P3 表现口径（P3-接口与边界 §4.2）：
 * - 底栏背景用 A 的 bar_bottom；入口图标按 openId 走 iconForOpen（open_{openId}aa）；
 * - entry 没有 openId 时不画图标，只显示文字，避免随便配一张不相关的图；
 * - 横向滚动 + 分组，按钮触控 ≥44px；引导锚点由 guideAnchors 映射到 data-guide-id。
 *
 * 引导联动：面板收起时里面的入口会被 CSS 隐藏，引导若正指向其中一枚（例如开局第 2 步
 * 圈选功法入口），玩家会看到「点这里」却没有可点的按钮。故 focusAnchor 命中某组入口时
 * 自动展开该组，展开后引导的圈选与点击都恢复正常。
 */

export interface FeatureBarProps {
  descriptors: WindowDescriptor[];
  totalMonths: number;
  config: GameConfig;
  onOpen: (id: string) => void;
  onLocked: (label: string, remain: number) => void;
  /** 引导当前步的 data-guide-id；命中某组入口时自动展开该组。 */
  focusAnchor?: string | null;
}

// 桌面端整行可换行：1440 实测总宽超视口时，横向滚动会把末项切掉一半按钮，
// 与「无整页横向溢出、按钮不裁切」口径冲突；窄屏仍由 responsive.css 覆盖回横滚。
const barStyle: CSSProperties = {
  // flexShrink:0：功能栏是根列布局的 flex 子项，默认会被压缩；压缩后再 overflow:hidden
  // 会把折行出来的组整行裁掉（768/360 实测）。宁可让地图区收缩，也不裁功能入口。
  display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap", flexShrink: 0, overflow: "visible",
  // 左右各留 60px：底条两端是金色卷草角花（宽约 70px），贴边会把首尾组按钮压在花纹上看不清。
  padding: "8px 60px", WebkitOverflowScrolling: "touch", scrollbarWidth: "thin",
};
const groupStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, flexShrink: 0 };
// 只写结构：尺寸（min-width/padding/font-size/gap）交给 shell.css 的基础规则，
// 窄屏才覆盖得动——内联样式优先级高于样式表，写在这里 responsive.css 就压不住。
const groupBtnStyle: CSSProperties = {
  display: "inline-flex", alignItems: "center", justifyContent: "center",
  cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap", flexShrink: 0,
};
const countStyle: CSSProperties = {
  fontSize: 11, fontWeight: 600, letterSpacing: 0, padding: "0 6px", borderRadius: 999, lineHeight: 1.5,
};
const btnStyle: CSSProperties = {
  display: "inline-flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2,
  minWidth: 56, minHeight: 46, padding: "5px 10px", fontSize: 13, cursor: "pointer", fontFamily: "inherit",
  whiteSpace: "nowrap", flexShrink: 0,
};

interface ResolvedEntry {
  descriptor: WindowDescriptor;
  group: WindowGroup;
  label: string;
  order: number;
  locked: boolean;
  remain: number;
}

export function resolveFeatureEntries(props: FeatureBarProps): ResolvedEntry[] {
  const resolved: ResolvedEntry[] = [];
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
 * 抽成纯函数，是因为自动展开靠 useEffect 触发，SSR 单测看不到，逻辑本身要能被断言。
 */
export function groupForAnchor(entries: readonly ResolvedEntry[], anchor: string | null | undefined): WindowGroup | null {
  if (!anchor) return null;
  const hit = entries.find((e) => guideAnchorForWindow(e.descriptor.id) === anchor);
  return hit ? hit.group : null;
}

export function FeatureBar(props: FeatureBarProps) {
  const [openGroup, setOpenGroup] = useState<WindowGroup | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const entries = resolveFeatureEntries(props);
  const groups = WINDOW_GROUPS
    .map((group) => ({ group, list: entries.filter((e) => e.group === group) }))
    .filter((g) => g.list.length > 0);
  const barBg = uiArt("bar_bottom");

  // 引导指向的入口若在收起的组里，自动把该组展开（开局第 2 步圈的就是「修炼」组的功法入口）。
  // entries 每次渲染都是新数组，依赖里只放锚点与总月数，避免每次渲染都跑一遍。
  useEffect(() => {
    const group = groupForAnchor(entries, props.focusAnchor);
    if (group) setOpenGroup(group);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focusAnchor, props.totalMonths]);

  // 点栏外或按 Esc 收起：面板是浮在底栏上方的，不收起来会挡住家谱地图。
  useEffect(() => {
    if (openGroup === null) return;
    const onPointerDown = (ev: PointerEvent): void => {
      const nav = navRef.current;
      const target = ev.target;
      if (nav && target instanceof Node && nav.contains(target)) return;
      setOpenGroup(null);
    };
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") setOpenGroup(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openGroup]);

  const renderButton = (e: ResolvedEntry): ReactNode => {
    const openId = e.descriptor.entry?.openId;
    const anchor = guideAnchorForWindow(e.descriptor.id);
    return (
      <button
        key={e.descriptor.id}
        type="button"
        style={btnStyle}
        className="wx-shell-feature-btn"
        data-testid={"feature-" + e.descriptor.id}
        data-locked={e.locked ? "true" : "false"}
        data-guide-id={anchor}
        title={e.locked ? e.label + "：还需 " + e.remain + " 月开启" : e.label}
        onClick={() => {
          // 点入口即收起面板：面板浮在地图上方，不收起会挡住刚打开的窗口。
          setOpenGroup(null);
          if (e.locked) props.onLocked(e.label, e.remain);
          else props.onOpen(e.descriptor.id);
        }}
      >
        {typeof openId === "number" ? (
          <Icon
            art={iconForOpen(openId)}
            size={24}
            className={"wx-shell-feature-icon" + (e.locked ? " wx-shell-feature-icon-locked" : "")}
          />
        ) : null}
        <span>{e.locked ? "🔒 " + e.label : e.label}</span>
        {e.locked ? <span className="wx-shell-feature-remain">{"还需 " + e.remain + " 月开启"}</span> : null}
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
        {groups.map(({ group, list }) => {
          const panelId = "wx-shell-feature-panel-" + group;
          const open = openGroup === group;
          const lockedCount = list.filter((e) => e.locked).length;
          return (
            <div
              key={group}
              style={groupStyle}
              className="wx-shell-feature-group"
              data-testid={"feature-group-" + group}
              data-open={open ? "true" : "false"}
            >
              <button
                type="button"
                style={groupBtnStyle}
                className="wx-shell-feature-group-btn"
                data-testid={"feature-group-btn-" + group}
                data-open={open ? "true" : "false"}
                aria-expanded={open}
                aria-controls={panelId}
                title={
                  group + "：" + list.length + " 项，已解锁 " + (list.length - lockedCount) + " 项" +
                  (lockedCount > 0 ? "，未解锁 " + lockedCount + " 项" : "")
                }
                onClick={() => setOpenGroup(open ? null : group)}
              >
                <span className="wx-shell-feature-group-name">{group}</span>
                <span style={countStyle} className="wx-shell-feature-group-count" data-testid={"feature-group-count-" + group}>
                  {list.length}
                </span>
              </button>
            </div>
          );
        })}
      </div>
      {/* 面板是 feature-main 的兄弟节点：main 在 ≤1024 是 overflow-x:auto 的横滚容器，
          挂在它内部会被横向裁剪，浮不到底栏上方。面板始终在 DOM 里（data-open=false 由 CSS 隐藏），
          引导锚点与测试口径都不随展开状态变化。 */}
      {groups.map(({ group, list }) => {
        const open = openGroup === group;
        return (
          <div
            key={group}
            id={"wx-shell-feature-panel-" + group}
            className="wx-shell-feature-panel"
            role="group"
            aria-label={group + "功能"}
            data-testid={"feature-group-panel-" + group}
            data-open={open ? "true" : "false"}
          >
            {list.map(renderButton)}
          </div>
        );
      })}
    </nav>
  );
}
