import { createDefaultSave, cloneSaveData } from "./defaultSave.js";
import { SAVE_KEYS, saveStorageKey, type SaveKey } from "./saveKeys.js";
import type { KeyValueStorage } from "./storage.js";
import type { RoleInfo1Row, RoleInfo2Row, RoleInfo3Row, SaveData } from "./types.js";

/**
 * 存档仓库：43 分键的读/写/清档基座。
 *
 * - load()：先以默认新档快照为基底，再以存储中的整表字符串覆盖
 *   （非空且非 "undefined" 才覆盖，与原作 load() 一致），
 *   最后执行字段兼容补丁（见 applyCompatPatches）。
 * - saveDirty()：脏检查增量写——逐键 stringify 与缓存比对，
 *   只有变化的分键才写回存储并累加该键的 update 计数（原作 saveData 语义）。
 *   上层以 0.3 秒轮询调用本方法。
 * - clear()：逐键写入空串（非删键）并恢复默认快照（原作 clsData 语义）。
 */
export class SaveStore {
  readonly data: SaveData;
  private readonly defaults: SaveData;
  private readonly jsonCache: Partial<Record<SaveKey, string>> = {};
  private readonly updateCounts: Partial<Record<SaveKey, number>> = {};
  private lastSavedAt: number | null = null;
  private lastWrittenKeys: SaveKey[] = [];

  constructor(
    private readonly storage: KeyValueStorage,
    now: number = Date.now(),
  ) {
    this.defaults = createDefaultSave(now);
    this.data = cloneSaveData(this.defaults);
    for (const key of SAVE_KEYS) this.updateCounts[key] = 1;
  }

  /** 默认快照的只读副本（调用方修改副本不影响仓库）。 */
  getDefaults(): SaveData {
    return cloneSaveData(this.defaults);
  }

  load(): SaveData {
    for (const key of SAVE_KEYS) {
      const raw = this.storage.getItem(saveStorageKey(key));
      if (raw !== null && raw.length > 0 && raw !== "undefined") {
        try {
          const parsed: unknown = JSON.parse(raw);
          (this.data as Record<SaveKey, unknown>)[key] = mergeWithDefaults(
            (this.defaults as Record<SaveKey, unknown>)[key],
            parsed,
          );
        } catch {
          // 损坏的分表回落默认快照，不让单键坏数据阻断整档读取。
          (this.data as Record<SaveKey, unknown>)[key] = cloneValue(
            (this.defaults as Record<SaveKey, unknown>)[key],
          );
        }
      }
    }
    applyCompatPatches(this.data);
    return this.data;
  }

  /** 逐键脏检查增量写；返回本次实际写入的分键列表。 */
  saveDirty(): SaveKey[] {
    const written: SaveKey[] = [];
    for (const key of SAVE_KEYS) {
      const text = JSON.stringify(this.data[key]);
      if (text !== this.jsonCache[key]) {
        this.jsonCache[key] = text;
        this.updateCounts[key] = (this.updateCounts[key] ?? 0) + 1;
        this.storage.setItem(saveStorageKey(key), text);
        written.push(key);
      }
    }
    if (written.length > 0) {
      this.lastSavedAt = Date.now();
      this.lastWrittenKeys = written;
    }
    return written;
  }

  /** 清档：逐键写空串 + 恢复默认快照 + 重置脏检查缓存（下次 saveDirty 全量写回默认档）。 */
  clear(): void {
    for (const key of SAVE_KEYS) {
      this.storage.setItem(saveStorageKey(key), "");
      (this.data as Record<SaveKey, unknown>)[key] = cloneValue(
        (this.defaults as Record<SaveKey, unknown>)[key],
      );
      this.jsonCache[key] = undefined;
      this.updateCounts[key] = 1;
    }
    this.lastSavedAt = null;
    this.lastWrittenKeys = [];
  }

  /** 某分键自仓库创建以来被改写次数（含初始 1）。 */
  getUpdateCount(key: SaveKey): number {
    return this.updateCounts[key] ?? 0;
  }

  getLastSavedAt(): number | null {
    return this.lastSavedAt;
  }

