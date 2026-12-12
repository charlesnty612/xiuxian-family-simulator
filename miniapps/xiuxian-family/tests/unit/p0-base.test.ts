import { describe, expect, it } from "vitest";
import {
  GameClock,
  SAVE_KEYS,
  SaveStore,
  applyCompatPatches,
  createDefaultSave,
  createSeededRandom,
  mergeWithDefaults,
  advanceDate,
  normalizeDate,
  FAST_SPEED_MULTIPLIER,
  type DayStepProvider,
  type GameDate,
} from "../../src/core/index.js";
import { MemoryStorage } from "../../src/core/index.js";
import { GameSession } from "../../src/app/GameSession.js";
import { LocalStorageAdapter } from "../../src/core/index.js";

function fixedStep(cs: number): DayStepProvider {
  return { dayStepCentiseconds: () => cs };
}

function collectEvents() {
  const days: GameDate[] = [];
  const months: GameDate[] = [];
  const years: GameDate[] = [];
  return {
    days, months, years,
    events: {
      onDay: (d: GameDate) => days.push(d),
      onMonthEnd: (d: GameDate) => months.push(d),
      onYearEnd: (d: GameDate) => years.push(d),
    },
  };
}

describe("save keys and defaults", () => {
  it("has exactly 43 keys ending with tjshenwuInfo", () => {
    expect(SAVE_KEYS.length).toBe(43);
    expect(SAVE_KEYS[SAVE_KEYS.length - 1]).toBe("tjshenwuInfo");
    expect(SAVE_KEYS[0]).toBe("sysId");
  });

  it("default save matches original base and config values", () => {
    const d = createDefaultSave(1234567890);
    expect(d.base.gold).toBe(1000);
    expect(d.base.diamond).toBe(100);
    expect(d.base.year).toBe(1);
    expect(d.base.month).toBe(1);
    expect(d.base.day).toBe(1);
    expect(d.base.sec).toBe(1);
    expect(d.base.stopGame).toBe(true);
    expect(d.config.firstTime).toBe(1234567890);
    expect(d.config.guideId).toBe(0);
    expect(d.config.qudao).toBe(99);
    expect(d.shijiaInfo.jzId).toBe(1);
    expect(d.jzttInfo.lv).toBe(1);
    expect(d.roleInfo1.obj.gongfaPos).toEqual([-1, -1, -1, -1, -1, -1]);
    expect(d.embryonicRole.obj.day).toBe(300);
    expect(Object.keys(d.daiBelong.objs).length).toBe(20);
    expect(d.lingjiang.award).toBe(100);
    expect(d.qiandaoInfo.award).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(d.dazhenInfo.lvArr).toEqual([0, 0, 0, 0]);
  });

  it("two default saves are independent deep copies", () => {
    const a = createDefaultSave(1);
    const b = createDefaultSave(1);
    a.base.gold = 5;
    a.roleInfo1.obj.child.push(9);
    expect(b.base.gold).toBe(1000);
    expect(b.roleInfo1.obj.child).toEqual([]);
  });
});

describe("SaveStore dirty-check incremental save", () => {
  it("first saveDirty writes all 43 keys, second writes nothing", () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage, 1000);
    const written = store.saveDirty();
    expect(written.length).toBe(43);
    expect(Object.keys(storage.dump()).length).toBe(43);
    expect(store.saveDirty()).toEqual([]);
    expect(storage.getItem("xxsj_base")).not.toBeNull();
  });

  it("only changed key is rewritten and its update count increments", () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage, 1000);
    store.saveDirty();
    const baseCount = store.getUpdateCount("base");
    const cfgCount = store.getUpdateCount("config");
    store.data.base.gold += 50;
    const written = store.saveDirty();
    expect(written).toEqual(["base"]);
    expect(store.getUpdateCount("base")).toBe(baseCount + 1);
    expect(store.getUpdateCount("config")).toBe(cfgCount);
    expect(JSON.parse(storage.getItem("xxsj_base") as string).gold).toBe(1050);
  });

  it("clear writes empty strings to all keys and restores defaults", () => {
    const storage = new MemoryStorage();
    const store = new SaveStore(storage, 1000);
    store.saveDirty();
    store.data.base.gold = 1;
    store.saveDirty();
    store.clear();
    expect(storage.getItem("xxsj_base")).toBe("");
    expect(store.data.base.gold).toBe(1000);
    const written = store.saveDirty();
    expect(written.length).toBe(43);
    expect(JSON.parse(storage.getItem("xxsj_base") as string).gold).toBe(1000);
  });
});

