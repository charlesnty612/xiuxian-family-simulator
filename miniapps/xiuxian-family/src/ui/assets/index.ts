/**
 * 素材访问层（A 素材与视觉基座）
 *
 * 口径出处：
 * - `P3-接口与边界.md` §4.1「素材索引」：所有窗口只经这一层取路径；图片缺失显示统一本地 fallback 并记录，
 *   不显示 broken-image；表内 `img` 只作索引键，实际读本地 `totem/guard_{img}` 等文件。
 * - `P3-素材清单与规范.md` §2：头像 sex{1|2}_stage{1..7}_v{1..3} 与 embryo 的命名、七档年龄与驻颜口径、
 *   以及 icon/totem/estate/beast/emote/event/infer/ui/audio 的文件命名。
 * - `P3-内部接口约定.md` §1：函数签名与 ART_BASE 约定。
 *
 * 本文件是纯函数模块：不访问 DOM、不读存档、不引样式，服务端渲染与单测可直接调用。
 * 所有函数都不抛异常，缺项一律回落到 frame_popup。
 */
import { ART_INDEX } from "./artIndex.js";
import type { ArtKey } from "./artIndex.js";

export type { ArtKey };

/** 素材索引项，与 scripts/sync-art.mjs 生成的 ART_INDEX 值结构一致。 */
export interface ArtMeta {
  file: string;
  width: number;
  height: number;
  bytes: number;
}

/** 素材引用：所有窗口统一拿这个结构渲染。 */
export interface ArtRef {
  key: string;
  url: string;
  width: number;
  height: number;
}

/** 头像角色入参，字段与 RoleInfo1Row 的子集对齐（不改存档结构）。 */
export interface AvatarRoleInput {
  id: number;
  sex: number;
  age: number;
  zhuyan: number;
  embryonic: number;
  /**
   * 十部位（原作 buwei）：原作立绘按它换装，本地只把十格之和折成 v1–v3 三档。
   * 提供时**优先于 id** 决定变体——这是「预览的老祖与确认后的成员行同脸」的唯一依据：
   * 页一还没有成员 id，只有 buwei 是两边都拿得到的同一份数据。缺省时仍按 id 定变体。
   */
  buwei?: Record<string, number>;
}

/** 运行时素材根路径：public/assets/art 由 scripts/sync-art.mjs 生成。 */
export const ART_BASE = "/assets/art/";

/** 统一 fallback：窗口弹窗底框，缺图时仍是一张完整国风图而不是破图。 */
export const FALLBACK_ART_KEY = "ui/frame_popup";

const INDEX_TABLE = ART_INDEX as Record<string, ArtMeta | undefined>;
const FALLBACK_META = INDEX_TABLE.frame_popup;
const FALLBACK_FILE = "ui/frame_popup.webp";

export const FALLBACK_ART_URL = ART_BASE + (FALLBACK_META ? FALLBACK_META.file : FALLBACK_FILE);

export const FALLBACK_ART: ArtRef = {
  key: FALLBACK_ART_KEY,
  url: FALLBACK_ART_URL,
  width: FALLBACK_META ? FALLBACK_META.width : 0,
  height: FALLBACK_META ? FALLBACK_META.height : 0,
};

/** 记录过的缺图键（去重、排序后返回，便于验收输出缺项清单）。 */
const missingKeys = new Set<string>();

/** 读取本期出现过的缺图键：排序稳定、去重。 */
export function missingArtKeys(): string[] {
  return Array.from(missingKeys).sort();
}

function noteMissing(key: string): void {
  missingKeys.add(key);
}

function toFinite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** img 既可能是 number（如 100010）也可能是 string（如 "201aa"）；非法值返回空串表示无法构造键。 */
function normalizeImg(img: number | string | null | undefined): string {
  if (typeof img === "number") {
    if (!Number.isFinite(img)) return "";
    return String(Math.trunc(img));
  }
  if (typeof img === "string") return img.trim();
  return "";
}

/**
 * 精确解析索引键。容错 ui/ 前缀：索引键是 `frame_window`，文件却是 `ui/frame_window.webp`，
 * 调用方写 "ui/frame_window" 或 "frame_window" 都应命中。
 */
