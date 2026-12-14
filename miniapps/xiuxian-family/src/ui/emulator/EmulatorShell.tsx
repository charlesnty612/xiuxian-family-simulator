import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CUSTOM_PRESET_ID,
  MAX_HEIGHT,
  MAX_WIDTH,
  MIN_HEIGHT,
  MIN_WIDTH,
  VIEW_PRESETS,
  loadView,
  normalizeView,
  resolveViewport,
  saveView,
  type EmulatorView,
} from "./presets.js";

/**
 * 手机模拟器外壳（显示优化：可选分辨率）。
 *
 * 做法：桌面宽屏下不直接渲染游戏，而是渲染「工具条 + 手机机身 + iframe」。
 * iframe 的宽高就是所选分辨率，iframe 内的游戏因此拿到一个真实尺寸的手机视口——
 * 媒体查询（responsive.css 的 1024 / 720 / 360 断点）、vw / dvh、window.innerWidth
 * 全部按该尺寸生效，不需要改动任何业务窗口与样式文件。
 *
 * 边界：
 * - iframe 与外壳同源，localStorage 共享，切换分辨率不丢档；
 * - 改分辨率只改 iframe 的 CSS 宽高，不重载游戏（状态与时间流不断）；
 * - 外壳只在桌面宽屏启用（见 shouldUseEmulator），真机 / 窄屏照常全屏渲染游戏。
 */

/** 机身边框厚度（CSS px），与 emulator.css 的 .wx-emu-device 保持一致。 */
const BEZEL = 12;
/** 舞台内边距，缩放计算时要扣掉。 */
const STAGE_PADDING = 16;
/** 缩放下限：窗口极小时仍保留可操作面积。 */
const MIN_SCALE = 0.25;

/** 视口宽度超过该值才默认启用外壳。 */
export const EMULATOR_MIN_WIDTH = 600;

function queryFlag(name: string): string | null {
  try {
    return new URLSearchParams(window.location.search).get(name);
  } catch {
    return null;
  }
}

/** 是否处于「被模拟器包起来的那一层」：只认自己加的 frame=1 参数，不用 self!==top 判定。 */
export function isFramed(): boolean {
  return queryFlag("frame") === "1";
}

/**
 * 是否用模拟器外壳渲染：
 * - frame=1（iframe 内）一律直接渲染游戏；
 * - ?emulator=1 / ?emulator=0 强制开 / 关；
 * - 触屏设备（hover:none + pointer:coarse）一律直接渲染游戏，避免真机被套一层机身；
 * - 其余按视口宽度 > EMULATOR_MIN_WIDTH 判定。
 */
export function shouldUseEmulator(): boolean {
  if (isFramed()) return false;
  const forced = queryFlag("emulator");
  if (forced === "1") return true;
  if (forced === "0") return false;
  try {
    if (typeof window.matchMedia === "function" && window.matchMedia("(hover: none) and (pointer: coarse)").matches) {
      return false;
    }
  } catch {
    /* matchMedia 不可用时继续按宽度判定 */
  }
  return window.innerWidth > EMULATOR_MIN_WIDTH;
}

/** iframe 地址：同页加 frame=1，去掉 emulator 开关，避免外壳套外壳。 */
function frameUrl(): string {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("frame", "1");
    url.searchParams.delete("emulator");
    return url.pathname + url.search + url.hash;
  } catch {
    return "?frame=1";
  }
}

