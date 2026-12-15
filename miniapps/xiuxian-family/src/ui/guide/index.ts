/**
 * 六组引导的纯函数接口（契约：P3-内部接口约定 §2；触发口径见 P3-接口与边界 §5.1）。
 *
 * 进度字段（不与 yindaoArr 混用）：
 * - config.guideId：0=三页开局未完成；1..13=开局引导当前步；>=1000=完成（原作 yingdaoEnd 置 1e3）。
 * - yindao.yindao2..6：0=未启；1..N=进行中；99=完成（本仓收口口径；原作 yingdaoEnd 走 +1000，
 *   读侧把 >=99 一律视为完成，写入统一 99，见 GUIDE_COMPLETE 注释）。
 * - yindao.yindaoArr：原作是「待弹引导组」队列（XXSJUnclelFun.addBaowu / addKf / SJHomehF 里
 *   push(3/5/6) 后由壳层取用），不是进度；本模块不读也不写它，不拿它冒充 guideId。
 *
 * 原文依据：
 * - 步骤文案与执行顺序：XXSJFatherf 的 yinText（由 XXSJSonStr.xxYdStrgt() 生成）与
 *   WYingdao.yin{type}guide{step}（WYingdao.ts）；WYingdaoEx.getYingdaoId/setYingdaoId/nextYingdao。
 * - 各组触发点：见 guideGroupTriggered 各分支注释。
 *
 * 本文件只读存档、只按调用方要求改存档字段，不做 IO、不碰 DOM。
 */
import { defaultGameConfig } from "../../core/configRuntime.js";
import { canPromotePrestige } from "../../core/prestige.js";
import type { SaveData } from "../../core/types.js";
import { closeAnchorFor } from "./closeAnchors.js";

export type GuideGroup = 1 | 2 | 3 | 4 | 5 | 6;

/** 六组固定顺序（1→6 为原作缓存队列的推进顺序）。 */
export const GUIDE_GROUPS: readonly GuideGroup[] = [1, 2, 3, 4, 5, 6];

/** 第 2..6 组的完成标记。原作 yingdaoEnd 是 +1000（3 组走完为 1003），读侧按 >=99 一律算完成。 */
export const GUIDE_COMPLETE = 99;

/** config.guideId 的完成阈值（原作 WYingdao.showyindao 的 t<1e3 判定）。 */
export const GUIDE_GROUP1_DONE = 1000;

/** 开局引导步数（WYingdao.yin1guide1..13）。 */
export const GUIDE_GROUP1_STEPS = 13;

/**
 * 文案来源标记：原文＝直接取 XXSJSonStr.xxYdStrgt() 对应组/步的中文字符串（仅去掉 Cocos
 * rich-text 的 <color> 标记）；本地重写＝原作该步只有指向节点的动作、没有文案（yinText 里缺该键），
 * 或本地没有对应弹窗，按操作指引补写。
 */
export type GuideTextSource = "原文" | "本地重写";

export interface GuideStepDef {
  /** 组内步号，从 1 开始连续。 */
  step: number;
  /** 气泡正文；含 %s 时由 formatGuideText 注入家族初始功法名（原作 yin1guide3 的 formatStr）。 */
  text: string;
  /** data-guide-id 锚点；null＝居中气泡（无对应目标）。 */
  target: string | null;
  source: GuideTextSource;
  /** 取原文/改写依据（模块 + 函数名或缺失原因），供回传与台账核对。 */
  note?: string;
}

/** 家族图腾初始功法（WYingdao.constructor: this.gong = {201:110101,202:120101,203:130101}）。 */
const TOTEM_INITIAL_GONGFA: Record<number, number> = { 201: 110101, 202: 120101, 203: 130101 };

/**
 * 六组步骤表。
 * 组1 的 13 步与 WYingdao.yin1guide1..13 一一对应；原作 yinText[1] 缺 5/6/10 三个键
 * （那三步只有圈选目标与等待动作：选成员→关功法窗→关仙峰窗），这里补成本地操作指引。
 * 组2 原作 3 步（yin2guide1..3），组3 4 步，组4 2 步，组5 4 步，组6 3 步；各组最后一步原作无文案。
 */
