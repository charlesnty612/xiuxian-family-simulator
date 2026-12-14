import { EMOTE_VOICE_MAX, EMOTE_VOICE_MIN, playEmoteVoice } from "./index.js";

/**
 * 表情语音的按概率播放（V2.1 §3）：点头像时偶尔出一声，不刷屏。
 *
 * 开关口径不变：真正的播放仍走 `playEmoteVoice`，只受 `config.isOpenEffectEmot` 控制
 * （关闭时它是 no-op），这里只决定「这一次点要不要播」。
 */

export const EMOTE_VOICE_CHANCE = 0.35;

/**
 * 按概率播一条表情语音；命中返回所播的 img（301..310），未命中返回 null。
 * `rand` 可注入，便于测试固定命中。
 */
export function maybePlayEmoteVoice(chance: number = EMOTE_VOICE_CHANCE, rand: () => number = Math.random): number | null {
  if (!(chance > 0)) return null;
  if (!(rand() < chance)) return null;
  const span = EMOTE_VOICE_MAX - EMOTE_VOICE_MIN + 1;
  const img = EMOTE_VOICE_MIN + Math.min(span - 1, Math.max(0, Math.floor(rand() * span)));
  playEmoteVoice(img);
  return img;
}
