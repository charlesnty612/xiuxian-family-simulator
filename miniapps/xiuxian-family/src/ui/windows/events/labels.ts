/**
 * 事件文案里的内部字段键 → 玩家可读名。
 *
 * 背景：core 的结算句与收益预览历史上直接拼 `g.key`（`flair +7`、`hp +12`），
 * 这些是存档字段名，不是玩家该看到的词。本模块只做「显示层译名」，不改任何结算、
 * 不改 core 的返回文本，也不改变事件包内容；窗口正文、选项预览、明细与 toast 共用同一张表。
 */
import { resourceLabel } from "../../../core/resourceLabels.js";

const STAT_LABELS: Record<string, string> = {
  hp: "生命",
  att: "攻击",
  def: "防御",
  speed: "速度",
  flair: "天资",
  exp: "修为",
  tianz: "天资",
};

/** 单个字段键的可读名；未知键返回 undefined（由调用方决定是否原样显示）。 */
export function statLabel(key: string): string | undefined {
  return STAT_LABELS[key];
}

/**
 * 把结算句里的内部键换成中文：只替换「键 + 带符号数字」这种结算片段，
 * 例如 `flair +7` → `天资 +7`、`hp -3` → `生命 -3`；正文里普通英文单词不动。
 */
export function eventTextLabel(text: string | undefined): string {
  if (!text) return text ?? "";
  return text.replace(
    /\b(hp|att|def|speed|flair|exp|tianz)\b(?=\s*[+\-−]\s*\d)/g,
    (m) => STAT_LABELS[m] ?? m,
  );
}

/**
 * 选项附注（core 事件包里的 `detail`）的显示层清理。
 *
 * 冻结说明：detail 由 core 事件域拼装（events/domain/*.ts），本批不得改 core；但其中夹带
 * 「单机版不设广告」「本移植」「本线」「等价原文免费+1 后付当前阶 need 再+1」这类移植说明与
 * 内部字段词，会直接出现在选项按钮上。这里只做显示层的等价改写：把移植说明换成玩家能懂的
 * 条件说明，把「原文/本机」等口径词去掉，不改任何结算、不改事件包内容。
 */
const DETAIL_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  // 「单机版不设广告：选择即入门…」→「选择即入门…」（后半句本来就是玩家能懂的条件）
  [/单机版不设广告：/g, ""],
  // 丹药冲阶视频档 → 玩家能懂的开销说明
  [/对应原作的仙缘视频档；本移植无广告，直接免费开放/g, "无需前置条件，直接免费开放"],
  // 图腾守护视频档
  [/原作图腾守护视频档，本线直接选择/g, "直接选择即可，无需额外条件"],
  // 「（等价原文免费+1 后付当前阶 need 再+1）」是同义重复，去掉括号补充即可
  [/（等价原文免费\+\d+ 后付当前[^）]*）/g, ""],
  // 炼丹免费档：原作「打开窗口即免费 +1」的那一品
  [/对应原作打开窗口即免费 ?\+1 ?的那一品/g, "含打开即免费多得的那一品"],
  // 孕育祈福：「每扇窗仅可祈求一次」是窗口实现口径 → 玩家按「每次孕育」理解
  [/每扇窗仅可祈求一次/g, "每次孕育仅可祈求一次"],
];

/**
 * 内部「资源类型|数量」写法 → 玩家可读名。
 * core 的炼丹/制符出售选项用 `award[0]|award[1]` 拼收益（「成功得 2|100」）、
 * 或用「资源 2 × 100」这种原始类型号，都属于存档编码，不能直接给玩家看。
 * 类型 0 表示「没有奖励」。
 */
function pairText(typeText: string, amountText: string): string {
  const type = Number(typeText);
  const amount = Number(amountText);
  if (!Number.isFinite(type) || !Number.isFinite(amount)) return typeText + "×" + amountText;
  if (type < 1) return "无";
  return resourceLabel(type) + "×" + amount;
}

/** 选项附注的玩家可读文案；没有命中规则时原样返回（不吞内容）。 */
export function eventDetailLabel(detail: string | undefined): string {
  if (!detail) return "";
  let out = detail;
  for (const [pattern, to] of DETAIL_RULES) out = out.replace(pattern, to);
  // 「资源 2 × 100」→「仙晶×100」；「2|100」→「仙晶×100」（0|0 视为无奖励）
  out = out.replace(/资源\s*(\d+)\s*×\s*(\d+)/g, (_m, t: string, n: string) => pairText(t, n));
  out = out.replace(/(\d+)\|(\d+)/g, (_m, t: string, n: string) => pairText(t, n));
  // 有些 detail 直接用存档字段键拼收益（「hp +12；att +8」），统一再过一遍译名表
  return eventTextLabel(out.trim());
}
