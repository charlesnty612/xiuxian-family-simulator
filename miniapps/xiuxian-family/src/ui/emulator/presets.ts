/**
 * 模拟器视口预设与持久化（显示优化：可选分辨率）。
 *
 * 口径：
 * - 预设只是「iframe 视口尺寸」，不改任何业务布局；游戏里的 @media 断点按 iframe 的真实宽高生效。
 * - 选中项落 localStorage（键见 EMULATOR_STORAGE_KEY），与存档分键（xxsj_ 前缀）不冲突。
 * - 读写都包 try/catch：隐私模式或被禁用存储时退回默认值，不得让外壳渲染失败。
 */

export interface EmulatorView {
  /** 预设 id；"custom" 表示用 width/height 手填值。 */
  presetId: string;
  /** 竖屏基准宽（CSS px）。横屏时与 height 互换，不在这里存方向后的值。 */
  width: number;
  /** 竖屏基准高（CSS px）。 */
  height: number;
  /** 是否横屏（宽高互换）。 */
  landscape: boolean;
  /** true=按窗口可用空间等比缩小（不超过 100%）；false=固定 100% 原始像素。 */
  fit: boolean;
}

export interface ViewPreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

export const CUSTOM_PRESET_ID = "custom";

/** 主流竖屏机型档位；标签里的机型只作尺寸参考，不承诺与真机完全一致。 */
export const VIEW_PRESETS: readonly ViewPreset[] = [
  { id: "320x568", label: "320 × 568（小屏）", width: 320, height: 568 },
  { id: "360x640", label: "360 × 640（安卓基准）", width: 360, height: 640 },
  { id: "375x667", label: "375 × 667（iPhone 8）", width: 375, height: 667 },
  { id: "390x844", label: "390 × 844（iPhone 14）", width: 390, height: 844 },
  { id: "412x915", label: "412 × 915（安卓大屏）", width: 412, height: 915 },
  { id: "430x932", label: "430 × 932（Pro Max）", width: 430, height: 932 },
  { id: "768x1024", label: "768 × 1024（平板竖屏）", width: 768, height: 1024 },
];

export const MIN_WIDTH = 240;
export const MAX_WIDTH = 1920;
export const MIN_HEIGHT = 320;
export const MAX_HEIGHT = 2560;

export const EMULATOR_STORAGE_KEY = "xiuxian_emulator_view_v1";

export const DEFAULT_VIEW: EmulatorView = {
  presetId: "390x844",
  width: 390,
  height: 844,
  landscape: false,
  fit: true,
};

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  const rounded = Math.round(n);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

/** 把任意输入收敛成合法视口：尺寸夹到 [MIN, MAX]，预设 id 认不出来就退回默认预设。 */
export function normalizeView(raw: unknown): EmulatorView {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_VIEW };
  const r = raw as Partial<Record<keyof EmulatorView, unknown>>;
  const preset = VIEW_PRESETS.find((p) => p.id === r.presetId);
  const presetId = r.presetId === CUSTOM_PRESET_ID || preset ? (r.presetId as string) : DEFAULT_VIEW.presetId;
  const base = preset ?? VIEW_PRESETS.find((p) => p.id === DEFAULT_VIEW.presetId)!;
  return {
    presetId,
    width: clampInt(r.width, MIN_WIDTH, MAX_WIDTH, base.width),
    height: clampInt(r.height, MIN_HEIGHT, MAX_HEIGHT, base.height),
    landscape: r.landscape === true,
    fit: r.fit !== false,
  };
}

export function loadView(): EmulatorView {
  try {
    const text = window.localStorage.getItem(EMULATOR_STORAGE_KEY);
    if (!text) return { ...DEFAULT_VIEW };
    return normalizeView(JSON.parse(text));
  } catch {
    return { ...DEFAULT_VIEW };
  }
}

export function saveView(view: EmulatorView): void {
  try {
    window.localStorage.setItem(EMULATOR_STORAGE_KEY, JSON.stringify(view));
  } catch {
    /* 存储不可用时只影响「下次打开记住选择」，不影响本次渲染 */
  }
}

/** 实际视口尺寸：横屏时宽高互换。 */
export function resolveViewport(view: EmulatorView): { width: number; height: number } {
  return view.landscape ? { width: view.height, height: view.width } : { width: view.width, height: view.height };
}
