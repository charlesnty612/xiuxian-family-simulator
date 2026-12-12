
/**
 * 驻颜询问窗（roster.zhuyan，契约固定 id）：队首成员盘问，
 * 选「驻颜」置 zhuyan=1 且 stage=4，选「不驻颜」仅出队；队空即关窗。
 * 消费复用 roster.consumeZhuyan（内部即 P0 settlement.zhuyanChoose）。
 */
import type { ReactElement } from "react";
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
      <section aria-label="驻颜询问">
        <h2>驻颜询问</h2>
        <p>队列已空，暂无需要询问驻颜的成员。</p>
        <p><button type="button" onClick={() => ctx.close()}>关闭</button></p>
      </section>
    );
  }
  const realm = rosterRow(cfg, "lz_realm", num(peek.jinjie));
  const body = rosterRow(cfg, "lz_body", num(peek.body));
  const left = (data.infoOt.zyArr?.length ?? 0);
  const choose = (accept: boolean): void => {
    ctx.mutate(() => {
      consumeZhuyan(data, accept);
    });
    // mutate 后读实时队列：空则关窗，非空保持打开展示下一位（ctx.data 为实时对象）。
    if ((data.infoOt.zyArr?.length ?? 0) === 0) ctx.close();
    else ctx.refresh();
  };
  return (
    <section aria-label="驻颜询问">
      <h2>驻颜询问</h2>
      <p>{peek.xing}{peek.ming}</p>
      <dl style={{ display: "grid", gridTemplateColumns: "110px 1fr", rowGap: 4 }}>
        <dt>年龄</dt><dd>{num(peek.age)} 岁</dd>
        <dt>天资</dt><dd>{num(peek.tianz)}</dd>
        <dt>境界</dt><dd>{realm ? str(realm.name) : "境界#" + num(peek.jinjie)}</dd>
        <dt>灵根</dt><dd>{body ? str(body.name) : "灵根#" + num(peek.body)}</dd>
        <dt>队列剩余</dt><dd>{left} 人（含其本人）</dd>
      </dl>
      <p>年满三十，可考虑驻颜（驻颜后年龄段恒定，其余无额外消耗）。</p>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" onClick={() => choose(true)}>驻颜</button>
        <button type="button" onClick={() => choose(false)}>不驻颜</button>
        <button type="button" onClick={() => ctx.close()}>稍后再议</button>
      </div>
    </section>
  );
}

export default ZhuyanWindowView;