export const GUIDE_STEPS: Readonly<Record<GuideGroup, readonly GuideStepDef[]>> = {
  1: [
    { step: 1, text: "欢迎来到修仙世界，一个强大的修仙世家，即将闪耀全场……", target: null, source: "原文", note: "WYingdao.yin1guide1 / xxYdStrgt()[1][1]（居中总结气泡，原作无圈选目标）" },
    { step: 2, text: "首先，来查看家族图腾初始已解锁的功法！", target: "feature-gongfa", source: "原文", note: "WYingdao.yin1guide2 / [1][2]，原作圈选 node_down/Layout/spr_gf（功能栏功法入口）" },
    { step: 3, text: "家族图腾初始解锁的功法是「%s」，可安排家族成员修炼，每月自动增加修为！", target: "feature-gongfa", source: "原文", note: "WYingdao.yin1guide3 / [1][3]，原作 formatStr 注入 lz_gong_up 功法名；原文另有「真元类」固定字，本仓 lz_gong_up 生成表无 type 列，未硬写以免与图腾功法不符" },
    { step: 4, text: "点击这里可以选择家族成员！", target: "gongfa-member-select", source: "原文", note: "WYingdao.yin1guide4 / [1][4]，原作圈选 WGongfa 的 ren1（成员选择位）" },
    { step: 5, text: "在成员列表里选中要修炼的成员并确认。", target: "gongfa-member-select", source: "本地重写", note: "WYingdao.yin1guide5 只有圈选 WGongfa1 的 YMBtn + 等待窗关，yinText[1] 无第 5 条" },
    { step: 6, text: "安排妥当后关闭功法窗，回到主界面。", target: "gongfa-close", source: "本地重写", note: "WYingdao.yin1guide6 只圈 WGongfa 的 top/guanbi，yinText[1] 无第 6 条" },
    { step: 7, text: "再来看看家族初始占据的仙峰！", target: "feature-xianfeng", source: "原文", note: "WYingdao.yin1guide7 / [1][7]，原作圈选 node_down/Layout/spr_xf（功能栏仙峰入口）" },
    { step: 8, text: "当前仙峰灵气稀薄，但纵是如此，若能供给家族成员，也能大幅提升修炼效率！", target: "xianfeng-window", source: "原文", note: "WYingdao.yin1guide8 / [1][8]，原作圈选 WXianFeng 的 top/guideNode" },
    { step: 9, text: "可一键安排成员在仙峰修炼，来试试吧！", target: "xianfeng-auto", source: "原文", note: "WYingdao.yin1guide9 / [1][9]，原作圈选 WXianFeng 的 top/btn_up-001（一键安排）" },
    { step: 10, text: "安排好后关闭仙峰窗。", target: "xianfeng-close", source: "本地重写", note: "WYingdao.yin1guide10 只圈 WXianFeng 的 top/guanbi，yinText[1] 无第 10 条" },
    { step: 11, text: "对了，这个修仙世界中，时间是按天自动推进的！", target: "time-toggle", source: "原文", note: "WYingdao.yin1guide11 / [1][11]，原作圈选 node_down/guide_node（时间条）" },
    { step: 12, text: "而随着时间的推进，会随机触发事件。", target: "time-toggle", source: "原文", note: "WYingdao.yin1guide12 / [1][12]" },
    { step: 13, text: "现在，请点击按钮，使时间从暂停中变为进行中！", target: "time-toggle", source: "原文", note: "WYingdao.yin1guide13 / [1][13]，原作圈选 node_down/spr_sj/YMButton；该步后 yingdaoEnd() 置 guideId=1e3" },
  ],
  2: [
    { step: 1, text: "哇哦，触发了缘分事件，若作出正确选择，双方将喜结连理，男婚女嫁！", target: "event-marriage-choice", source: "原文", note: "WYingdao.yin2guide1 / [2][1]，原作圈选 WTufashijian1 的 top/gudieNode（缘分事件窗选项）" },
    { step: 2, text: "请为新人举行盛大婚礼（需消耗仙晶，本次免费）！", target: "marriage-hold", source: "原文", note: "WYingdao.yin2guide2 / [2][2]，原作圈选 WTufashijian2（婚礼窗）；「本次免费」原文即含" },
    { step: 3, text: "婚礼完成，关闭窗口继续。", target: "marriage-close", source: "本地重写", note: "WYingdao.yin2guide3 只圈 WTufashijian17 的 top/gudieNode，无文案" },
  ],
  3: [
    { step: 1, text: "可将获得的宝物，分配给家族成员！", target: "feature-baowu", source: "原文", note: "WYingdao.yin3guide1 / [3][1]，原作圈选 node_down/Layout/spr_bw（功能栏宝物入口）" },
    { step: 2, text: "可一键分配宝物给家族成员，来试试吧！", target: "baowu-auto-assign", source: "原文", note: "WYingdao.yin3guide2 / [3][2]，原作圈选 WBaowu 的 top/btn_up-001（一键分配）" },
    { step: 3, text: "确认分配后关闭一键分配窗。", target: "baowu-assign-close", source: "本地重写", note: "WYingdao.yin3guide3 只圈 WBaowu2 的 top/gudieNode，无文案" },
    { step: 4, text: "回到主界面，宝物已入库。", target: null, source: "本地重写", note: "WYingdao.yin3guide4 只圈 WBaowu 的 top/guanbi，无文案" },
  ],
  4: [
    { step: 1, text: "可借助家族图腾之力，消耗神源，强化新生命灵根（来试试吧，本次免费）", target: "linggen-strengthen", source: "原文", note: "WYingdao.yin4guide1 / [4][1]，原作圈选 WTufashijian6（出生后强化灵根事件窗）的 top/gudieNode" },
    { step: 2, text: "强化完成，关闭窗口。", target: "linggen-close", source: "本地重写", note: "WYingdao.yin4guide2 只圈 WTufashijian6 的 top/gudieNode1，无文案" },
  ],
  5: [
    { step: 1, text: "获得奇物后，可进行奇物祭，提升家族图腾经验等级！", target: "feature-totem", source: "原文", note: "WYingdao.yin5guide1 / [5][1]，原作圈选 node_down/Layout/spr_tt（功能栏图腾入口）" },
    { step: 2, text: "每月可进行1次奇物祭，当前已自动勾选合适的奇物！", target: "totem-qiwu-sacrifice", source: "原文", note: "WYingdao.yin5guide2 / [5][2]，原作圈选 WJiazututen 的 top/btn_up" },
    { step: 3, text: "奇物祭完成，家族图腾经验增加，并获得推演点（推演点可用于提升功法品级）", target: "totem-qiwu-sacrifice", source: "原文", note: "WYingdao.yin5guide3 / [5][3]，原作圈选 WJiazututen1 的 top/btn_up" },
    { step: 4, text: "关闭图腾窗，继续家族事务。", target: "totem-close", source: "本地重写", note: "WYingdao.yin5guide4 只圈 WJiazututen 的 top/guanbi，无文案" },
  ],
  6: [
    { step: 1, text: "因家族声势持续增加，可以提升家族评价啦！", target: "feature-prestige", source: "原文", note: "WYingdao.yin6guide1 / [6][1]，原作圈选 node_up/spr_tut（顶部评价入口）" },
    { step: 2, text: "选择评价奖励档位完成升阶（本次免费）。", target: "prestige-promote", source: "本地重写", note: "WYingdao.yin6guide2 只圈 WPingjia1 的 top/sj/btn_2，yinText[6] 无第 2 条" },
    // 第 3 步是收尾步：原作本步只圈评价窗的关闭钮（yin6guide3 圈 top/guanbi），不是「再升一阶」。
    // 此前 target 写成 prestige-promote（与第 2 步同锚点）导致本步没有出口：升阶按钮点完即禁用，关窗收口又不认动作步。
    { step: 3, text: "升阶时可领取三倍奖励（来试试吧，本次免费）！", target: "prestige-close", source: "原文", note: "WYingdao.yin6guide3 / [6][3]；原作 3 倍走 WPingjia2.dealResult(3) 的 ggPlayVido 广告，本仓按 §5.1 改为本地免费并在此明示。target 由 prestige-promote 改 prestige-close（收尾步，关窗收口）" },
  ],
};

