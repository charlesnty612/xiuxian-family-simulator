/**
 * 窗口帮助文案表（V2 §3.1 去说明书化）。
 *
 * 口径：
 * - 常驻的「规则说明书」不再平铺在窗口正文里，统一收进标题条右侧的 `?` 帮助气泡；
 * - 正文里的 Notice 只留「实时阻断警告 / 操作结果反馈」（由瞬态变量驱动的那类）；
 * - 这里的文案是这些规则说明的唯一出处——窗口不再各写一份，避免两处漂移。
 *
 * 只读数据：不含存档、不碰 DOM，Node 下可直接 import 做单测。
 */
import { WUBI_MAX_PAIRS } from "../../core/wubi.js";
import { ACCELERATION_COST_DIAMOND, ACCELERATION_DURATION_MS } from "../windows/JiasuWindow.js";
import { PAIMING_NOTE_TEXT } from "../windows/PaimingWindow.js";

/** 窗口 id → 帮助气泡里的规则说明（每条一行）。没有条目的窗口不渲染 `?` 入口。 */
export const WINDOW_HELP: Readonly<Record<string, readonly string[]>> = {
  "chengjiu.panel": ["标「新」的是刚达成、还没领取的成就，领取后会从新达成列表里移除。"],
  "facility.dazhen": ["黑曜宝玉由「外界 · 祖地」每日探索产出。"],
  "baowu.baowu": ["神兵与宝甲按成员炼器系数放大四维，灵兽与神火直接加。"],
  "shell.jiasu": [
    "消耗 " +
      ACCELERATION_COST_DIAMOND +
      " 仙晶，开启后 " +
      Math.round(ACCELERATION_DURATION_MS / 60000) +
      " 分钟内日步长减半即 2 倍速；加速中重复购买会被拦截且不重复扣费。",
  ],
  "paiming.panel": [PAIMING_NOTE_TEXT],
  "economy.prestige": [
    "声势随婚礼、事件与对外胜负增减，达标即可升阶（不扣声势）；升阶奖励直接发放，无需观看广告，按三倍等价发放。",
  ],
  "roster.rename": [
    "在世、尚未出世的胚胎不在改名列表内。",
    "血脉族人：名首字为字辈，只可改其后 1 字；其余成员可填 1–2 个汉字，姓不可改。",
  ],
  "economy.resource": ["本游戏无充值入口：仙晶仅由系统内来源直发。"],
  "roster.zhuyan": ["年满三十，可考虑驻颜（驻颜后年龄段恒定，其余无额外消耗）。"],
  "battle.zhandou": ["阵位可先调整：阵位 1..6 对应站位 4/5/6/1/2/3。"],
  "wubi.panel": [
    "已解锁：每年 6 月 1 日、12 月 1 日补充配对，最多同时存在 " + WUBI_MAX_PAIRS + " 组。",
  ],
  "shell.todo": [
    "可一键处理的是签到、成就、邮件附件、历练结算与产业空岗派工；其余待办只给入口，取舍由你决定。",
    "「一键最优派工」会先清空现有派工再按加成重排，需要二次确认。",
    "顶部「家族目标」五阶段推进到百年世家（立族满 100 年）；每达成一阶主屏动态流会播报，也可从主屏「目标」浮标进来查看。",
  ],
  "shell.ending": [
    "传承结局＝立族满 100 年且有在世族人，领取后仍可继续经营；灭族结局＝无在世成员且无胚胎。",
    "结局达成会记入族谱，不会重复弹出；灭族后「重开新档」需要二次确认。",
  ],
  "shell.settings": [
    "存档备份导出 43 个分表的 JSON 文件；导入会整包校验并在覆盖前二次确认，坏包整包拒绝。",
    "三个挂机偏好（普通事件静默化 / 看面板时保持时间流动 / 事件自动选择）只存在本机浏览器，不写存档。",
  ],
  "lilian.panel": [
    "每个历练地一次只展开一个选人区；队伍出发后不能中途召回，返回后点「归来结算」领取奖励。",
  ],
  "cultivation.gongfa": [
    "成员名可点选查看，行尾按钮直接装配 / 撤装；图腾等级不足时按提示原因禁用。",
  ],
  "economy.totem": [
    "奇物勾选行整行可点；奇物祭每月刷新一次，库存较多的高阶奇物会优先预勾。",
  ],
  "family.chronicle": [
    "全部内容来自现有存档与本次会话动态，不新增任何存档字段。",
    "生平记录只记年龄不记家族纪年，所以这里不编时间轴，只列历代达到过的境界与达成者。",
  ],
};

/** 取某窗口的帮助条目（没有就返回空数组，调用方据此不渲染 `?` 入口）。 */
export function windowHelpFor(windowId: string): readonly string[] {
  return WINDOW_HELP[windowId] ?? [];
}
