/**
 * P2-B 事件取证页：用**真实处理器**产出事件包，再用**真实 EventWindow 组件**渲染并结算。
 * 不是手搓假包：包来自 ctx.deps.config + ctx.deps.rng 下 handler(ctx) 的返回值。
 * URL：?type=6|16|22|30
 */
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { defaultGameConfig } from "../../../src/core/configRuntime.js";
import { createSeededRandom } from "../../../src/core/random.js";
import { applyEventOption, getEventHandler, registerAllDomainEvents } from "../../../src/core/events/index.js";
import type { EventPacket } from "../../../src/core/events/types.js";
import { EventPopupView } from "../../../src/ui/windows/EventWindow.js";
import type { SaveData } from "../../../src/core/types.js";
import { seedSave } from "./seed.js";

// 与正式壳一致：领域线处理器/结算器要先一次性登记，否则 getEventHandler 取不到本批四类。
registerAllDomainEvents();

const params = new URLSearchParams(location.search);
const type = Number(params.get("type") ?? "6");

const data: SaveData = seedSave();
const date = { year: data.base.year, month: data.base.month, day: data.base.day };

function findPacket(): EventPacket | null {
  const handler = getEventHandler(type);
  if (!handler) return null;
  for (let i = 1; i <= 900; i++) {
    const deps = { config: defaultGameConfig, rng: createSeededRandom(i * 7919 + type) };
    const pkt = handler({ data, deps, date });
    if (pkt) return pkt;
  }
  return null;
}

const basePacket = findPacket();
// 绑定真实结算器：EventWindow 点选项时走这个回调（与 GameSession 里 payload.onApply 的接法一致）。
const boundPacket: EventPacket | null = basePacket
  ? {
      ...basePacket,
      payload: basePacket.payload
        ? {
            ...basePacket.payload,
            onApply: (current: EventPacket, optionId: string, extra?: { battle?: unknown }) =>
              applyEventOption(
                { data, deps: { config: defaultGameConfig, rng: createSeededRandom(4242 + type) }, date },
                current,
                optionId,
                extra as never,
              ),
          }
        : basePacket.payload,
    }
  : null;

const banner = document.getElementById("banner");
if (banner) {
  banner.textContent = boundPacket
    ? "type=" + type + " 命中：kind=" + String(boundPacket.kind ?? "-") + "｜标题：" + String(boundPacket.payload?.title ?? "")
    : "type=" + type + " 在 900 个种子内未命中（门槛/候选不满足）";
}

function Harness(): React.ReactElement {
  const [tick, setTick] = useState(0);
  void tick;
  const ctx = {
    data,
    mutate: (fn: () => void) => { fn(); setTick((t) => t + 1); },
    close: () => { setTick((t) => t + 1); },
    open: () => undefined,
    payload: boundPacket,
    refresh: () => setTick((t) => t + 1),
  };
  return <EventPopupView ctx={ctx as never} />;
}

(window as unknown as { __p2bEvent: unknown }).__p2bEvent = { type, packet: boundPacket, data };
createRoot(document.getElementById("root") as HTMLElement).render(<Harness />);