/** GUIDE_STEPS 里出现过的全部 data-guide-id 取值（供宿主与其它线对齐锚点）。 */
export const GUIDE_TARGETS: readonly string[] = Array.from(
  new Set(
    GUIDE_GROUPS.flatMap((g) => GUIDE_STEPS[g].map((s) => s.target)).filter((t): t is string => typeof t === "string"),
  ),
).sort();

/**
 * 评价入口的 lz_open id：本仓 lz_open 生成表（15 行）没有「评价」行，
 * economy.prestige 注册表也未设 openId（FeatureBar 视为始终开放），故为 null＝无解锁门槛。
 * 静态未知登记：原作评价入口由 SJHomeh 顶部按钮常驻，不查 lz_open。
 */
export const PRESTIGE_OPEN_ID: number | null = null;

/**
 * 灵根（强化新生命灵根）入口的 lz_open id：已核对 lz_open 全表 15 行
 * （成就/福利/排名/炼丹/对手/制符/地脉/炼器/灵纹/时间加速/历练/天降神物/大阵/神秘祖地/武比），
 * 无灵根相关行；原作该引导由出生后的强化灵根事件窗（WTufashijian6）触发，不是功能栏解锁，
 * 故此处为 null，触发条件退化为「存在存活成员」。静态未知已登记。
 */
