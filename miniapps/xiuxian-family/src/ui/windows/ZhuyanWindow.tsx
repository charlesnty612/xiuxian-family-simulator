/**
 * 驻颜询问窗（roster.zhuyan，契约固定 id）：队首成员盘问，
 * 选「驻颜」置 zhuyan=1 且 stage=4，选「不驻颜」仅出队；队空即关窗。
 * 消费复用 roster.consumeZhuyan（内部即 P0 settlement.zhuyanChoose）。
 *
 * 表现口径：队首成员给 Avatar 预览，属性进 DescList；三个按钮统一 WxButton；
 * 队列空时用 EmptyState；业务调用与出队逻辑不变。
 */
import type { ReactElement } from "react";
import {
  Avatar,
  Card,
  DescList,
  EmptyState,
  Notice,
  StickyFooter,
  Tag,
  WxButton,
  formatNumber,
  type DescItem,
} from "../components/index.js";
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
      <section aria-label="驻颜询问" className="wx-stack wx-mbr-zhuyan" data-testid="zhuyan-window">
        <EmptyState title="队列已空" description="暂无需要询问驻颜的成员。" />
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

  const detailItems: DescItem[] = [
    { label: "年龄", value: num(peek.age) + " 岁" },
    { label: "天资", value: formatNumber(num(peek.tianz)) },
    { label: "境界", value: realmName },
    { label: "灵根", value: bodyName },
    { label: "队列剩余", value: left + " 人（含其本人）" },
  ];

  return (
    <section aria-label="驻颜询问" className="wx-stack wx-mbr-zhuyan" data-testid="zhuyan-window">
      <Card tone="flat" padding="sm">
        <div className="wx-mbr-head">
          <Avatar role={peek} size={72} alt={peek.xing + peek.ming} />
          <div className="wx-mbr-head-main">
            <p className="wx-mbr-name">{peek.xing}{peek.ming}</p>
            <div className="wx-mbr-tags">
              <Tag tone="jade">{realmName}</Tag>
              <Tag tone="muted">{num(peek.age)} 岁</Tag>
              <Tag tone="ink">天资 {formatNumber(num(peek.tianz))}</Tag>
            </div>
          </div>
        </div>
      </Card>

      <DescList items={detailItems} />

      <Notice tone="info">年满三十，可考虑驻颜（驻颜后年龄段恒定，其余无额外消耗）。</Notice>

      <StickyFooter>
        <WxButton variant="ghost" onClick={() => { playSfx("cancel"); toast("已关窗待续：该成员仍在驻颜队列中，满足条件时可再询问（当前决定不计入驻颜/不驻颜）。", "info"); ctx.close(); }}>
          关窗待续
        </WxButton>
        <WxButton variant="secondary" onClick={() => choose(false)}>不驻颜</WxButton>
        <WxButton variant="primary" onClick={() => choose(true)}>驻颜</WxButton>
      </StickyFooter>
    </section>
  );
}

export default ZhuyanWindowView;
