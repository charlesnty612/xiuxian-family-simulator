import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createDefaultSave } from "../../src/core/index.js";
import {
  MAX_LONG_SIDE,
  MIN_HEIGHT,
  MIN_WIDTH,
  PORTRAIT_BASE,
  applyOrientation,
  sizeFor,
  type Orientation,
  type WindowHandle,
} from "../../src/ui/shell/orientation.js";
import { SettingsWindow, type SettingsWindowContext } from "../../src/ui/windows/SettingsWindow.js";

/**
 * 窗口方向的口径测试。
 *
 * 为什么基准是 480 × 960：宿主独立窗口的宽度有 480 的硬下限——实测请求 320 / 360 / 400 / 460
 * 都会被压回 480，高度不受限。所以「竖屏」= 480 宽、960 高，「横屏」= 长短边对调 960 × 480；
 * 断言的是这条口径本身，改了基准或算错比例这里必须红。
 */

/** 伪造宿主窗口句柄：记录 update 收到的补丁，getState 返回给定模式。 */
function fakeHandle(mode: "inline" | "window", size = { width: 800, height: 975 }) {
  const patches: Array<Record<string, number | string | boolean>> = [];
  const handle: WindowHandle = {
    getState: async () => ({ mode, window: mode === "window" ? { width: size.width, height: size.height } : undefined }),
    update: async (patch) => {
      patches.push(patch as Record<string, number | string | boolean>);
      return { mode: "window", window: { width: Number(patch.width ?? size.width), height: Number(patch.height ?? size.height) } };
    },
  };
  return { handle, patches };
}

/** 1080p 桌面减去任务栏后的可用区（与实测机器一致）。 */
const AVAIL_1080P = { width: 1920, height: 1032 };

describe("窗口方向尺寸口径", () => {
  it("竖屏是 480 宽、尽量高的窗口，比例不宽于 1:2", () => {
    const size = sizeFor("portrait", AVAIL_1080P);
    expect(size.width).toBe(MIN_WIDTH);
    expect(size.height).toBe(952); // 1032 - 80 余量，未超过 960 基准
    expect(size.width / size.height).toBeLessThan(0.6);
  });

  it("横屏把长短边对调：宽 960、高 480", () => {
    const size = sizeFor("landscape", AVAIL_1080P);
    expect(size).toEqual({ width: 960, height: 480 });
    expect(size.width).toBeGreaterThan(size.height);
  });

  it("小屏也不低于宿主 480 的宽度下限", () => {
    const size = sizeFor("portrait", { width: 1024, height: 640 });
    expect(size.width).toBe(MIN_WIDTH);
    expect(size.height).toBeGreaterThanOrEqual(MIN_HEIGHT);
  });

  it("长边不超过上限，避免横屏铺满整块桌面", () => {
    const size = sizeFor("landscape", { width: 3840, height: 2160 });
    expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(MAX_LONG_SIDE);
  });

  it("基准常量与「1:2 手机比例」一致", () => {
    expect(PORTRAIT_BASE.width * 2).toBe(PORTRAIT_BASE.height);
  });
});

describe("切换窗口方向", () => {
  it("竖屏：把 480 × 952 交给宿主窗口，并记住选择", async () => {
    const { handle, patches } = fakeHandle("window");
    const stored: Orientation[] = [];
    const result = await applyOrientation("portrait", { handle, avail: AVAIL_1080P, store: (o) => stored.push(o) });
    expect(result).toBe("applied");
    expect(patches).toEqual([{ width: 480, height: 952 }]);
    expect(stored).toEqual(["portrait"]);
  });

  it("横屏：把 960 × 480 交给宿主窗口，并记住选择", async () => {
    const { handle, patches } = fakeHandle("window");
    const stored: Orientation[] = [];
    const result = await applyOrientation("landscape", { handle, avail: AVAIL_1080P, store: (o) => stored.push(o) });
    expect(result).toBe("applied");
    expect(patches).toEqual([{ width: 960, height: 480 }]);
    expect(stored).toEqual(["landscape"]);
  });

  it("内嵌在文件面板里时不发 update，只回报 inline", async () => {
    const { handle, patches } = fakeHandle("inline");
    const result = await applyOrientation("landscape", { handle, avail: AVAIL_1080P, store: () => undefined });
    expect(result).toBe("inline");
    expect(patches).toEqual([]);
  });

  it("宿主没有窗口接口时回报 unsupported", async () => {
    const result = await applyOrientation("portrait", { handle: undefined, avail: AVAIL_1080P, store: () => undefined });
    expect(result).toBe("unsupported");
  });

  it("宿主拒绝改尺寸时回报 failed，不谎报已切换", async () => {
    const handle: WindowHandle = {
      getState: async () => ({ mode: "window", window: { width: 800, height: 975 } }),
      update: async () => {
        throw { code: "NOT_PERMITTED", message: "not_permitted" };
      },
    };
    const stored: Orientation[] = [];
    const result = await applyOrientation("portrait", { handle, avail: AVAIL_1080P, store: (o) => stored.push(o) });
    expect(result).toBe("failed");
    expect(stored).toEqual([]);
  });
});

describe("设置窗的屏幕方向入口", () => {
  const ctx: SettingsWindowContext = {
    data: createDefaultSave(),
    mutate: () => undefined,
    close: () => undefined,
    open: () => undefined,
    payload: undefined,
    refresh: () => undefined,
  };

  it("渲染竖屏 / 横屏两个按钮，无宿主接口时置灰并说明", () => {
    const html = renderToString(createElement(SettingsWindow, { ctx }));
    expect(html).toContain('data-testid="settings-orientation"');
    expect(html).toContain('data-testid="settings-orientation-portrait"');
    expect(html).toContain('data-testid="settings-orientation-landscape"');
    expect(html).toContain("竖屏");
    expect(html).toContain("横屏");
    // Node 环境下没有 window.miniapp：按钮必须 disabled，且状态行据实说明，而不是假装能切。
    // 先取出该按钮所在的标签片段再断言含 disabled，不依赖 disabled 与 data-testid 的属性顺序
    // （WxButton 可能把 disabled 渲染在 data-testid 之前）。
    const portraitTag = ((): string => {
      const at = html.indexOf('data-testid="settings-orientation-portrait"');
      expect(at).toBeGreaterThan(-1);
      return html.slice(html.lastIndexOf("<", at), html.indexOf(">", at) + 1);
    })();
    expect(portraitTag).toMatch(/\bdisabled(?:="")?\b/);
    expect(html).toContain("宿主未提供窗口接口");
  });
});
