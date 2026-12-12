import type { CSSProperties } from "react";
import type { SaveData } from "../../core/index.js";

/** 帮助窗（shell.help）：玩法说明，文案自撰。 */

export interface HelpWindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const hStyle: CSSProperties = { fontSize: 15, fontWeight: 600, color: "#3d3220", margin: "14px 0 6px" };
const firstHStyle: CSSProperties = { ...hStyle, marginTop: 0 };
const pStyle: CSSProperties = { fontSize: 14, lineHeight: 1.7, color: "#4d4230", margin: "0 0 6px" };
const listStyle: CSSProperties = { fontSize: 14, lineHeight: 1.7, color: "#4d4230", margin: "0 0 6px", paddingLeft: 20 };
const btnStyle: CSSProperties = { padding: "7px 16px", borderRadius: 6, border: "1px solid #b8a678", background: "#fffdf6", cursor: "pointer", fontFamily: "inherit", fontSize: 14 };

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
      <Section title="时间如何流动" first>
        <p style={pStyle}>家族的时间按天自动推进，30 天为一个月，12 个月为一年。右上角的日期会实时变化；点「暂停」可随时停下，点「加速」可让时间以两倍速度流逝。打开任何全屏窗口时时间也会自动暂停，关闭后继续。</p>
      </Section>
      <Section title="家谱地图">
        <p style={pStyle}>中间是家族的血脉树：最上方是族长，配偶与他并排而站，子女挂在他们下方。用鼠标拖动可以平移地图，右上角滑杆或＋／−按钮可以缩放，缩放比例会记进存档。点任意成员节点，可以查看他的详情。</p>
      </Section>
      <Section title="底部功能栏">
        <p style={pStyle}>修炼、经营、装备、成员与系统五组功能都汇集在底部。有些功能要等家族经历了足够多的月份才会开启：带锁图标的按钮点下去会告诉你还差几个月；随着时间推移，达成条件的月份时，游戏会暂停并弹出新功能介绍。</p>
      </Section>
      <Section title="资源怎么看">
        <ul style={listStyle}>
          <li><b>灵石</b>：家族日常开销与产业往来的通用货币，月末按产业产出与成员修炼消耗结算。</li>
          <li><b>仙晶</b>：较为珍贵的储备资源，用于部分进阶操作。</li>
          <li><b>推演点</b>：参悟功法、强化功法时使用。</li>
          <li><b>神源</b>：祭祀图腾等仪式的产出与消耗。</li>
          <li><b>黑曜宝玉</b>：大阵升级的材料，来自深处探索的收获。</li>
        </ul>
      </Section>
      <Section title="图腾与评价">
        <p style={pStyle}>顶栏的图腾入口会显示当前图腾名称、等级，以及家族的评价等阶与星数。图腾等级决定可修炼功法的池子；家族声势积累到门槛时，评价等阶可以提升。</p>
      </Section>
      <Section title="离线结算">
        <p style={pStyle}>离开页面超过一分钟再回来时（且家族已度过第一年），会按离开时长补发一笔神源与仙晶：离开越久越多，但有封顶。本机版没有广告，领取即为全额。</p>
      </Section>
      <Section title="开局与驻颜">
        <p style={pStyle}>首次进入时，开局向导会陪你立下族长、字辈与图腾。成员年满三十岁且尚未驻颜时，会弹出驻颜询问；选择之后他会长久保持当下的容颜阶段。</p>
      </Section>
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 14 }}>
        <button type="button" style={btnStyle} data-testid="help-close" onClick={() => ctx.close()}>知道了</button>
      </div>
    </div>
  );
}