export const LINGGEN_OPEN_ID: number | null = null;

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 引导只读/写入这几张分表；用 SaveData 全量以复用 core 的判定函数。 */
export type GuideData = SaveData;

const GUIDE_FIELDS = { 2: "yindao2", 3: "yindao3", 4: "yindao4", 5: "yindao5", 6: "yindao6" } as const;

function guideField(group: 2 | 3 | 4 | 5 | 6): "yindao2" | "yindao3" | "yindao4" | "yindao5" | "yindao6" {
  return GUIDE_FIELDS[group];
}

/** 组进度原值（组1 返回 config.guideId）。 */
export function guideGroupProgress(data: GuideData, group: GuideGroup): number {
  if (group === 1) return Math.floor(num(data.config.guideId));
  return Math.floor(num(data.yindao[guideField(group)]));
}

/** 家族初始功法名（原作 yin1guide3 的 formatStr 数据源：lz_gong_up[jzttInfo.id→gong]）。 */
export function initialGongfaName(data: GuideData): string {
  const totemId = Math.floor(num(data.jzttInfo.id));
  const gongUpId = TOTEM_INITIAL_GONGFA[totemId];
  if (!gongUpId) return "家族初始功法";
  const row = defaultGameConfig.row("lz_gong_up", gongUpId) as { name?: unknown } | undefined;
  return typeof row?.name === "string" && row.name ? row.name : "家族初始功法";
}

/** 气泡正文渲染：%s → 家族初始功法名（其余原样）。 */
export function formatGuideText(data: GuideData, def: GuideStepDef): string {
  if (!def.text.includes("%s")) return def.text;
  return def.text.split("%s").join(initialGongfaName(data));
}

function openIconHas(data: GuideData, openId: number): boolean {
  const list = Array.isArray(data.base.openIcon) ? data.base.openIcon : [];
  return list.some((v) => v === openId);
}

/** 存活成员（原作口径：未亡且非胚胎，同 chengjiu.aliveMembersOf）。 */
export function hasAliveMember(data: GuideData): boolean {
  for (const row of Object.values(data.roleInfo1.objs)) {
    if (!row || row.death || row.embryonic) continue;
    return true;
  }
  return false;
}

/** 有成年未婚的存活成员（组2 的本地触发口径：缘分事件的必要前提）。 */
export function hasMarriageCandidate(data: GuideData): boolean {
  for (const row of Object.values(data.roleInfo1.objs)) {
    if (!row || row.death || row.embryonic) continue;
    if (num(row.age) < 16) continue;
    if (num(row.peiou) === 0) return true;
  }
  return false;
}

/** 宝物库存在「有库存但未分配」的行（组3：原作在 addBaowu 入档时 push 队列）。 */
export function hasUnownedBaowu(data: GuideData): boolean {
  for (const row of Object.values(data.baowuInfo.objs)) {
    if (!row || !(num(row.num) > 0)) continue;
    const owners = Array.isArray(row.roleid) ? row.roleid : [];
    if (owners.length === 0) return true;
  }
  return false;
}

/** 库房存在可祭奇物（组5：原作 XXSJUnclelFun.addKf 在 type=1 奇物入库时 push 队列项 5）。 */
export function hasSacrificeQiwu(data: GuideData): boolean {
  for (const row of Object.values(data.kfInfo.objs)) {
    if (!row || !(num(row.num) > 0)) continue;
    const prop = defaultGameConfig.row("lz_prop", Math.floor(num(row.id))) as { type?: unknown } | undefined;
    if (prop && num(prop.type) === 1) return true;
  }
  return false;
}

/** 是否存在可孕育夫妇（WTufashijian6 孕育窗真实入口，组4 触发口径）：女方存活非胚胎且有存活配偶。 */
export function hasFertilityCouple(data: GuideData): boolean {
  for (const row of Object.values(data.roleInfo1.objs)) {
    if (!row || row.death || row.embryonic) continue;
    if (num(row.sex) !== 2) continue;
    const peiou = Math.floor(num(row.peiou));
    if (peiou <= 0) continue;
    const mate = data.roleInfo1.objs[String(peiou)];
    if (mate && !mate.death && !mate.embryonic) return true;
  }
  return false;
}

