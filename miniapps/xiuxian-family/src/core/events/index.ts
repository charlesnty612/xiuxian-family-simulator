/**
 * 随机事件系统对外出口。
 * 集成挂载（需 Bunny 在共享文件中改，本线不动冻结文件）：
 * - GameSession 的 onDay 钩子里、settleOneDay 之后调用
 *   runDailyEventChain({ data, deps, date })，把返回事件包交给主界面事件总线；
 * - 主界面订阅后以 payload=事件包 打开 id=events.popup 的窗口（见 events.registry.tsx）；
 * - 窗口中选择型选项的结算在 applyEventOption（窗口缺省用 defaultGameConfig +
 *   会话注入 rng 的适配 deps；集成时通过 payload.onApply 绑定会话结算器更佳）。
 */
export { runDailyEventChain, setEventHandler, clearEventHandler, getEventHandler, slotStatus } from "./chain.js";
export { EVENT_SLOTS, slotOf } from "./slots.js";
export { applyEventOption } from "./apply.js";
export type { EventContext, EventHandler, EventPacket, EventPayload, EventOption, EventResourceCost, ApplyEventResult } from "./types.js";
export {
  tinengTrainHandler, medicinalBathHandler, teachSonHandler, qiyunTuiyanHandler,
  xianluHandler, joinChixiHandler, lianhuaStoneHandler, gujiyuluHandler, damengHandler,
  implementedHandlers,
} from "./handlers.js";
