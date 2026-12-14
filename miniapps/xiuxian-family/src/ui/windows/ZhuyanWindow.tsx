
/**
 * 驻颜询问窗（roster.zhuyan，契约固定 id）：队首成员盘问，
 * 选「驻颜」置 zhuyan=1 且 stage=4，选「不驻颜」仅出队；队空即关窗。
 * 消费复用 roster.consumeZhuyan（内部即 P0 settlement.zhuyanChoose）。
 *
 * P3-C 表现层：队首成员给 Avatar 预览（与选定后一致，驻颜即固定 stage4），
 * 三个按钮统一 WxButton（各 ≥44px），队列空时用 EmptyState；业务调用与出队逻辑不变。
 */
import type { ReactElement } from "react";
import { Avatar, EmptyState, Tag, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { consumeZhuyan, peekZhuyan, rosterRow } from "../../core/roster.js";
import type { RosterWindowCtx } from "./StartWizard.js";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function ZhuyanWindowView(props: { ctx: RosterWindowCtx }): ReactElement {
  const { ctx } = props;
  const data = ctx.data;
  const cfg = defaultGameConfig;
  const peek = peekZhuyan(data);
  if (!peek) {
    return (
      <section aria-label="驻颜询问" className="wx-mem-zhuyan" data-testid="zhuyan-window">
        <h2>驻颜询问</h2>
        <EmptyState text="队列已空，暂无需要询问驻颜的成员。" />
        <div className="wx-mem-actions">
          <WxButton onClick={() => { playSfx("cancel"); ctx.close(); }}>关闭</WxButton>
        </div>
      </section>
    );
  }
  const realm = rosterRow(cfg, "lz_realm", num(peek.jinjie));
  const body = rosterRow(cfg, "lz_body", num(peek.body));
  const left = (data.infoOt.zyArr?.length ?? 0);
  const realmName = realm ? str(realm.name) : "境界#" + num(peek.jinjie);
  const bodyName = body ? str(body.name) : num(peek.body) > 0 ? "灵根（暂无资料）" : "暂无灵根";
  const choose = (accept: boolean): void => {
    ctx.mutate(() => {
      consumeZhuyan(data, accept);
    });
    toast(accept ? (peek.xing + peek.ming + " 已驻颜。") : (peek.xing + peek.ming + " 不驻颜。"), accept ? "success" : "info");
    playSfx(accept ? "confirm" : "cancel");
    // mutate 后读实时队列：空则关窗，非空保持打开展示下一位（ctx.data 为实时对象）。
    if ((data.infoOt.zyArr?.length ?? 0) === 0) ctx.close();
    else ctx.refresh();
  };
  return (
    <section aria-label="驻颜询问" className="wx-mem-zhuyan" data-testid="zhuyan-window">
      <h2>驻颜询问</h2>
      <div className="wx-mem-head">
        <Avatar role={peek} size={72} alt={peek.xing + peek.ming} />
        <div className="wx-mem-head-main">
          <p className="wx-mem-name">{peek.xing}{peek.ming}</p>
          <div className="wx-mem-tags">
            <Tag tone="jade">{realmName}</Tag>
            <Tag tone="muted">{num(peek.age)} 岁</Tag>
            <Tag tone="ink">天资 {num(peek.tianz)}</Tag>
          </div>
        </div>
      </div>
      <dl className="wx-mem-rows wx-mem-rows-compact">
        <div className="wx-mem-row"><dt>年龄</dt><dd>{num(peek.age)} 岁</dd></div>
        <div className="wx-mem-row"><dt>天资</dt><dd>{num(peek.tianz)}</dd></div>
        <div className="wx-mem-row"><dt>境界</dt><dd>{realmName}</dd></div>
        <div className="wx-mem-row"><dt>灵根</dt><dd>{bodyName}</dd></div>
        <div className="wx-mem-row"><dt>队列剩余</dt><dd>{left} 人（含其本人）</dd></div>
      </dl>
      <p className="wx-mem-note">年满三十，可考虑驻颜（驻颜后年龄段恒定，其余无额外消耗）。</p>
      <div className="wx-mem-actions">
        <WxButton variant="primary" onClick={() => choose(true)}>驻颜</WxButton>
        <WxButton onClick={() => choose(false)}>不驻颜</WxButton>
        <WxButton onClick={() => { playSfx("cancel"); toast("已关窗待续：该成员仍在驻颜队列中，满足条件时可再询问（当前决定不计入驻颜/不驻颜）。", "info"); ctx.close(); }}>关窗待续</WxButton>
      </div>
    </section>
  );
}

export default ZhuyanWindowView;
