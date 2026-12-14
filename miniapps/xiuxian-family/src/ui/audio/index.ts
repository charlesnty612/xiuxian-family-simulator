/**
 * 音频单例管理器（P3-接口与边界.md §5.4；P3-内部接口约定.md §3）。
 *
 * 契约要点：
 * - 一个循环 BGM（bgm_main）+ 按名缓存的 SFX；不得叠加多个 BGM。
 * - BGM 只在 unlock()（用户首次手势）之后、且 isOpenMusic 开启时播放；浏览器拒绝自动播放时
 *   记 blocked 并静默等待下一次 unlock()/syncSettings 重试，不产生未处理 rejection。
 * - isOpenEffect 控制普通音效，isOpenEffectEmot 控制表情语音（voice_emote_301..310），
 *   两者互相独立；禁用时直接 no-op 且不更新 lastSfx。
 * - 页面隐藏暂停 BGM，回前台按设置恢复。音频缺失/异常只降级为无声并记 errors（最多 20 条）。
 * - 无 Audio 环境（node/SSR）整体 no-op，diagnostics.bgmState 记 unavailable。
 *
 * 路径口径：契约 §3 规定 audioUrl(key) → "/assets/art/audio/{key}.mp3"，由 A 的
 * src/ui/assets/index.ts 提供。这里直接 import A 的 audioUrl 作为默认取值（跨线只走公开入口，
 * 符合 P3-内部接口约定.md 开头的跨线 import 规定）；同时保留 createAudioManager({ audioUrl })
 * 注入点供测试与将来换源，签名不变。
 */

import { audioUrl as assetsAudioUrl } from "../assets/index.js";

/** 音效名（契约 §3 SfxName，对应 art-assets/audio/sfx_{name}.mp3）。 */
export type SfxName =
  | "click"
  | "confirm"
  | "cancel"
  | "award"
  | "levelup"
  | "event"
  | "battle_hit"
  | "battle_win"
  | "battle_lose"
  | "build"
  | "error"
  | "birth";

/** 最小音频元素接口：便于 node 测试注入 fake，真实实现为 HTMLAudioElement。 */
export interface AudioLike {
  src: string;
  loop: boolean;
  currentTime: number;
  play(): Promise<void>;
  pause(): void;
}

/** 三开关的存档形状（config.isOpenMusic / isOpenEffect / isOpenEffectEmot）。 */
export interface AudioSettingsConfig {
  isOpenMusic: number;
  isOpenEffect: number;
  isOpenEffectEmot: number;
}

export interface AudioDiagnostics {
  unlocked: boolean;
  bgmState: string;
  lastSfx: string | null;
  errors: string[];
}

/** BGM 状态串（diagnostics 用，便于控制台核对）。 */
export type BgmState =
  | "unavailable" // 无 Audio 环境
  | "idle" // 尚未解锁 / 已解锁但未开始
  | "playing"
  | "paused" // 显式暂停
  | "blocked" // 自动播放被拒，等下一次手势
  | "disabled" // isOpenMusic=0
  | "hidden" // 页面隐藏
  | "error"; // 元素创建/播放失败

export interface AudioManager {
  /** 首次用户手势后调用；重复调用安全。 */
  unlock(): void;
  /** 设置立即生效：关音乐立即暂停，开音乐在已解锁时重试播放。 */
  syncSettings(cfg: AudioSettingsConfig): void;
  playSfx(name: SfxName): void;
  /** 表情语音：入参为表 img（301..310），对应 voice_emote_{n}。 */
  playEmoteVoice(emoteImg: number): void;
  setHidden(hidden: boolean): void;
  getDiagnostics(): AudioDiagnostics;
}

export interface AudioManagerDeps {
  audioUrl?: (key: string) => string;
  createAudio?: (url: string) => AudioLike;
}

/** 契约 URL 基址（与 A 的 ART_BASE + "audio/" 一致）。 */
export const DEFAULT_AUDIO_BASE = "/assets/art/audio/";

/** 默认 URL 由 A 的素材索引给出；索引缺项时退化为契约约定的固定路径。 */
export function defaultAudioUrl(key: string): string {
  try {
    const url = assetsAudioUrl(key);
    if (typeof url === "string" && url !== "" && url !== DEFAULT_AUDIO_BASE) return url;
  } catch {
    // 素材索引异常不应阻断音频；落到下面的固定路径再交给 Audio 自行降级。
  }
  return DEFAULT_AUDIO_BASE + key + ".mp3";
}

/** errors 上限：只保留最近 20 条，避免长时间运行无界增长。 */
export const MAX_AUDIO_ERRORS = 20;

/** 表情语音 img 区间（art-assets/audio/voice_emote_301..310.mp3）。 */
export const EMOTE_VOICE_MIN = 301;
export const EMOTE_VOICE_MAX = 310;

/** 存档开关口径：0/false/缺失都算关，其余算开（config 里是 0/1）。 */
function isOn(v: unknown): boolean {
  if (v === 0 || v === false || v === null || v === undefined) return false;
  return true;
}