describe("load compatibility", () => {
  it("merges stored older save with defaults and preserves extra fields", () => {
    const storage = new MemoryStorage();
    storage.setItem("xxsj_base", JSON.stringify({ year: 3, month: 2, day: 15, gold: 777, futureField: 42 }));
    const store = new SaveStore(storage, 1000);
    store.load();
    expect(store.data.base.year).toBe(3);
    expect(store.data.base.gold).toBe(777);
    expect(store.data.base.diamond).toBe(100);
    expect((store.data.base as Record<string, unknown>).futureField).toBe(42);
  });

  it("skips empty and undefined strings, falls back on corrupt JSON", () => {
    const storage = new MemoryStorage();
    storage.setItem("xxsj_base", "");
    storage.setItem("xxsj_config", "undefined");
    storage.setItem("xxsj_shijiaInfo", "{corrupt");
    const store = new SaveStore(storage, 7);
    store.load();
    expect(store.data.base.gold).toBe(1000);
    expect(store.data.config.firstTime).toBe(7);
    expect(store.data.shijiaInfo.jzId).toBe(1);
  });

  it("compat patches fill historical fields and stay idempotent", () => {
    const d = createDefaultSave(1);
    delete (d.roleInfo3.objs as Record<string, unknown>)["1"] ;
    d.roleInfo3.objs["1"] = { id: 1 } as never;
    d.roleInfo1.objs["1"] = { id: 1, xing: "X" } as never;
    (d.pmdInfo as Record<string, unknown>).lsCZc = undefined;
    (d.sortType as Record<string, unknown>).baowuShow = 5;
    applyCompatPatches(d);
    expect((d.roleInfo3.objs["1"] as Record<string, unknown>).gongfaAdd).toEqual({});
    expect((d.roleInfo1.objs["1"] as Record<string, unknown>).llid).toBe(0);
    expect(d.pmdInfo.lsCZc).toBe(0);
    expect(d.sortType.baowuShow).toEqual({ 1: 1, 2: 1, 3: 1, 4: 1 });
    const snapshot = JSON.stringify(d);
    applyCompatPatches(d);
    expect(JSON.stringify(d)).toBe(snapshot);
  });

  it("mergeWithDefaults keeps arrays whole and fills nested gaps", () => {
    const merged = mergeWithDefaults({ a: { b: 1, c: 2 }, arr: [1, 2] }, { a: { b: 9 }, arr: [7] }) as { a: { b: number; c: number }; arr: number[] };
    expect(merged.a).toEqual({ b: 9, c: 2 });
    expect(merged.arr).toEqual([7]);
  });
});

describe("GameClock date math", () => {
  it("advanceDate crosses month and year boundaries", () => {
    expect(advanceDate({ year: 1, month: 1, day: 30 }, 1)).toEqual({ year: 1, month: 2, day: 1 });
    expect(advanceDate({ year: 1, month: 12, day: 30 }, 1)).toEqual({ year: 2, month: 1, day: 1 });
    expect(advanceDate({ year: 1, month: 1, day: 1 }, 360)).toEqual({ year: 2, month: 1, day: 1 });
    expect(advanceDate({ year: 1, month: 1, day: 1 }, 0)).toEqual({ year: 1, month: 1, day: 1 });
  });

  it("normalizeDate clamps and carries overflow days", () => {
    expect(normalizeDate({ year: 1, month: 1, day: 31 })).toEqual({ year: 1, month: 2, day: 1 });
    expect(normalizeDate({ year: 1, month: 13, day: 1 })).toEqual({ year: 1, month: 12, day: 1 });
    expect(normalizeDate({ year: 0, month: 0, day: 0 })).toEqual({ year: 1, month: 1, day: 1 });
  });

  it("month-end and year-end events fire in order over 360 days", () => {
    const c = collectEvents();
    const clock = new GameClock({ events: c.events });
    clock.advanceDays(360);
    expect(c.days.length).toBe(360);
    expect(c.months.length).toBe(12);
    expect(c.years.length).toBe(1);
    expect(c.months[0]).toEqual({ year: 1, month: 2, day: 1 });
    expect(c.years[0]).toEqual({ year: 2, month: 1, day: 1 });
    expect(clock.getDate()).toEqual({ year: 2, month: 1, day: 1 });
  });
});

