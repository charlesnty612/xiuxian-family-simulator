export * from "./saveKeys.js";
export * from "./types.js";
export * from "./defaultSave.js";
export * from "./storage.js";
export * from "./saveStore.js";
export * from "./random.js";
export * from "./clock.js";
export * from "./configRuntime.js";
export * from "./settlement.js";
export * from "./timeSettlement.js";
export * from "./battle.js";
export * from "./estate.js";
export * from "./totem.js";
export * from "./prestige.js";
export * from "./propStore.js";
// gongfa/peak 各自导出同名工具函数 num（同实现），聚合导出时显式消歧：num 取 gongfa 版（与既有导出一致），
// peak 的 num 经命名空间导出保留可达。
export * from "./gongfa.js";
export * from "./peak.js";
export { num } from "./gongfa.js";
export * as peak from "./peak.js";
export * from "./roster.js";
export * from "./roleSort.js";
export * from "./events/index.js";
import { NumcdDayStepProvider, defaultGameConfig } from "./configRuntime.js";
import { setDefaultDayStepProvider } from "./clock.js";
// 默认步长接入真实 lz_numcd 20 档（P0 集成）；显式注入 dayStepProvider 的调用方不受影响。
setDefaultDayStepProvider(new NumcdDayStepProvider(defaultGameConfig));
