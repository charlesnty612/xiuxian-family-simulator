/**
 * 证据截图存档生成器（返工用）：用真实核心函数建出合法存档，
 * 分别供 chrome-devtools 截图页注入复现干净主界面 / 离线窗 / 新功能窗。
 * 与 longrun.mts 共用建族口径（向导三页同种子），仅日期与暂停位不同。
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createDefaultSave, defaultGameConfig, createSeededRandom } from "../../../src/core/index.js";
import {
  rollAncestor, createAncestor, commitGeneration, completeOpening, rollGeneration, totemChoices,
} from "../../../src/core/roster.js";

function build() {
  const data = createDefaultSave(1730000000000);
  const deps = { config: defaultGameConfig, rng: createSeededRandom(777001) };
  const preview = rollAncestor(defaultGameConfig, createSeededRandom(20261212));
  createAncestor(data, deps, preview);
  const chars = rollGeneration(defaultGameConfig, createSeededRandom(777));
  commitGeneration(data, chars);
  const totemId = Number((totemChoices(defaultGameConfig)[0] as { id?: unknown } | undefined)?.id ?? 1);
  completeOpening(data, deps, totemId);
  return { data, totemId, chars };
}

function toStorageDump(data: unknown): Record<string, string> {
  const dump: Record<string, string> = {};
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    dump["xxsj_" + k] = JSON.stringify(v);
  }
  return dump;
}

const outDir = fileURLToPath(new URL("./", import.meta.url));
const now = Date.now();

// 主界面（静态暂停，无弹窗）：第1年1月1日，总月数1 < 5，无新功能弹窗；stopGame=true 时间静止
{
  const { data, totemId, chars } = build();
  data.base.year = 1; data.base.month = 1; data.base.day = 1;
  data.base.stopGame = true;
  data.config.outTime = now;
  writeFileSync(outDir + "dump-main.json", JSON.stringify(toStorageDump(data)), "utf8");
  console.log("dump-main totem=" + totemId + " zibei=" + chars.slice(0, 4).join("") + " openIcon=" + JSON.stringify(data.base.openIcon));
}
// 离线窗：第2年1月1日 + outTime 回拨9分钟，载入即触发离线结算窗
{
  const { data } = build();
  data.base.year = 2; data.base.month = 1; data.base.day = 1;
  data.base.stopGame = true;
  data.config.outTime = now - 9 * 60000;
  writeFileSync(outDir + "dump-offline.json", JSON.stringify(toStorageDump(data)), "utf8");
  console.log("dump-offline outTimeAgoMin=9");
}
// 新功能窗：第1年4月28日、openIcon 为空、时间开启，推进到5月即触发 100001「成就」
{
  const { data } = build();
  data.base.year = 1; data.base.month = 4; data.base.day = 28;
  data.base.stopGame = false;
  data.base.openIcon = [];
  data.config.outTime = now;
  writeFileSync(outDir + "dump-newfeature.json", JSON.stringify(toStorageDump(data)), "utf8");
  console.log("dump-newfeature at 1y4m28d");
}
console.log("done");
