/**
 * 自然日重置接线（原作 checkTimeToday → eveDayCz）：GameSession.syncNaturalDay 把跨日重置落到运行时。
 * 覆盖：同日不写、跨日推进签到日序 / 清祖地当日状态、满 8 回卷、缺失 outTime 只补写、未解锁福利不推进 dayy。
 */
import { describe, expect, it } from "vitest";
import { GameSession } from "../../src/app/GameSession.js";
import { MemoryStorage } from "../../src/core/index.js";

const DAY1 = new Date(2026, 11, 15, 10, 0, 0).getTime();
const DAY1_LATE = new Date(2026, 11, 15, 23, 30, 0).getTime();
const DAY2 = new Date(2026, 11, 16, 9, 0, 0).getTime();

function freshSession(storage = new MemoryStorage()): GameSession {
  const s = new GameSession({ storage });
  s.newGame();
  return s;
}

describe("自然日重置接线（GameSession.syncNaturalDay）", () => {
  it("同一自然日：不推进签到日序、不清祖地状态，也不改写 outTime", () => {
    const s = freshSession();
    s.data.config.outTime = DAY1;
    s.data.base.openIcon.push(100002);
    s.data.qiandaoInfo.dayy = 3;
    s.data.zudiInfo.state = 1;
    s.data.zudiInfo.arr = [7];
    expect(s.syncNaturalDay(DAY1_LATE)).toBe(false);
    expect(s.data.qiandaoInfo.dayy).toBe(3);
    expect(s.data.zudiInfo.state).toBe(1);
    expect(s.data.config.outTime).toBe(DAY1);
  });

  it("跨自然日：签到 dayy+1、祖地当日状态清零、活动红点与令奖计数复位，outTime 写为当前时刻", () => {
    const storage = new MemoryStorage();
    const s = freshSession(storage);
    s.data.config.outTime = DAY1;
    s.data.base.openIcon.push(100002);
    s.data.qiandaoInfo.dayy = 1;
    s.data.qiandaoInfo.award[1] = 1;
    s.data.zudiInfo.state = 1;
    s.data.zudiInfo.arr = [3, 4];
    s.data.huodong.infoRed = [1001];
    s.data.lingjiang.now = 9;
    expect(s.syncNaturalDay(DAY2)).toBe(true);
    expect(s.data.qiandaoInfo.dayy).toBe(2);
    expect(s.data.qiandaoInfo.award[1]).toBe(1); // 未满 7 日，已领标记保留
    expect(s.data.zudiInfo.state).toBe(0);
    expect(s.data.zudiInfo.arr).toEqual([]);
    expect(s.data.huodong.infoRed).toEqual([]);
    expect(s.data.lingjiang.now).toBe(0);
    expect(s.data.config.outTime).toBe(DAY2);
    // 已落盘：重新载入仍是跨日后的状态
    const s2 = new GameSession({ storage });
    s2.loadFromStorage();
    expect(s2.data.qiandaoInfo.dayy).toBe(2);
    expect(s2.data.zudiInfo.state).toBe(0);
    expect(s2.data.config.outTime).toBe(DAY2);
    // 再次同日同步不再推进（幂等）
    expect(s2.syncNaturalDay(DAY2 + 3600_000)).toBe(false);
    expect(s2.data.qiandaoInfo.dayy).toBe(2);
  });

  it("签到满 8 日回卷：dayy 7 → 1，并清两类已领标记；未解锁福利（100002）不推进 dayy", () => {
    const s = freshSession();
    s.data.config.outTime = DAY1;
    s.data.base.openIcon.push(100002);
    s.data.qiandaoInfo.dayy = 7;
    s.data.qiandaoInfo.award[1] = 1;
    s.data.qiandaoInfo.award[7] = 1;
    s.data.qiandaoInfo.award2[2] = 1;
    expect(s.syncNaturalDay(DAY2)).toBe(true);
    expect(s.data.qiandaoInfo.dayy).toBe(1);
    expect(s.data.qiandaoInfo.award.every((v) => v === 0)).toBe(true);
    expect(s.data.qiandaoInfo.award2.every((v) => v === 0)).toBe(true);

    const s2 = freshSession();
    s2.data.config.outTime = DAY1;
    s2.data.qiandaoInfo.dayy = 2;
    s2.data.zudiInfo.state = 1;
    expect(s2.syncNaturalDay(DAY2)).toBe(true);
    expect(s2.data.qiandaoInfo.dayy).toBe(2); // 未解锁福利不推进
    expect(s2.data.zudiInfo.state).toBe(0); // 祖地仍重置
  });

  it("outTime 缺失（旧档）：只补写时间戳，不推进日序、不清状态", () => {
    const s = freshSession();
    s.data.config.outTime = 0;
    s.data.base.openIcon.push(100002);
    s.data.qiandaoInfo.dayy = 4;
    s.data.zudiInfo.state = 1;
    expect(s.syncNaturalDay(DAY1)).toBe(false);
    expect(s.data.config.outTime).toBe(DAY1);
    expect(s.data.qiandaoInfo.dayy).toBe(4);
    expect(s.data.zudiInfo.state).toBe(1);
  });
});