describe("GameClock pacing, pause and speed", () => {
  it("tick accumulates fractional days from injected step table", () => {
    const clock = new GameClock({ dayStepProvider: fixedStep(15) });
    expect(clock.currentDayIntervalMs()).toBe(150);
    expect(clock.tick(149)).toBe(0);
    expect(clock.getDate()).toEqual({ year: 1, month: 1, day: 1 });
    expect(clock.tick(1)).toBe(1);
    expect(clock.getDate()).toEqual({ year: 1, month: 1, day: 2 });
    expect(clock.tick(300)).toBe(2);
  });

  it("pause reasons are independent: resume(manual) does not clear guide pause", () => {
    const clock = new GameClock({});
    clock.pause("manual");
    clock.pause("guide");
    expect(clock.tick(100000)).toBe(0);
    clock.resume("manual");
    expect(clock.isPaused()).toBe(true);
    expect(clock.tick(100000)).toBe(0);
    clock.resume("guide");
    expect(clock.isPaused()).toBe(false);
    expect(clock.tick(150)).toBeGreaterThanOrEqual(1);
  });

  it("accelerated doubles speed: half interval advances one day", () => {
    const clock = new GameClock({ dayStepProvider: fixedStep(20) });
    clock.setAccelerated(true);
    expect(clock.getSpeedMultiplier()).toBe(FAST_SPEED_MULTIPLIER);
    expect(clock.currentDayIntervalMs()).toBe(100);
    expect(clock.tick(99)).toBe(0);
    expect(clock.tick(1)).toBe(1);
    clock.setAccelerated(false);
    expect(clock.currentDayIntervalMs()).toBe(200);
  });

  it("custom speed multiplier divides the interval", () => {
    const clock = new GameClock({ dayStepProvider: fixedStep(30) });
    clock.setSpeedMultiplier(3);
    expect(clock.currentDayIntervalMs()).toBe(100);
  });
});

describe("injected randomness determinism", () => {
  it("seeded source reproduces the same sequence", () => {
    const a = createSeededRandom(42);
    const b = createSeededRandom(42);
    const seqA = Array.from({ length: 5 }, () => a.next());
    const seqB = Array.from({ length: 5 }, () => b.next());
    expect(seqA).toEqual(seqB);
    for (const v of seqA) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThan(1);
  });

  it("daily rolls consume the injected source in day order", () => {
    const rolls: number[] = [];
    const clock = new GameClock({ rng: createSeededRandom(7), onDailyRoll: (r) => rolls.push(r) });
    clock.advanceDays(5);
    const replay = createSeededRandom(7);
    const expected = Array.from({ length: 5 }, () => replay.next());
    expect(rolls).toEqual(expected);
  });
});

describe("read-back recovery through GameSession", () => {
  it("save then reload from same storage restores date and values", () => {
    const storage = new MemoryStorage();
    const s1 = new GameSession({ storage });
    s1.newGame();
    s1.start();
    s1.data.base.gold = 4242;
    s1.advanceDays(31);
    expect(s1.getDate()).toEqual({ year: 1, month: 2, day: 2 });
    s1.flush();
    const s2 = new GameSession({ storage });
    s2.loadFromStorage();
    expect(s2.data.base.gold).toBe(4242);
    expect(s2.getDate()).toEqual({ year: 1, month: 2, day: 2 });
    expect(s2.clock.isPaused()).toBe(false);
  });

  it("paused state persists through save and reload", () => {
    const storage = new MemoryStorage();
    const s1 = new GameSession({ storage });
    s1.newGame();
    s1.advanceDays(2);
    s1.flush();
    const s2 = new GameSession({ storage });
    s2.loadFromStorage();
    expect(s2.clock.isPaused()).toBe(true);
    expect(s2.getDate()).toEqual({ year: 1, month: 1, day: 3 });
  });

  it("LocalStorageAdapter delegates to injected DOM-like storage", () => {
    const backing = new MemoryStorage();
    const adapter = new LocalStorageAdapter(backing);
    adapter.setItem("k", "v");
    expect(adapter.getItem("k")).toBe("v");
    expect(backing.getItem("k")).toBe("v");
    adapter.removeItem("k");
    expect(adapter.getItem("k")).toBeNull();
  });
});

