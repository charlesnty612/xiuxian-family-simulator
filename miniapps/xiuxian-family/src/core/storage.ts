/**
 * 本地键值存储适配层接口 + 两种实现。
 * 语义对齐原作 cc.sys.localStorage 的 getItem/setItem：缺失返回 null。
 */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 内存实现：供单元测试与无 DOM 环境使用。 */
export class MemoryStorage implements KeyValueStorage {
  private readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  /** 测试辅助：快照全部键值。 */
  dump(): Record<string, string> {
    return Object.fromEntries(this.map.entries());
  }
}

interface DomStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 浏览器 localStorage 适配层（唯一触碰 DOM 存储的实现，核心逻辑不依赖它）。 */
export class LocalStorageAdapter implements KeyValueStorage {
  constructor(private readonly storage: DomStorageLike) {}

  getItem(key: string): string | null {
    return this.storage.getItem(key);
  }

  setItem(key: string, value: string): void {
    this.storage.setItem(key, value);
  }

  removeItem(key: string): void {
    this.storage.removeItem(key);
  }
}

export function createLocalStorageAdapter(): LocalStorageAdapter {
  return new LocalStorageAdapter(window.localStorage);
}
