import { afterEach, describe, expect, it } from "vitest";
import {
  balanceSnapshot, clearAnjiOnRealmUpEnabled, configureBalance, PLAYABLE_BALANCE, resetBalance,
} from "../../src/core/balance.js";
import { upJingjie } from "../../src/core/settlement.js";
import { addMember, depsWith, newSave } from "./fixture-helpers.js";

afterEach(() => resetBalance());

describe("暗疾：境界提升一级自动清除（PLAYABLE 平衡规则）", () => {
  it("默认关闭（原作口径）；PLAYABLE_BALANCE 开启且配置可校验", () => {
    expect(balanceSnapshot().clearAnjiOnRealmUp).toBe(false);
    expect(clearAnjiOnRealmUpEnabled()).toBe(false);
    configureBalance({ clearAnjiOnRealmUp: true });
    expect(clearAnjiOnRealmUpEnabled()).toBe(true);
    configureBalance({ clearAnjiOnRealmUp: "yes" as unknown as boolean });
    expect(clearAnjiOnRealmUpEnabled()).toBe(false);
    configureBalance(PLAYABLE_BALANCE);
    expect(clearAnjiOnRealmUpEnabled()).toBe(true);
  });

  it("开启后升一级境界：暗疾清零，破境记录照常写入", () => {
    configureBalance({ clearAnjiOnRealmUp: true });
    const data = newSave();
    const deps = depsWith(1);
    const id = addMember(data, { jinjie: 1, exp: 1440, anji: 7, age: 20 }, { isXl: 1, lsUse: 1 });
    const up = upJingjie(data, deps, id);
    expect(up.upNum).toBe(1);
    expect(data.roleInfo1.objs[String(id)].jinjie).toBe(2);
    expect(data.roleInfo1.objs[String(id)].anji).toBe(0);
    expect(data.roleInfo4.roleSp[String(id)]).toContain("|sp1-");
  });

  it("未升境不清暗疾；dry 试算不写盘也不清暗疾", () => {
    configureBalance({ clearAnjiOnRealmUp: true });
    const data = newSave();
    const deps = depsWith(1);
    const id = addMember(data, { jinjie: 1, exp: 1440, anji: 7 }, { isXl: 1, lsUse: 1 });
    const dry = upJingjie(data, deps, id, { dry: true });
    expect(dry.upNum).toBe(1);
    expect(data.roleInfo1.objs[String(id)].jinjie).toBe(1);
    expect(data.roleInfo1.objs[String(id)].anji).toBe(7);
    const id2 = addMember(data, { jinjie: 1, exp: 1439, anji: 5 }, { isXl: 1, lsUse: 1 });
    expect(upJingjie(data, deps, id2).upNum).toBe(0);
    expect(data.roleInfo1.objs[String(id2)].anji).toBe(5);
  });

  it("默认关闭时升境保留暗疾（原作口径逐字不变）", () => {
    const data = newSave();
    const deps = depsWith(1);
    const id = addMember(data, { jinjie: 1, exp: 1440, anji: 7 }, { isXl: 1, lsUse: 1 });
    expect(upJingjie(data, deps, id).upNum).toBe(1);
    expect(data.roleInfo1.objs[String(id)].anji).toBe(7);
  });
});
