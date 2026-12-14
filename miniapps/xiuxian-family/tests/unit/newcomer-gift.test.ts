/**
 * 新人礼（新档 100k 神源）：只影响默认新档，老存档读回自己的值。
 * 突变验证：把默认值改回 0 → 第 1 条红；若改成「读取时强制补到 100k」→ 第 2 条红。
 */
import { describe, expect, it } from "vitest";
import { createDefaultSave } from "../../src/core/defaultSave.js";
import { SaveStore } from "../../src/core/saveStore.js";
import { MemoryStorage } from "../../src/core/storage.js";
import { saveStorageKey } from "../../src/core/saveKeys.js";

describe("新人礼：新档 100k 神源", () => {
  it("默认新档 base.shenyuan = 100000，43 分键数量不变", () => {
    const data = createDefaultSave(1000);
    expect(data.base.shenyuan).toBe(100_000);
    expect(Object.keys(data).length).toBe(43);
    // 其它资源默认值沿用原作
    expect(data.base.gold).toBe(1000);
    expect(data.base.diamond).toBe(100);
  });

  it("老存档读回自己的神源，不被新默认值覆盖", () => {
    const storage = new MemoryStorage();
    const base = createDefaultSave(1000).base;
    storage.setItem(saveStorageKey("base"), JSON.stringify({ ...base, shenyuan: 7 }));
    const store = new SaveStore(storage, 1000);
    const data = store.load();
    expect(data.base.shenyuan).toBe(7);
  });
});