  /** 最近一次 saveDirty 实际写入的分键。 */
  getLastWrittenKeys(): readonly SaveKey[] {
    return this.lastWrittenKeys;
  }

  /** 当前内容是否与已落盘缓存不一致（即存在未保存改动）。 */
  hasUnsavedChanges(): boolean {
    for (const key of SAVE_KEYS) {
      if (JSON.stringify(this.data[key]) !== this.jsonCache[key]) return true;
    }
    return false;
  }
}

function cloneValue<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * 读档兼容合并：以默认值为基底递归补缺失字段，存储值优先，
 * 数组整表保留存储值（原作即整表替换语义），多余字段原样保留。
 */
export function mergeWithDefaults(def: unknown, stored: unknown): unknown {
  if (stored === undefined) return cloneValue(def);
  if (isPlainObject(def) && isPlainObject(stored)) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(def)) {
      out[k] = k in stored ? mergeWithDefaults(def[k], stored[k]) : cloneValue(def[k]);
    }
    for (const k of Object.keys(stored)) {
      if (!(k in out)) out[k] = cloneValue(stored[k]);
    }
    return out;
  }
  return cloneValue(stored);
}

/**
 * 字段兼容补丁：对应原作 addNewData() 的五处历史补丁，外加类型守卫版补缺。
 * 必须幂等：重复调用不改变已符合形状的数据。
 */
export function applyCompatPatches(data: SaveData): void {
  // roleInfo3 行补 gongfaAdd，以及行级缺失字段按模板行补齐。
  const r3Obj = data.roleInfo3.obj as RoleInfo3Row;
  for (const row of Object.values(data.roleInfo3.objs)) {
    for (const k of Object.keys(r3Obj)) {
      if (!(k in row)) (row as Record<string, unknown>)[k] = cloneValue((r3Obj as Record<string, unknown>)[k]);
    }
    if (!isPlainObject(row.gongfaAdd)) row.gongfaAdd = {};
  }
  // roleInfo1 行补 llid 等模板字段（原作 addNewData 末项）。
  const r1Obj = data.roleInfo1.obj as RoleInfo1Row;
  if (!("llid" in r1Obj) || r1Obj.llid === undefined) r1Obj.llid = 0;
  for (const row of Object.values(data.roleInfo1.objs)) {
    for (const k of Object.keys(r1Obj)) {
      if (!(k in row)) (row as Record<string, unknown>)[k] = cloneValue((r1Obj as Record<string, unknown>)[k]);
    }
    if (row.llid === undefined || row.llid === null) row.llid = 0;
  }
  // roleInfo2 行按模板补齐。
  const r2Obj = data.roleInfo2.obj as RoleInfo2Row;
  for (const row of Object.values(data.roleInfo2.objs)) {
    for (const k of Object.keys(r2Obj)) {
      if (!(k in row)) (row as Record<string, unknown>)[k] = cloneValue((r2Obj as Record<string, unknown>)[k]);
    }
  }
  // pmdInfo 累计收支字段：对齐原作 addNewData 的 falsy 双清零（!
  // lsCZc 时 lsCZc/lsCAdd 同时置 0; lsCAdd 为真也不能幸免, 反之亦然由
  // 同一条件覆盖: 任一为假则双清零）。
  if (!data.pmdInfo.lsCZc || !data.pmdInfo.lsCAdd) {
    data.pmdInfo.lsCZc = 0;
    data.pmdInfo.lsCAdd = 0;
  }
  // base.liesou（原作：falsy 时置 0）。
  if (!data.base.liesou) data.base.liesou = 0;
  // sortType 宝物显隐配置：缺失或为非对象（老存档为 number）时重置为默认四格。
  const show = data.sortType.baowuShow as unknown;
  if (!isPlainObject(show) || Object.keys(show).length === 0) {
    data.sortType.baowuShow = { 1: 1, 2: 1, 3: 1, 4: 1 };
    data.sortType.baowuNotShow = { 1: 1, 2: 1, 3: 1, 4: 1 };
  }
  // config.isOpenEffectEmot：缺失（undefined）置 1，显式 0 保留。
  if (data.config.isOpenEffectEmot === undefined || data.config.isOpenEffectEmot === null) {
    data.config.isOpenEffectEmot = 1;
  }
}