function resolve(key: string): ArtRef | null {
  const aliases = [key];
  if (key.startsWith("ui/")) aliases.push(key.slice(3));
  else aliases.push("ui/" + key);

  for (const alias of aliases) {
    const meta = alias ? INDEX_TABLE[alias] : undefined;
    if (meta) {
      return { key: alias, url: ART_BASE + meta.file, width: meta.width, height: meta.height };
    }
  }
  return null;
}

/** 精确键之外再容忍缺 "aa" 后缀的请求（表里 img 常写 201，文件是 guard_201aa）。 */
function resolveLoose(key: string): ArtRef | null {
  if (!key) return null;
  const direct = resolve(key);
  if (direct) return direct;
  if (key.endsWith("aa")) return null;
  return resolve(key + "aa");
}

/** 按键取素材；缺项记入 missing 列表并返回统一 fallback。 */
export function artRef(key: string): ArtRef {
  const raw = typeof key === "string" ? key.trim() : "";
  const hit = raw ? resolveLoose(raw) : null;
  if (hit) return hit;
  if (raw) noteMissing(raw);
  return FALLBACK_ART;
}

/** 键是否存在（含 ui 前缀与 aa 后缀容错）。 */
export function hasArt(key: string): boolean {
  const raw = typeof key === "string" ? key.trim() : "";
  return raw.length > 0 && resolveLoose(raw) !== null;
}

/** 取 URL；缺项回落 fallback 且不抛异常。 */
export function artUrl(key: string): string {
  return artRef(key).url;
}

/** 前缀 + img 的键映射：先试 `prefix+img`，再试 `prefix+img+aa`，都不中则 fallback。 */
function pickKeyed(prefix: string, img: number | string | null | undefined): ArtRef {
  const raw = normalizeImg(img);
  if (raw) {
    const hit = resolve(prefix + raw) ?? (raw.endsWith("aa") ? null : resolve(prefix + raw + "aa"));
    if (hit) return hit;
    noteMissing(prefix + raw);
  }
  return FALLBACK_ART;
}

/**
 * 年龄 → 头像档位。口径见 P3-素材清单与规范 §2.1：
 * 1–3 岁=1，4–10=2，11–18=3，19–30=4，31–50=5，51–80=6，81+=7；非法/NaN → 4（青年，避免出现空头像）。
 */
export function avatarStageForAge(age: number): number {
  if (typeof age !== "number" || !Number.isFinite(age)) return 4;
  const value = Math.floor(age);
  if (value < 1) return 4;
  if (value <= 3) return 1;
  if (value <= 10) return 2;
  if (value <= 18) return 3;
  if (value <= 30) return 4;
  if (value <= 50) return 5;
  if (value <= 80) return 6;
  return 7;
}

/**
 * 变体档位：v1–v3。
 * - 有 buwei（原作十部位）时按其十格之和取档：同一角色确认前后 buwei 不变 → 变体不变（不换脸），
 *   换一批重抽 buwei → 变体跟着换；
 * - 无 buwei 时保持既有 id 口径 ((id%3)+3)%3+1，其他成员头像与全局分布零变化。
 */
export function avatarVariantOf(role: AvatarRoleInput): number {
  const cells = role?.buwei;
  if (cells && typeof cells === "object") {
    let sum = 0;
    let seen = 0;
    for (let i = 1; i <= 10; i++) {
      const v = Number(cells[String(i)]);
      if (Number.isFinite(v)) {
        sum += Math.trunc(v);
        seen++;
      }
    }
    // 十格都没填（空对象）视为没有 buwei，回落 id 口径，避免所有人挤到同一档。
    if (seen > 0) return ((sum % 3) + 3) % 3 + 1;
  }
  const id = Math.trunc(toFinite(role?.id));
  return ((id % 3) + 3) % 3 + 1;
}

/**
 * 角色头像。口径：
 * - 胚胎优先（embryonic>=1 → embryo），驻颜（zhuyan>0）固定 stage4；
 * - sex 非 1/2 视作 1；变体见 avatarVariantOf（有 buwei 按 buwei，无 buwei 按稳定 id）。
 */