describe("P0 rework: hook order, pmdInfo double-zero, live time loop", () => {
  it("TIME-002: month-end carry order is monthRefresh then dayRefresh, payloads are the new date", () => {
    const order: string[] = [];
    const monthDates: GameDate[] = [];
    const dayDates: GameDate[] = [];
    const clock = new GameClock({
      date: { year: 1, month: 1, day: 30 },
      events: {
        onMonthEnd: (d) => { order.push("monthRefresh"); monthDates.push(d); },
        onDay: (d) => { order.push("dayRefresh"); dayDates.push(d); },
      },
    });
    clock.advanceDays(1);
    expect(clock.getDate()).toEqual({ year: 1, month: 2, day: 1 });
    expect(order).toEqual(["monthRefresh", "dayRefresh"]);
    expect(monthDates).toEqual([{ year: 1, month: 2, day: 1 }]);
    expect(dayDates).toEqual([{ year: 1, month: 2, day: 1 }]);
  });

  it("TIME-003: year-end carry order is yearRefresh, monthRefresh, dayRefresh, all with new date", () => {
    const order: string[] = [];
    const allDates: GameDate[] = [];
    const clock = new GameClock({
      date: { year: 1, month: 12, day: 30 },
      events: {
        onYearEnd: (d) => { order.push("yearRefresh"); allDates.push(d); },
        onMonthEnd: (d) => { order.push("monthRefresh"); allDates.push(d); },
        onDay: (d) => { order.push("dayRefresh"); allDates.push(d); },
      },
    });
    clock.advanceDays(1);
    expect(clock.getDate()).toEqual({ year: 2, month: 1, day: 1 });
    expect(order).toEqual(["yearRefresh", "monthRefresh", "dayRefresh"]);
    expect(allDates).toEqual([
      { year: 2, month: 1, day: 1 },
      { year: 2, month: 1, day: 1 },
      { year: 2, month: 1, day: 1 },
    ]);
  });

  it("TIME-001: day 29->30 triggers no month/year hook", () => {
    const order: string[] = [];
    const clock = new GameClock({
      date: { year: 1, month: 1, day: 29 },
      events: {
        onYearEnd: () => order.push("yearRefresh"),
        onMonthEnd: () => order.push("monthRefresh"),
        onDay: () => order.push("dayRefresh"),
      },
    });
    clock.advanceDays(1);
    expect(clock.getDate()).toEqual({ year: 1, month: 1, day: 30 });
    expect(order).toEqual(["dayRefresh"]);
  });

  it("pmdInfo patch double-zeroes when lsCZc is falsy even if lsCAdd positive", () => {
    const d = createDefaultSave(1);
    d.pmdInfo.lsCZc = 0;
    d.pmdInfo.lsCAdd = 500;
    applyCompatPatches(d);
    expect(d.pmdInfo.lsCZc).toBe(0);
    expect(d.pmdInfo.lsCAdd).toBe(0);
  });

  it("live time loop: advanceMs moves the calendar only when running", () => {
    const storage = new MemoryStorage();
    const s = new GameSession({ storage, dayStepProvider: fixedStep(15) });
    s.newGame();
    expect(s.advanceMs(100000)).toBe(0);
    expect(s.getDate()).toEqual({ year: 1, month: 1, day: 1 });
    s.start();
    expect(s.advanceMs(150)).toBe(1);
    expect(s.getDate()).toEqual({ year: 1, month: 1, day: 2 });
    expect(s.data.base.day).toBe(2);
    s.pause();
    expect(s.advanceMs(100000)).toBe(0);
    expect(s.getDate()).toEqual({ year: 1, month: 1, day: 2 });
  });

  it("live time loop: accelerated advanceMs advances twice as fast", () => {
    const plain = new GameSession({ storage: new MemoryStorage(), dayStepProvider: fixedStep(20) });
    plain.newGame(); plain.start();
    const fast = new GameSession({ storage: new MemoryStorage(), dayStepProvider: fixedStep(20) });
    fast.newGame(); fast.start(); fast.setAccelerated(true);
    expect(plain.advanceMs(200)).toBe(1);
    expect(fast.advanceMs(200)).toBe(2);
  });
});
