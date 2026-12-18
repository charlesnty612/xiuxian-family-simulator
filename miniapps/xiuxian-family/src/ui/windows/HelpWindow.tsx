import type { ReactNode } from "react";
import type { SaveData } from "../../core/index.js";
import { LEGACY_END_YEAR } from "../../core/endings.js";
import { Section } from "../components/index.js";

/**
 * 帮助窗（shell.help）：从设置窗「查看玩法说明」进入的常驻说明页（V2.3 重写）。
 * 文案只描述本仓已实现的行为：开局与家族目标、时间与挂机、事件与手操战斗、家谱与界面、
 * 资源 / 离线 / 结局 / 存档备份；目标阶段与百年传承门槛与 core/goals、core/endings 保持同源。
 */

export interface HelpWindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

function HelpParagraph(props: { children: ReactNode }): ReactNode {
  return <p className="wx-sys-help-p">{props.children}</p>;
}

const RESOURCE_ROWS: { label: string; value: string }[] = [
  { label: "灵石", value: "家族日常开销与产业往来的通用货币。" },
  { label: "仙晶", value: "较为珍贵的储备资源，加速与部分进阶操作要花它。" },
  { label: "推演点", value: "功法升级、气运推演等使用；历练归来、图腾奇物祭与评价升阶可产出。" },
  { label: "神源", value: "历练归来、签到、离线结算与祭祀图腾等途径产出；灵石或仙晶不足时自动用神源替代（1 神源 = 100 仙晶 = 1000 灵石）。" },
  { label: "黑曜宝玉", value: "大阵升级所需的材料，由「外界 · 祖地」的每日探索带回。" },
];