export function createAudioManager(deps: AudioManagerDeps = {}): AudioManager {
  const audioUrl = deps.audioUrl ?? defaultAudioUrl;
  const canCreate = typeof deps.createAudio === "function" || typeof Audio !== "undefined";
  const createAudio: (url: string) => AudioLike =
    deps.createAudio ?? ((url: string): AudioLike => new Audio(url));

  let unlocked = false;
  let musicOn = true;
  let effectOn = true;
  let effectEmotOn = true;
  let hidden = false;
  let bgm: AudioLike | null = null;
  let bgmPending = false;
  let bgmState: BgmState = canCreate ? "idle" : "unavailable";
  let lastSfx: string | null = null;
  const errors: string[] = [];
  const sfxCache = new Map<string, AudioLike>();

  function recordError(label: string, err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    errors.push(label + ": " + message);
    if (errors.length > MAX_AUDIO_ERRORS) errors.splice(0, errors.length - MAX_AUDIO_ERRORS);
  }

  function shouldPlayBgm(): boolean {
    return canCreate && unlocked && musicOn && !hidden;
  }

  function ensureBgm(): AudioLike | null {
    if (bgm) return bgm;
    try {
      const el = createAudio(audioUrl("bgm_main"));
      el.loop = true;
      bgm = el;
      return el;
    } catch (err) {
      recordError("bgm_main", err);
      bgmState = "error";
      return null;
    }
  }

  function playBgm(): void {
    if (!shouldPlayBgm()) return;
    if (bgmState === "playing" || bgmPending) return;
    const el = ensureBgm();
    if (!el) return;
    bgmPending = true;
    let p: Promise<void>;
    try {
      p = Promise.resolve(el.play());
    } catch (err) {
      bgmPending = false;
      bgmState = "blocked";
      recordError("bgm_main", err);
      return;
    }
    // 拒绝（自动播放策略）只记 blocked，等下一次手势重试；绝不能抛未处理 rejection。
    void p.then(
      () => {
        bgmPending = false;
        if (shouldPlayBgm()) bgmState = "playing";
      },
      (err: unknown) => {
        bgmPending = false;
        // 关音乐/隐藏/主动暂停导致的 reject 不算 blocked，避免状态误导。
        if (!shouldPlayBgm()) return;
        bgmState = "blocked";
        recordError("bgm_main", err);
      },
    );
  }

  function pauseBgm(next: BgmState): void {
    if (bgm) {
      try {
        bgm.pause();
      } catch (err) {
        recordError("bgm_main", err);
      }
    }
    bgmPending = false;
    bgmState = next;
  }

  function getCached(key: string): AudioLike | null {
    const hit = sfxCache.get(key);
    if (hit) return hit;
    try {
      const el = createAudio(audioUrl(key));
      el.loop = false;
      sfxCache.set(key, el);
      return el;
    } catch (err) {
      recordError(key, err);
      return null;
    }
  }

  function playOneShot(el: AudioLike, label: string): void {
    try {
      el.currentTime = 0;
    } catch {
      // 少数实现 currentTime 只读：忽略，直接播。
    }
    try {
      const p = el.play();
      if (p && typeof p.then === "function") void p.then(undefined, (err: unknown) => recordError(label, err));
    } catch (err) {
      recordError(label, err);
    }
  }

  return {
    unlock(): void {
      if (!canCreate) return;
      unlocked = true;
      playBgm();
    },
    syncSettings(cfg: AudioSettingsConfig): void {
      if (!canCreate) return;
      musicOn = isOn(cfg.isOpenMusic);
      effectOn = isOn(cfg.isOpenEffect);
      effectEmotOn = isOn(cfg.isOpenEffectEmot);
      if (!musicOn) {
        pauseBgm("disabled");
        return;
      }
      if (hidden) {
        pauseBgm("hidden");
        return;
      }
      if (!unlocked) {
        if (bgmState !== "error") bgmState = "idle";
        return;
      }
      playBgm();
    },
    playSfx(name: SfxName): void {
      if (!canCreate || !effectOn) return;
      lastSfx = name;
      const key = "sfx_" + name;
      const el = getCached(key);
      if (!el) return;
      playOneShot(el, key);
    },
    playEmoteVoice(emoteImg: number): void {
      if (!canCreate || !effectEmotOn) return;
      if (!Number.isFinite(emoteImg) || emoteImg < EMOTE_VOICE_MIN || emoteImg > EMOTE_VOICE_MAX) {
        recordError("voice_emote_" + String(emoteImg), "表情语音 img 超出 301..310");
        return;
      }
      const key = "voice_emote_" + emoteImg;
      const el = getCached(key);
      if (!el) return;
      playOneShot(el, key);
    },
    setHidden(next: boolean): void {
      if (!canCreate) return;
      if (hidden === next) return;
      hidden = next;
      if (hidden) {
        pauseBgm("hidden");
        return;
      }
      if (!musicOn) {
        bgmState = "disabled";
        return;
      }
      if (unlocked) playBgm();
      else if (bgmState === "hidden") bgmState = "idle";
    },
    getDiagnostics(): AudioDiagnostics {
      return { unlocked, bgmState, lastSfx, errors: errors.slice() };
    },
  };
}

/** 真实运行环境单例（模块级，全应用共用；B 线在根容器手势里调 unlockAudio）。 */
const singleton = createAudioManager();

export function unlockAudio(): void {
  singleton.unlock();
}

export function syncAudioSettings(cfg: AudioSettingsConfig): void {
  singleton.syncSettings(cfg);
}

export function playSfx(name: SfxName): void {
  singleton.playSfx(name);
}

export function playEmoteVoice(emoteImg: number): void {
  singleton.playEmoteVoice(emoteImg);
}

export function noteAudioVisibility(hidden: boolean): void {
  singleton.setHidden(hidden);
}

export function getAudioDiagnostics(): AudioDiagnostics {
  return singleton.getDiagnostics();
}

/** 默认导出：成员方法转发（壳层按需整体引入时使用）。 */
export default {
  unlockAudio,
  syncAudioSettings,
  playSfx,
  playEmoteVoice,
  noteAudioVisibility,
  getAudioDiagnostics,
};
