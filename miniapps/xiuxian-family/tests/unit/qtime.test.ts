import { describe, it, expect } from "vitest";
import { GameSession } from "../../src/app/GameSession.js";
import {
  ACCELERATION_COST_DIAMOND,
  ACCELERATION_DURATION_MS,
} from "../../src/app/GameSession.js";
import { defaultGameConfig } from "../../src/core/configRuntime.js";
import { createSeededRandom } from "../../src/core/random.js";
import type { KeyValueStorage } from "../../src/core/index.js";

class MemStorage implements KeyValueStorage {
  private readonly m = new Map<string, string>();
  getItem(key: string): string | null { return this.m.get(key) ?? null; }
  setItem(key: string, value: string): void { this.m.set(key, value); }
  removeItem(key: string): void { this.m.delete(key); }
}

function makeSession(expired?: () => void) {
  const storage = new MemStorage();
  const session = new GameSession({
    storage,
    config: defaultGameConfig,
    rng: createSeededRandom(42),
    settlement: false,
    onAccelerationExpired: expired,
  });
  session.loadFromStorage();
  // 默认新档为手动暂停，测试统一放行时钟（qTime 本身按暂停不耗另行验证）。
  session.resume("manual");
  return session;
}

describe("P3 qTime 原作口径（WJiasu + XXSJTimefhF.countZxTimeOut）", () => {
  it("购买：扣 10 仙晶、qTime=1_800_000、时钟 2 倍速并落盘", () => {
    const s = makeSession();
    s.data.base.diamond = 25;
    expect(s.tryActivateAcceleration()).toBe(true);
    expect(s.data.base.diamond).toBe(25 - ACCELERATION_COST_DIAMOND);
    expect(s.data.infoOt.qTime).toBe(ACCELERATION_DURATION_MS);
    expect(s.clock.isAccelerated()).toBe(true);
    expect(s.accelerationRemainingMs()).toBe(ACCELERATION_DURATION_MS);
  });

  it("重复购买拦截：qTime>0 时拒绝且不重复扣费", () => {
    const s = makeSession();
    s.data.base.diamond = 100;
    expect(s.tryActivateAcceleration()).toBe(true);
    expect(s.tryActivateAcceleration()).toBe(false);
    expect(s.data.base.diamond).toBe(100 - ACCELERATION_COST_DIAMOND);
    expect(s.data.infoOt.qTime).toBe(ACCELERATION_DURATION_MS);
  });

  it("仙晶不足但神源够：按 1 神源=100 仙晶兑开，扣 10 仙晶后找零 90 并照常开启", () => {
    const s = makeSession();
    s.data.base.diamond = 0;
    s.data.base.shenyuan = 1;
    expect(s.tryActivateAcceleration()).toBe(true);
    expect(s.data.base.shenyuan).toBe(0);
    expect(s.data.base.diamond).toBe(90);
    expect(s.data.infoOt.qTime).toBe(ACCELERATION_DURATION_MS);
    expect(s.clock.isAccelerated()).toBe(true);
  });

  it("余额不足：拒绝且不写 qTime、不改倍率", () => {
    const s = makeSession();
    s.data.base.diamond = ACCELERATION_COST_DIAMOND - 1;
    s.data.base.shenyuan = 0;
    expect(s.tryActivateAcceleration()).toBe(false);
    expect(s.data.infoOt.qTime).toBe(0);
    expect(s.clock.isAccelerated()).toBe(false);
  });

  it("递减：每流逝 1000ms 减 1000，亚秒余量保留", () => {
    const s = makeSession();
    s.data.base.diamond = 10;
    s.tryActivateAcceleration();
    s.advanceMs(1500);
    expect(s.data.infoOt.qTime).toBe(ACCELERATION_DURATION_MS - 1000);
    s.advanceMs(600);
    expect(s.data.infoOt.qTime).toBe(ACCELERATION_DURATION_MS - 2000);
  });

  it("暂停不消耗：manual/timeStop/guide 任一暂停在时 qTime 不动，到期回调在恢复后恰一次", () => {
    let expired = 0;
    const s = makeSession(() => { expired += 1; });
    s.data.base.diamond = 10;
    s.tryActivateAcceleration();
    s.pause("manual");
    s.advanceMs(5000);
    expect(s.data.infoOt.qTime).toBe(ACCELERATION_DURATION_MS);
    s.resume("manual");
    s.pause("guide");
    s.advanceMs(5000);
    expect(s.data.infoOt.qTime).toBe(ACCELERATION_DURATION_MS);
    s.resume("guide");
    s.pause("timeStop");
    s.advanceMs(5000);
    expect(s.data.infoOt.qTime).toBe(ACCELERATION_DURATION_MS);
    s.resume("timeStop");
    // 全清后加速推进到期并恢复 1×，回调恰一次（再多推也不重复）。
    s.data.infoOt.qTime = 2000;
    s.advanceMs(1500);
    expect(s.data.infoOt.qTime).toBe(1000);
    expect(s.clock.isAccelerated()).toBe(true);
    s.advanceMs(1200);
    expect(s.data.infoOt.qTime).toBe(0);
    expect(s.clock.isAccelerated()).toBe(false);
    expect(expired).toBe(1);
    s.advanceMs(5000);
    expect(expired).toBe(1);
  });

  it("读档恢复：同存储新会话载入 qTime>0 时时钟恢复 2 倍速且能倒计时到期", () => {
    const storage = new MemStorage();
    const a = new GameSession({ storage, config: defaultGameConfig, rng: createSeededRandom(7), settlement: false });
    a.loadFromStorage();
    a.data.base.diamond = 10;
    a.tryActivateAcceleration();
    a.data.infoOt.qTime = 3000;
    a.flush();
    const b = new GameSession({ storage, config: defaultGameConfig, rng: createSeededRandom(7), settlement: false });
    b.loadFromStorage();
    b.resume("manual");
    expect(b.accelerationRemainingMs()).toBe(3000);
    expect(b.clock.isAccelerated()).toBe(true);
    b.advanceMs(3200);
    expect(b.data.infoOt.qTime).toBe(0);
    expect(b.clock.isAccelerated()).toBe(false);
  });
});