/** 评价可升阶（组6：原作 SJHomehF 的 pingjiaRed 判定，即 canPromotePrestige）。 */
export function canRaisePrestige(data: GuideData): boolean {
  return canPromotePrestige(data, { config: defaultGameConfig, rng: null });
}

/** 评价入口是否已开放（无 lz_open 门槛时始终开放；登记 openId 后按 openIcon 判定）。 */
export function prestigeEntryAvailable(data: GuideData): boolean {
  if (PRESTIGE_OPEN_ID === null) return true;
  return openIconHas(data, PRESTIGE_OPEN_ID);
}

/**
 * 某组当前是否满足「可触发/可进行」的数据条件。组1 返回是否处于 1..13 的进行中。
 * 组2..6 一律要求开局引导已完成（guideId>=1000），与原作六组先后关系一致。
 */
export function guideGroupTriggered(data: GuideData, group: GuideGroup): boolean {
  const guideId = Math.floor(num(data.config.guideId));
  if (group === 1) return guideId >= 1 && guideId < GUIDE_GROUP1_DONE;
  if (!(guideId >= GUIDE_GROUP1_DONE)) return false;
  switch (group) {
    case 2:
      // 原作 WTufashijian1.init：缘分事件窗打开时 yindao2<=0 → 弹组2。
      return hasMarriageCandidate(data);
    case 3:
      // 原作 XXSJUnclelFun.addBaowu：宝物入库且 yindao3<=0 → 队列项 3。
      return hasUnownedBaowu(data);
    case 4:
      // 原作 WYingdao.yin4guide1 / WTufashijian6（孕育窗强化灵根刷新）：组4 只能在真实孕育窗打开时展示，
      // 触发条件为「存在可孕育的存活夫妇（女方有配偶且双方存活皆非胚胎）」。无此条件不弹组4，
      // 绝不用「有存活成员」自动跳步冒充（返工阻断③）。孕育窗选项锚点见 EventWindow guideAnchorOf(type=3)。
      return hasFertilityCouple(data);
    case 5:
      // 原作 XXSJUnclelFun.addKf：type=1 奇物入库且 yindao5<=0 → 队列项 5。
      return hasSacrificeQiwu(data);
    case 6:
      // 原作 SJHomehF：yindao6<=0 && pingjiaRed() && 队列无 6 → 队列项 6。
      return prestigeEntryAvailable(data) && canRaisePrestige(data);
    default:
      return false;
  }
}

/**
 * 宿主窗口上下文（返工①②③）：组2..6 的引导必须叠在对应目标窗上展示。
 * 由壳层按当前窗口栈传入；纯数据层调用（单测/无壳宿主）可省略，省略＝不做窗口门控。
 */
export interface GuideWindowContext {
  /** 当前打开窗口的注册表 id（事件窗记作 "events.popup"）。 */
  openWindowIds?: readonly string[];
  /** 当前事件窗的事件类型（payload.type），用于区分缘分(1)/孕育(3)。 */
  eventTypes?: readonly number[];
  /**
   * 当前事件弹窗是不是「带可选项」的事件包（第 57 批）：出生公告（type 3、options=[]）与孕育窗
   * （type 3、有选项）同窗同类型，只有带选项的才是第 4 组第 1 步的入口。缺省（undefined）＝不门控。
   */
  eventChoice?: boolean;
}

/**
 * 组2..6 各自需要的目标窗（原作 WYingdao 各步的圈选节点所属窗口）。
 * 组2..6 的「关闭类」步骤、以及组1 的关闭步（步 6 功法窗 / 步 10 仙峰窗）由 advanceGuideOnWindowClose
 * 在关窗时收口，不再依赖玩家点「下一步」；组1 其余步骤仍由「下一步」推进。
 * 第 57 批口径：eventType 只分事件类型；同窗同类型下，requireChoice 才要求弹窗带可选项（缺省不门控）。
 */