export function HelpWindow({ ctx }: { ctx: HelpWindowContext }) {
  void ctx.data;
  return (
    <div className="wx-stack" data-testid="help-window">
      <Section title="开局与家族目标" defaultOpen>
        <div className="wx-stack-sm">
          <HelpParagraph>
            {"首次进入会先走开局三页：立下老祖、定下字辈（可一键随机或沿用默认）、选定图腾；随后是 13 步开局引导，可逐步点「下一步」，也可「跳过本组」或「跳过全部引导」，跳过或完成后不会再来第二次。引导进行时会自动暂停时间，结束时只解除它自己造成的暂停。"}
          </HelpParagraph>
          <HelpParagraph>
            {"家族目标分五阶段：立族安家（在世 5 人）→ 开枝散叶（10 人且有人到 10 境）→ 小有名气（20 人、20 境、满 30 年）→ 一方望族（满编 39 人且有人到 40 境）→ 百年世家（立族满 " + LEGACY_END_YEAR + " 年）。主屏右下角浮标有待办时显示「收菜 N」、没有待办时显示「目标」，点开都能看到目标进度；每达成一个阶段，主屏动态流会写一条金调播报。"}
          </HelpParagraph>
          <HelpParagraph>
            {"待办汇总里签到、成就、邮件附件、历练结算与产业空岗可以一键收下（产业派工会先清空再重排，需要二次确认），结果逐条列出具体领到了什么；其余待办里的三师晋升、地脉/灵纹/大阵、功法可点「一键升级」。勾选「可选使用神源」后，三师付费连晋、灵纹升级与灵石/仙晶不足补差才会消耗神源；不勾选只用免费与现有资源，需要细选仍可点「前往」。"}
          </HelpParagraph>
        </div>
      </Section>

      <Section title="时间与挂机" collapsible defaultOpen={false} summary="按天推进、暂停/加速与挂机偏好。">
        <div className="wx-stack-sm">
          <HelpParagraph>
            {"家族时间按天自动推进，30 天为一个月，12 个月为一年，日期显示在顶部。时间条可随时「暂停 / 继续」。"}
          </HelpParagraph>
          <HelpParagraph>
            {"加速：花费 10 仙晶换取 30 分钟的两倍速。剩余时间随存档保存，刷新或读档后继续计时，到期自动恢复；暂停期间不消耗。加速进行中不能重复购买，也不会重复扣费；仙晶不足或功能尚未解锁时会直接告诉你原因。"}
          </HelpParagraph>
          <HelpParagraph>
            {"设置里的挂机偏好：普通事件静默化（无选项的播报不弹窗，只写进主屏动态流）；事件自动选择（抉择事件按规则自动结算并停表，缘分、孕育与开局引导期除外，事件窗里也能随时开关）；战斗速战（寻常战斗点选项即自动模拟、直接出战果卡，关键战仍切战斗窗，详见「事件与手操战斗」）；看面板时保持时间流动（打开普通面板不暂停时钟）。"}
          </HelpParagraph>
        </div>
      </Section>

      <Section title="事件与手操战斗" collapsible defaultOpen={false} summary="事件窗选项、猎兽/切磋/除恶/访敌的手操战斗与自动选择。">
        <div className="wx-stack-sm">
          <HelpParagraph>
            {"事件窗会列出标题、正文、涉事族人与选项，收益、消耗与成功率直接标在选项上；选完显示结果。多步事件（缘分相遇与婚礼、孕育灵根强化）会继续下一步，直到落定。"}
          </HelpParagraph>
          <HelpParagraph>
            {"猎兽、切磋、除恶与全员访敌可以手操：点战斗选项后事件窗内嵌战斗窗，先调阵位（阵位 1..6 对应站位 4/5/6/1/2/3），点底部「开战」逐手回放（可切 2 倍速或跳过），看完点底部「结束战斗，结算战果」结算；还没开战就收起会回到选项、不结算。开启自动选择时这些战斗按自动模拟结算。"}
          </HelpParagraph>
          <HelpParagraph>
            {"开启设置里的「战斗速战」后，寻常战斗不再切战斗窗：点战斗选项即自动模拟并直接出战果卡，选项上会写明「速战」。首次猎兽强敌、高危除恶与兽潮仍会切战斗窗让你亲手打，并在选项上标「需手操」——没标的就是点下去直接结算。"}
          </HelpParagraph>
          <HelpParagraph>
            {"武比与对手家族里的战斗是独立战斗窗：打完关窗即结算，跳过与关窗共用同一道一次性结算，奖励与扣费只发生一次。"}
          </HelpParagraph>
        </div>
      </Section>

      <Section title="家谱与界面" collapsible defaultOpen={false} summary="家谱平移缩放、底部五域与快捷键。">
        <div className="wx-stack-sm">
          <HelpParagraph>
            {"家谱地图：按住拖动可以平移；缩放有四个入口——点右上角放大镜展开的滑杆、滑杆两侧的 −／＋ 按钮、手机上的双指捏合、桌面上的鼠标滚轮。缩放比例会记进存档，刷新后保持。点任意成员节点查看详情；星标族人会置顶并高亮；右上角「复位」与「只看在世」可快速整理视角与筛选。"}
          </HelpParagraph>
          <HelpParagraph>
            {"底部五个一级域：家族（成员、改名、图腾、评价、排名、家族编年史）、修炼（功法、仙峰、地脉、灵纹、大阵）、产业（产业、炼丹、炼器、制符）、宝库（宝物、库房、资源明细、乾坤宝箱）、外界（对手家族、历练、武比、祖地）。进入域后顶部页签直达子系统；窗口标题栏右侧的「?」就是该窗口的玩法说明。"}
          </HelpParagraph>
          <HelpParagraph>
            {"桌面快捷键：空格 暂停 / 继续，数字 1–5 直达五个域，R 家谱回中，Esc 关闭最上层窗口；设置里的「快捷键与屏幕方向」也有同一份列表。"}
          </HelpParagraph>
        </div>
      </Section>

      <Section title="资源 · 离线 · 结局 · 存档" collapsible defaultOpen={false} summary="五种资源、离线结算、两种结局与存档备份。">
        <div className="wx-stack-sm">
          <div className="wx-sys-help-resources">
            {RESOURCE_ROWS.map((row) => (
              <div key={String(row.label)} className="wx-sys-help-resource">
                <strong>{row.label}</strong>
                <span>{row.value}</span>
              </div>
            ))}
          </div>
          <HelpParagraph>
            {"离线结算：离开页面超过一分钟再回来（且家族已度过第一年、不在引导中），会按离开时长补发一笔神源与仙晶，有封顶。双倍领取不需要观看广告；同一段离开只补一次。"}
          </HelpParagraph>
          <HelpParagraph>
            {"结局：传承结局＝立族满 " + LEGACY_END_YEAR + " 年且有在世族人，达成后仍可继续经营；灭族结局＝无在世成员且无胚胎（只剩胚胎不算灭族），可在结局窗二次确认后重开新档，或留在族谱。"}
          </HelpParagraph>
          <HelpParagraph>
            {"存档只存在这台设备的浏览器里。设置 → 存档备份可以导出 43 个分表的 JSON 文件（xxsj-save-日期-时间.json），换设备时导入还原；导入会整包校验并在覆盖前二次确认，坏包整包拒绝、不写入任何分表。"}
          </HelpParagraph>
        </div>
      </Section>
    </div>
  );
}