export function EmulatorShell() {
  const [view, setView] = useState<EmulatorView>(() => loadView());
  const [reloadKey, setReloadKey] = useState(0);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stage, setStage] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const src = useMemo(() => frameUrl(), []);

  useEffect(() => {
    saveView(view);
  }, [view]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = (): void => setStage({ w: el.clientWidth, h: el.clientHeight });
    update();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : null;
    observer?.observe(el);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  const viewport = resolveViewport(view);
  const outerW = viewport.width + BEZEL * 2;
  const outerH = viewport.height + BEZEL * 2;
  const availW = Math.max(0, stage.w - STAGE_PADDING * 2);
  const availH = Math.max(0, stage.h - STAGE_PADDING * 2);
  const scale = view.fit && outerW > 0 && outerH > 0 && availW > 0 && availH > 0
    ? Math.max(MIN_SCALE, Math.min(1, availW / outerW, availH / outerH))
    : 1;

  const onPresetChange = useCallback((presetId: string): void => {
    if (presetId === CUSTOM_PRESET_ID) {
      setView((prev) => ({ ...prev, presetId: CUSTOM_PRESET_ID }));
      return;
    }
    const preset = VIEW_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setView((prev) => ({ ...prev, presetId: preset.id, width: preset.width, height: preset.height }));
  }, []);

  const onSizeChange = useCallback((axis: "width" | "height", raw: string): void => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    setView((prev) => normalizeView({ ...prev, presetId: CUSTOM_PRESET_ID, [axis]: n }));
  }, []);

  const toggleLandscape = useCallback((): void => {
    setView((prev) => ({ ...prev, landscape: !prev.landscape }));
  }, []);

  const toggleFit = useCallback((): void => {
    setView((prev) => ({ ...prev, fit: !prev.fit }));
  }, []);

  return (
    <div className="wx-emu-root" data-testid="emulator-root">
      <div className="wx-emu-toolbar" data-testid="emulator-toolbar">
        <label className="wx-emu-field">
          <span>分辨率</span>
          <select
            className="wx-emu-select"
            data-testid="emulator-preset"
            value={view.presetId}
            onChange={(e) => onPresetChange(e.target.value)}
          >
            {VIEW_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
            <option value={CUSTOM_PRESET_ID}>自定义</option>
          </select>
        </label>

        {view.presetId === CUSTOM_PRESET_ID ? (
          <span className="wx-emu-field" data-testid="emulator-custom">
            <input
              className="wx-emu-input"
              data-testid="emulator-width"
              type="number"
              inputMode="numeric"
              min={MIN_WIDTH}
              max={MAX_WIDTH}
              value={view.width}
              aria-label="视口宽度"
              onChange={(e) => onSizeChange("width", e.target.value)}
            />
            <span>×</span>
            <input
              className="wx-emu-input"
              data-testid="emulator-height"
              type="number"
              inputMode="numeric"
              min={MIN_HEIGHT}
              max={MAX_HEIGHT}
              value={view.height}
              aria-label="视口高度"
              onChange={(e) => onSizeChange("height", e.target.value)}
            />
          </span>
        ) : null}

        <button type="button" className="wx-emu-btn" data-testid="emulator-rotate" onClick={toggleLandscape}>
          {view.landscape ? "转竖屏" : "转横屏"}
        </button>
        <button type="button" className="wx-emu-btn" data-testid="emulator-fit" onClick={toggleFit}>
          {view.fit ? "缩放：适应窗口" : "缩放：100%"}
        </button>
        <button type="button" className="wx-emu-btn" data-testid="emulator-reload" onClick={() => setReloadKey((k) => k + 1)}>
          刷新游戏
        </button>
        <span className="wx-emu-hint">竖屏手机视口 · 游戏内断点按该尺寸生效</span>
      </div>

      <div className="wx-emu-stage" ref={stageRef}>
        <div className="wx-emu-scaler" style={{ width: outerW * scale, height: outerH * scale }}>
          <div
            className="wx-emu-device"
            style={{ width: outerW, height: outerH, padding: BEZEL, transform: `scale(${scale})` }}
          >
            <iframe
              key={reloadKey}
              className="wx-emu-screen"
              data-testid="emulator-screen"
              title="修仙家族模拟器"
              src={src}
              allow="autoplay; fullscreen"
              style={{ width: viewport.width, height: viewport.height }}
            />
          </div>
        </div>
      </div>

      <div className="wx-emu-status" data-testid="emulator-status">
        {viewport.width} × {viewport.height} · {view.landscape ? "横屏" : "竖屏"} · {Math.round(scale * 100)}%
      </div>
    </div>
  );
}
