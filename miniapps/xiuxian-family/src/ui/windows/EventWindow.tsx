import { useState } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { getRole1 } from "../../core/settlement.js";
import { applyEventOption } from "../../core/events/apply.js";
import type { EventPacket } from "../../core/events/types.js";
import { eventDetailLines, eventKindTag } from "./events/detail.js";

/** 照抄契约 §3 窗口形状（本线自带，不从 shell 导入）。 */
export interface WindowContext {
  data: import("../../core/types.js").SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}
export interface WindowDescriptor {
  id: string;
  title: string;
  render: (ctx: WindowContext) => React.ReactElement;
  layer?: "window" | "popup";
  modal?: boolean;
  entry?: { group: "修炼" | "经营" | "装备" | "成员" | "系统"; label: string; order: number; openId?: number };
}

function asPacket(p: unknown): EventPacket | null {
  if (!p || typeof p !== "object") return null;
  const pkt = p as EventPacket;
  if (typeof pkt.type !== "number") return null;
  return pkt;
}

/** 确定性种子：由事件类型/kind/成员/日期/金币等存档要点派生（无墙钟）。 */
function stableSeed(packet: EventPacket, data: WindowContext["data"]): number {
  let h = 2166136261 >>> 0;
  const mix = (n: number) => { h = Math.imul(h ^ (n | 0), 16777619) >>> 0; };
  mix(packet.type); mix(packet.kind ?? 0);
  for (const id of packet.roleIds ?? []) mix(id);
  mix(data.base.year); mix(data.base.month); mix(data.base.day);
  mix(data.base.gold); mix(data.base.diamond); mix(data.base.tuiyan); mix(data.base.shenyuan);
  return h >>> 0;
}
export function EventPopupView({ ctx }: { ctx: WindowContext }) {
  const packet = asPacket(ctx.payload);
  const [result, setResult] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  if (!packet || !packet.payload) {
    return (<div data-testid="event-empty"><p>暂无事件。</p><button type="button" onClick={() => ctx.close()}>关闭</button></div>);
  }
  const payload = packet.payload;
  const roleName = (id: number) => {
    const r = getRole1(ctx.data, id);
    return r ? (r.xing + r.ming) || ("#" + id) : ("#" + id);
  };
  const lines = eventDetailLines(packet, roleName);
  const onPick = (optionId: string) => {
    // 优先走集成注入的结算器（契约 §4：随机一律走注入 rng）；无注入时用
    // 「事件包 + 存档」派生的确定性种子（同包同档同结果），不用墙钟。
    const date = (ctx.data.base.year && ctx.data.base.month && ctx.data.base.day)
      ? { year: ctx.data.base.year, month: ctx.data.base.month, day: ctx.data.base.day }
      : { year: 1, month: 1, day: 1 };
    const injected = packet.payload?.onApply;
    if (typeof injected === "function") {
      const r = injected(optionId) as { ok?: boolean; text?: string; packet?: unknown };
      setResult(typeof r?.text === "string" ? r.text : "已结算。");
      setApplied(true);
      ctx.mutate(() => { /* 注入结算器已直写 data 行 */ });
      return;
    }
    const seed = stableSeed(packet, ctx.data);
    const deps = { config: defaultGameConfig, rng: createSeededRandom(seed) };
    const r = applyEventOption({ data: ctx.data, deps, date }, packet, optionId);
    setResult(r.text);
    setApplied(true);
    ctx.mutate(() => { /* 结算已直写 data 行 */ });
  };
  return (
    <div data-testid="event-popup" data-event-type={packet.type}>
      <h2>{payload.title}{eventKindTag(packet) ? " · " + eventKindTag(packet) : ""}</h2>
      <p>{payload.body}</p>
      {lines.length > 0 ? (
        <ul aria-label="事件明细">
          {lines.map((line, i) => (<li key={i}>{line}</li>))}
        </ul>
      ) : null}
      {(!applied) ? (
        <div aria-label="事件选项">
          {payload.options.map((opt) => (
            <button key={opt.id} type="button" disabled={!!opt.disabled} onClick={() => onPick(opt.id)}>
              {opt.label}
              {opt.detail ? "：" + opt.detail : ""}
              {opt.cost && opt.cost.length > 0 ? "（消耗 " + opt.cost.map((c) => (c.label ?? "") + " " + c.amount).join("、") + "）" : ""}
              {opt.rewardPreview ? " — " + opt.rewardPreview : ""}
            </button>
          ))}
        </div>
      ) : null}
      {payload.successText ? (<p data-testid="event-success">{payload.successText}</p>) : null}
      {!payload.requiresPlayerChoice || applied ? (<p data-testid="event-failure">{payload.failureText ?? ""}</p>) : null}
      {result ? (<p role="status" aria-live="polite">{result}</p>) : null}
      <button type="button" onClick={() => ctx.close()}>关闭</button>
    </div>
  );
}

export const eventWindow: WindowDescriptor = {
  id: "events.popup",
  title: "事件",
  render: (ctx) => <EventPopupView ctx={ctx} /> ,
  layer: "popup",
  modal: true,
};