const GUIDE_REQUIRED_WINDOW: Readonly<Record<2 | 3 | 4 | 5 | 6, { windowId: string; eventType?: number; requireChoice?: boolean }>> = {
  2: { windowId: "events.popup", eventType: 1 }, // WTufashijian1 缘分窗
  3: { windowId: "baowu.baowu" }, // WBaowu 宝物窗
  4: { windowId: "events.popup", eventType: 3, requireChoice: true }, // WTufashijian6 孕育窗（带选项；出生公告同为 type 3 但无选项，不承载第 4 组）
  5: { windowId: "economy.totem" }, // WJiazututen 图腾窗
  6: { windowId: "economy.prestige" }, // WPingjia 评价窗
};

/** 该组的目标窗当前是否打开（组1 恒真；未提供上下文时不做门控）。 */
export function guideWindowReady(group: GuideGroup, ctx?: GuideWindowContext): boolean {
  if (group === 1) return true;
  if (!ctx || ctx.openWindowIds === undefined) return true;
  const req = GUIDE_REQUIRED_WINDOW[group];
  if (!ctx.openWindowIds.includes(req.windowId)) return false;
  if (req.eventType !== undefined) {
    const types = ctx.eventTypes ?? [];
    if (!types.includes(req.eventType)) return false;
  }
  if (req.requireChoice === true && ctx.eventChoice === false) return false;
  return true;
}

export interface GuideState {
  group: GuideGroup;
  step: number;
  total: number;
  text: string;
  target: string | null;
}

function stateOf(data: GuideData, group: GuideGroup, step: number, total: number): GuideState {
  const def = GUIDE_STEPS[group][Math.max(0, Math.min(total - 1, step - 1))] as GuideStepDef;
  return { group, step, total, text: formatGuideText(data, def), target: def.target };
}

function stepFromProgress(progress: number, total: number): number {
  const p = Math.floor(progress);
  if (p <= 1) return 1;
  return p > total ? total : p;
}

/**
 * 当前应展示的引导：组1 进行中优先；否则按 2→6 取第一个「进行中」的组；
 * 没有进行中组时取第一个「已满足触发条件但还没落进度」的组（step=1）。
 * 三页未完成（guideId<=0）或全部完成且无可触发组时返回 null。
 */
export function currentGuide(data: GuideData, guideContext?: GuideWindowContext): GuideState | null {
  const guideId = Math.floor(num(data.config.guideId));
  const g1Total = GUIDE_STEPS[1].length;
  if (guideId >= 1 && guideId < GUIDE_GROUP1_DONE) {
    return stateOf(data, 1, stepFromProgress(guideId, g1Total), g1Total);
  }
  if (guideId < GUIDE_GROUP1_DONE) return null; // 0/负数＝三页开局未完成，不弹引导
  for (const group of [2, 3, 4, 5, 6] as const) {
    // 组2..6 只在对应目标窗真实打开时展示（返工①②③）：主界面无目标窗时不弹气泡，避免「种子置进度」冒充真实入口。
    if (!guideWindowReady(group, guideContext)) continue;
    const progress = guideGroupProgress(data, group);
    if (progress >= GUIDE_COMPLETE) continue;
    const total = GUIDE_STEPS[group].length;
    if (progress >= 1) return stateOf(data, group, stepFromProgress(progress, total), total);
    if (guideGroupTriggered(data, group)) return stateOf(data, group, 1, total);
  }
  return null;
}

/**
 * 完成当前步并推进：组1 → guideId+1，第 13 步之后置 1000；
 * 组2..6 → 进度+1，最后一步之后置 99。已完成/无当前引导时 no-op（幂等）。
 */
export function advanceCurrentGuide(data: GuideData, guideContext?: GuideWindowContext): void {
  const cur = currentGuide(data, guideContext);
  if (!cur) return;
  if (cur.group === 1) {
    const guideId = Math.floor(num(data.config.guideId));
    if (guideId < 1 || guideId >= GUIDE_GROUP1_DONE) return;
    data.config.guideId = guideId >= GUIDE_STEPS[1].length ? GUIDE_GROUP1_DONE : guideId + 1;
    return;
  }
  const field = guideField(cur.group);
  const progress = Math.floor(num(data.yindao[field]));
  if (progress >= GUIDE_COMPLETE) return;
  const total = GUIDE_STEPS[cur.group].length;
  const step = stepFromProgress(progress, total);
  data.yindao[field] = step >= total ? GUIDE_COMPLETE : step + 1;
}