export function avatarForRole(role: AvatarRoleInput): ArtRef {
  if (!role) return FALLBACK_ART;
  if (toFinite(role.embryonic) >= 1) return refOrFallback("embryo");

  const stage = toFinite(role.zhuyan) > 0 ? 4 : avatarStageForAge(role.age);
  const sex = role.sex === 2 ? 2 : 1;
  return refOrFallback("sex" + sex + "_stage" + stage + "_v" + avatarVariantOf(role));
}

/** 功能栏图标：open_{img}.webp（100001..100015）。 */
export function iconForOpen(img: number | string): ArtRef {
  return pickKeyed("open_", img);
}

/** 顶栏图标：top_{name}.webp（签到/设置/成就/邮件/排名/帮助/加速/暂停/继续）。 */
export function iconForTop(name: string): ArtRef {
  const raw = typeof name === "string" ? name.trim().replace(/^top_/, "") : "";
  return pickKeyed("top_", raw);
}

/** 资源图标：res_1..res_5，越界（含 NaN/负数/小数越界）一律 res_1。 */
export function iconForResource(type: number | string): ArtRef {
  const parsed = typeof type === "number" ? type : Number.parseInt(String(type ?? ""), 10);
  const normalized = Number.isFinite(parsed) ? Math.trunc(parsed as number) : 0;
  const safe = normalized >= 1 && normalized <= 5 ? normalized : 1;
  return refOrFallback("res_" + safe);
}

/** 图腾：guard_{img}.webp。 */
export function totemArt(img: number | string): ArtRef {
  return pickKeyed("guard_", img);
}

/** 产业：estate_{img}.webp。 */
export function estateArt(img: number | string): ArtRef {
  return pickKeyed("estate_", img);
}

/** 灵兽/兽尸：beast_{img}.webp。 */
export function beastArt(img: number | string): ArtRef {
  return pickKeyed("beast_", img);
}

/** 成员表情：emote_{img}.webp（301..310）。 */
export function emoteArt(img: number | string): ArtRef {
  return pickKeyed("emote_", img);
}

/** 事件插图：event_{img}.webp（512..518 中 6 张）。 */
export function eventArt(img: number | string): ArtRef {
  return pickKeyed("event_", img);
}

/** 气运推演插图：infer_{img}.webp。 */
export function inferArt(img: number | string): ArtRef {
  return pickKeyed("infer_", img);
}

/** 界面底图：ui 前缀可省略，uiArt("frame_window") 与 uiArt("ui/frame_window") 等价。 */
export function uiArt(name: string): ArtRef {
  const raw = typeof name === "string" ? name.trim() : "";
  if (!raw) return FALLBACK_ART;
  const key = raw.startsWith("ui/") ? raw : "ui/" + raw;
  const hit = resolve(key);
  if (hit) return hit;
  noteMissing(key);
  return FALLBACK_ART;
}

/** 音频路径：/assets/art/audio/{key}.mp3；缺文件由 H 的音频层降级为无声。 */
export function audioUrl(key: string): string {
  const raw = String(key ?? "")
    .trim()
    .replace(/^audio\//, "")
    .replace(/\.mp3$/i, "");
  if (!raw) return ART_BASE + "audio/";
  const meta = INDEX_TABLE["audio/" + raw] ?? INDEX_TABLE[raw];
  if (meta) return ART_BASE + meta.file;
  return ART_BASE + "audio/" + raw + ".mp3";
}

/**
 * 该引用是否是「缺图兜底」（统一回落 frame_popup）。
 * 组件层用它决定要不要改画统一占位图标（`<Icon fallbackGlyph="…" />`），
 * 素材层本身的兜底口径一个字都没改。
 */
export function isFallbackArt(ref: ArtRef | null | undefined): boolean {
  return !ref || ref.key === FALLBACK_ART_KEY;
}

/** 精确取键，缺项直接 fallback（不额外尝试 aa 后缀）。 */
function refOrFallback(key: string): ArtRef {
  const hit = resolve(key);
  if (hit) return hit;
  noteMissing(key);
  return FALLBACK_ART;
}
