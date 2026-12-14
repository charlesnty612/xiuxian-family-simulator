/** 存档导出/导入：43 分键整包、fail-closed 校验、只写存档里出现的键。 */
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "../../src/core/storage.js";
import { createDefaultSave } from "../../src/core/defaultSave.js";
import { saveStorageKey } from "../../src/core/saveKeys.js";
import { exportSave, importSave, parseSaveExport } from "../../src/app/saveTransfer.js";

function seededStorage(): MemoryStorage {
  const storage = new MemoryStorage();
  const save = createDefaultSave(1000);
  storage.setItem(saveStorageKey("base"), JSON.stringify(save.base));
  storage.setItem(saveStorageKey("config"), JSON.stringify(save.config));
  return storage;
}

describe("存档导出/导入", () => {
  it("导出只含存在的分键；导入后逐键读回一致", () => {
    const from = seededStorage();
    const pack = exportSave(from, 2000);
    expect(pack).not.toBeNull();
    expect(pack!.format).toBe("xxsj-save");
    expect(Object.keys(pack!.keys).sort()).toEqual(["base", "config"]);

    const to = new MemoryStorage();
    const r = importSave(to, pack!);
    expect(r).toEqual({ ok: true, written: 2 });
    expect(to.getItem(saveStorageKey("base"))).toBe(from.getItem(saveStorageKey("base")));
  });

  it("空存储导出为 null（不去造一份空档）", () => {
    expect(exportSave(new MemoryStorage(), 1)).toBeNull();
  });

  it("fail-closed：格式/版本/未知分表/坏 JSON 全部整包拒绝", () => {
    const good = exportSave(seededStorage(), 1)!;
    expect(parseSaveExport("").ok).toBe(false);
    expect(parseSaveExport("not json").ok).toBe(false);
    expect(parseSaveExport(JSON.stringify({ ...good, format: "other" })).ok).toBe(false);
    expect(parseSaveExport(JSON.stringify({ ...good, version: 99 })).ok).toBe(false);
    expect(parseSaveExport(JSON.stringify({ ...good, keys: { ...good.keys, hack: "{}" } })).ok).toBe(false);
    expect(parseSaveExport(JSON.stringify({ ...good, keys: { base: "{broken" } })).ok).toBe(false);

    const to = new MemoryStorage();
    const bad = { ...good, keys: { ...good.keys, hack: "{}" } };
    expect(importSave(to, bad).ok).toBe(false);
    expect(to.getItem(saveStorageKey("base"))).toBeNull(); // 拒绝时不落任何键
  });
});
