/**
 * UX2 二轮诊断用播种页：把 p3 的确定性存档写进 localStorage（43 分键），
 * 之后由截图脚本导航到真实产品入口 `/`，测的是产品自己的 main.tsx + App。
 * URL 参数：?case=<场景名>（与 tests/evidence/p3/seed.ts 的 caseName 同口径）。
 */
import { SAVE_KEYS, saveStorageKey } from "../../../src/core/saveKeys.js";
import { seedSave } from "../p3/seed.js";

const caseName = new URLSearchParams(location.search).get("case") ?? "";
const data = seedSave(caseName) as unknown as Record<string, unknown>;
for (const key of SAVE_KEYS) {
  window.localStorage.setItem(saveStorageKey(key), JSON.stringify(data[key]));
}
(window as unknown as Record<string, unknown>).__seeded = true;
const out = document.getElementById("out");
if (out) out.textContent = "seeded:" + caseName;
