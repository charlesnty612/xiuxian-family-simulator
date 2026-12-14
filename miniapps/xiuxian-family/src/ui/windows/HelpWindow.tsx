import type { CSSProperties } from "react";
import type { SaveData } from "../../core/index.js";

/**
 * 帮助窗（shell.help）：玩法说明。文案只描述本仓已实现的行为——
 * 开局三页向导与开局引导、离线本地免费双倍、加速 10 仙晶/30 分钟、三个音频开关、
 * 家谱触控缩放、战斗可跳过；不承诺任何未实现的系统（P3-接口与边界.md §1、§5）。
 */

export interface HelpWindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const hStyle: CSSProperties = { fontSize: 15, fontWeight: 600, color: "#3d3220", margin: "16px 0 6px" };
const firstHStyle: CSSProperties = { ...hStyle, marginTop: 0 };
const pStyle: CSSProperties = { fontSize: 14, lineHeight: 1.7, color: "#4d4230", margin: "0 0 6px" };
const listStyle: CSSProperties = { fontSize: 14, lineHeight: 1.7, color: "#4d4230", margin: "0 0 6px", paddingLeft: 20 };
const btnStyle: CSSProperties = { padding: "9px 18px", minHeight: 44, borderRadius: 8, border: "1px solid #b8a678", background: "#fffdf6", cursor: "pointer", fontFamily: "inherit", fontSize: 14, color: "#3d3220" };

function Section(props: { title: string; first?: boolean; children: React.ReactNode }) {
  return (
    <>
      <div style={props.first ? firstHStyle : hStyle}>{props.title}</div>
      {props.children}
    </>
  );
}

export function HelpWindow({ ctx }: { ctx: HelpWindowContext }) {
  void ctx.data;
  return (
    <div data-testid="help-window">
      <Section title="开局与引导" first>
        <p style={pStyle}>首次进入会先走开局三页：立下老祖、定下字辈、选定图腾。三页完成后，开局引导会从第一步开始，按提示依次完成功法、仙峰、推进时间等目标；每一步都可以跳过，跳过或完成后不会再来第二次。引导进行时会自动暂停时间，结束只解除它自己造成的暂停。</p>
      </Section>
      <Section title="时间如何流动">
        <p style={pStyle}>家族时间按天自动推进，30 天为一个月，12 个月为一年，日期显示在顶部。点「暂停」可随时停下，再点「继续」恢复。打开窗口时时间会自动暂停，关掉最后一个窗口后继续。</p>
      </Section>
      <Section title="加速">
        <p style={pStyle}>加速：花费 10 仙晶换取 30 分钟的两倍速。剩余时间随存档保存，刷新或读档后继续计时，到期自动恢复；暂停期间不消耗。加速进行中不能重复购买，也不会重复扣费；仙晶不足或功能尚未解锁时会直接告诉你原因。</p>
      </Section>
      <Section title="音频开关">
        <p style={pStyle}>设置里有三个独立开关：背景音乐、界面音效、表情音效。切换后立刻生效并写进存档；关闭背景音乐不会影响音效，关闭表情音效只是成员表情不再出声。浏览器会在你第一次动手点击后才允许播放声音，点一下任意按钮即可。</p>
      </Section>
      <Section title="家谱地图">
        <p style={pStyle}>中间是家族的血脉树：最上方是族长，配偶与之并排，子女挂在下方。按住拖动可以平移地图；缩放有四个入口：右上角的滑杆、滑杆两侧的 −／＋ 按钮、手机上的双指捏合、桌面上的鼠标滚轮。档位从 0 到 100，100 是最大画面；缩放比例会记进存档，刷新后保持。点任意成员节点查看详情。</p>
      </Section>
      <Section title="底部功能栏">
        <p style={pStyle}>修炼、经营、对外、装备、成员与系统几组功能都汇集在底部。有些功能要等家族走过足够多的月份才开启：带锁的按钮点下去会告诉你还差几个月；到达条件的那个月会暂停并弹出新功能介绍。</p>
      </Section>
      <Section title="资源怎么看">
        <ul style={listStyle}>
          <li><b>灵石</b>：家族日常开销与产业往来的通用货币。</li>
          <li><b>仙晶</b>：较为珍贵的储备资源，加速与部分进阶操作要花它。</li>
          <li><b>推演点</b>：参悟与强化功法时使用。</li>
          <li><b>神源</b>：祭祀图腾等仪式的产出与消耗。</li>
          <li><b>黑曜宝玉</b>：大阵升级所需的材料，由「对外 · 祖地」的每日探索带回。</li>
        </ul>
      </Section>
      <Section title="战斗">
        <p style={pStyle}>对战按真实回合结算，出手、受击、胜负都有对应的动作与飘字，伤害数字就是实际结果。动画播放时可以点「跳过」直接看结果，跳过后不会重复结算，奖励与扣费只发生一次。</p>
      </Section>
      <Section title="离线结算">
        <p style={pStyle}>离开页面超过一分钟再回来（且家族已度过第一年、不在引导中），会按离开时长补发一笔神源与仙晶，有封顶。双倍领取不需要观看广告，具体档位以结算窗里的选项为准；同一段时间只补一次。</p>
      </Section>
      <Section title="驻颜与成员">
        <p style={pStyle}>成员年满三十岁且尚未驻颜时，会弹出驻颜询问；选择后他会长久保持当下的容颜阶段。成员详情里可以看到年龄、境界、灵根与印记，长辈的配偶与子女也会并行显示在家谱里。</p>
      </Section>
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
        <button type="button" style={btnStyle} data-testid="help-close" onClick={() => ctx.close()}>知道了</button>
      </div>
    </div>
  );
}