/**
 * 关闭某个窗口时按原作「关窗即继续」推进 gated 组（组2..6）：
 * 只有当该窗口正是当前展示组的必需窗口、且当前步是「关闭类」步骤（target 以 -close 结尾，或 target 为 null 的收尾步）时才推进；
 * 连推的上限是 3 步（组3 第3步关窗后还需把第4步「回到主界面」一并收掉）。
 * 组1 只认「关闭步」（当前步 target 以 -close 结尾，且关闭该窗时外壳关闭钮的锚点正是该 target），
 * 命中则收口到下一步；组1 其余步骤与其它窗口关闭仍不动（由「下一步」推进）。
 * 返回是否发生了推进。
 */
export function advanceGuideOnWindowClose(data: GuideData, windowId: string, ctx?: GuideWindowContext): boolean {
  // ctx 必须仍是「窗口还没被移除」的上下文，否则 gated 组被门控掉，拿不到当前步。
  const cur = currentGuide(data, ctx);
  if (!cur) return false;
  if (cur.group === 1) {
    // 组 1 的关闭步（步 6 gongfa-close / 步 10 xianfeng-close）：玩家真点了圈选的关闭钮就收口到下一步，
    // 与组 2..6「关窗即继续」同口径；组 1 其余步骤仍由「下一步」推进。
    const target = GUIDE_STEPS[1][cur.step - 1]?.target ?? null;
    if (!target || !/-close$/.test(target)) return false;
    if (closeAnchorFor(windowId, undefined) !== target) return false;
    data.config.guideId = cur.step >= GUIDE_STEPS[1].length ? GUIDE_GROUP1_DONE : cur.step + 1;
    return true;
  }
  if (GUIDE_REQUIRED_WINDOW[cur.group].windowId !== windowId) return false;
  const field = guideField(cur.group);
  const total = GUIDE_STEPS[cur.group].length;
  let advanced = false;
  for (let i = 0; i < 3; i++) {
    const progress = Math.floor(num(data.yindao[field]));
    if (progress >= GUIDE_COMPLETE) break;
    const step = stepFromProgress(progress, total);
    const target = GUIDE_STEPS[cur.group][step - 1]?.target ?? null;
    // 只有「关闭类」步骤才由关窗收口；强化/分配/评价等动作步仍由玩家点目标按钮推进。
    if (target !== null && !/-close$/.test(target)) break;
    data.yindao[field] = step >= total ? GUIDE_COMPLETE : step + 1;
    advanced = true;
  }
  return advanced;
}

/** 引导是否正停在『让时间流动』的动作步（组 1 末步，target `time-toggle`）；纯读，不改存档。第 60 批：对外供主屏时间条按钮显示口径与 timeTogglePlan 共用。 */
export function guideAwaitingTimeResume(data: GuideData, ctx?: GuideWindowContext): boolean {
  const cur = currentGuide(data, ctx);
  if (!cur || cur.group !== 1) return false;
  const total = GUIDE_STEPS[1].length;
  if (cur.step !== total) return false;
  return (GUIDE_STEPS[1][total - 1]?.target ?? null) === "time-toggle";
}

/**
 * 开局引导第 13 步（组 1 末步，target `time-toggle`，文案「请点击按钮，使时间从暂停中变为进行中！」）：
 * 玩家真点了时间条的「继续」（解除 manual 暂停）→ 引导当步收口（guideId = 1000），与点「下一步」同口径。
 * 组 1 其余 time-toggle 步（步 11/12 是说明步）与组 2..6 一律不动。返回是否发生了收口。
 * 第 59 批：判定抽出供 timeTogglePlan 共用。
 */
export function advanceGuideOnTimeResume(data: GuideData, ctx?: GuideWindowContext): boolean {
  if (!guideAwaitingTimeResume(data, ctx)) return false;
  data.config.guideId = GUIDE_GROUP1_DONE;
  return true;
}

/** 时间条点击的三种去向（第 59 批）：finish＝收口引导；resume/pause＝普通切换 manual。 */
export type TimeTogglePlan = "finish" | "resume" | "pause";

/**
 * 时间条点击判定（第 59 批）：停在组 1 时间条动作步时，无论 manual 是否已解除都走 "finish"——
 * 玩家若在步 11/12 先点了「继续」，到步 13 时按钮按第 60 批显示为「继续」，再点一次同样按文案「使时间变为进行中」收口；
 * 其余情况维持旧语义：manual 暂停中 → "resume"，否则 → "pause"。纯读，不改存档。
 */
export function timeTogglePlan(data: GuideData, manualPaused: boolean, ctx?: GuideWindowContext): TimeTogglePlan {
  if (guideAwaitingTimeResume(data, ctx)) return "finish";
  return manualPaused ? "resume" : "pause";
}

/**
 * 动作步收口（与上方关窗收口 advanceGuideOnWindowClose 分工，二者互补、互不越界）：
 * - 关窗收口管 target 为 null 或 *-close 的收尾步（玩家关窗即算完成）；
 * - 本函数管「点目标按钮完成动作」的动作步（婚礼档、强化灵根、一键分配、奇物祭、升阶）：
 *   窗口在动作完成时把「本窗 id + 事件类型 + 本包的动作锚点集」交给宿主，宿主在 mutate 里调本函数。
 *
 * 规则：
 * - 只认当前展示组（组2..6）；组1 与不命中一律 no-op 返回 false（天然幂等：同一 signal 重发不会跳步）；
 * - 该组 GUIDE_REQUIRED_WINDOW 的 windowId 必须等于 signal.windowId；组内若要求 eventType，
 *   signal.eventType 必须相等——组2/组4 共用 events.popup，仅靠 windowId 会串组；
 * - 只有当前步 target 命中 signal.anchors 才推进；target 为 null 或 *-close 的步骤不由本函数处理；
 * - 最多连推 3 步：每推进一步后重取当前步，下一步 target 也命中才继续（组5 第2→3步同锚点需要连推），
 *   否则停（组5 第3步命中后停在 totem-close 第4步，等关窗收口）。
 * 返回是否发生了推进。
 */
export function advanceGuideOnAction(
  data: GuideData,
  signal: { windowId: string; eventType?: number; anchors: readonly string[] },
  ctx?: GuideWindowContext,
): boolean {
  const cur = currentGuide(data, ctx);
  if (!cur || cur.group === 1) return false;
  const req = GUIDE_REQUIRED_WINDOW[cur.group];
  if (req.windowId !== signal.windowId) return false;
  if (req.eventType !== undefined && signal.eventType !== req.eventType) return false;
  const group = cur.group;
  const field = guideField(group);
  const total = GUIDE_STEPS[group].length;
  let advanced = false;
  for (let i = 0; i < 3; i++) {
    const progress = Math.floor(num(data.yindao[field]));
    if (progress >= GUIDE_COMPLETE) break;
    const step = stepFromProgress(progress, total);
    const target = GUIDE_STEPS[group][step - 1]?.target ?? null;
    // 居中收尾步与关闭类步骤分别由「下一步」与关窗收口处理，这里不碰。
    if (target === null || /-close$/.test(target)) break;
    if (!signal.anchors.includes(target)) break;
    data.yindao[field] = step >= total ? GUIDE_COMPLETE : step + 1;
    advanced = true;
  }
  return advanced;
}

/** 跳过整组：组1 直接置 guideId=1000；组2..6 置 99。 */
export function skipGuideGroup(data: GuideData, group: GuideGroup): void {
  if (group === 1) {
    data.config.guideId = GUIDE_GROUP1_DONE;
    return;
  }
  data.yindao[guideField(group)] = GUIDE_COMPLETE;
}

/**
 * 跳过全部引导（V2 §3.3）：六组一次跳完。
 * 各组写入都是幂等的（组1 置 1000、组2..6 置 99），已完成或未触发的组再写一遍也不变，
 * 因此本函数可以在任何时机调用，不会把已完成的引导改回未完成。
 */
export function skipAllGuides(data: GuideData): void {
  for (const group of GUIDE_GROUPS) skipGuideGroup(data, group);
}

/**
 * 把「已满足触发条件但进度仍为 0」的组从 0 落到 1（宿主在 mutate 里调用；只激活最前面那一组，
 * 其余按队列顺序等待）。已有进行中组、或组1 未完成时不动。返回本次激活的组。
 */
export function activateTriggeredGuides(data: GuideData, guideContext?: GuideWindowContext): GuideGroup | null {
  if (!(Math.floor(num(data.config.guideId)) >= GUIDE_GROUP1_DONE)) return null;
  for (const group of [2, 3, 4, 5, 6] as const) {
    const progress = guideGroupProgress(data, group);
    if (progress >= GUIDE_COMPLETE) continue;
    if (progress >= 1) return null; // 已有进行中组：排队，不抢先激活后面的
    if (!guideWindowReady(group, guideContext)) continue; // 目标窗未打开：不激活（真实入口口径）
    if (!guideGroupTriggered(data, group)) continue;
    data.yindao[guideField(group)] = 1;
    return group;
  }
  return null;
}
