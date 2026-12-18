/**
 * 日/月/年结算钩子（复刻 XXSJTimefhF.timeCount/dayRefresh/monthRefresh/yearRefresh 的可复刻面）。
 * 顺序与基座时钟一致：进位后 yearRefresh → monthRefresh → dayRefresh（新日期）；
 * 突发链在进位后、结算钩子前判定（timeCount 原文 dealTufa2..5 与 day%10==1 链在进位后、三刷新前）。
 * 本层只产数值变更与事件记录（msgs），弹窗/播报文案转换由 P1 UI 面承接；isDeathUp 在 dayRefresh 末尾复位。
 */
import type { SaveData } from "./types.js";
import type { GameDate } from "./clock.js";
import type { SettlementDeps } from "./settlement.js";
import {
  addExp, applyRolePage, getRole1, upJingjie,
  xxGtStage, tufaChainDay, monthLsUseSettle, addLifeRecord,
} from "./settlement.js";
import { WUBI_PAIR_DAY, WUBI_PAIR_MONTHS, checkWubiInfoAdd } from "./wubi.js";
import { autoPrestigeEnabled } from "./balance.js";
import { autoPromotePrestige } from "./prestige.js";

export interface SettlementEvents {
  msgs: Array<{ code: number; payload?: unknown }>;
  tufa: string[];
  lilianDone: number[];
  bornIds: number[];
  yearSnapshots: number[];
}

export function createSettlementEvents(): SettlementEvents {
  return { msgs: [], tufa: [], lilianDone: [], bornIds: [], yearSnapshots: [] };
}

export interface DayContext {
  data: SaveData;
  deps: SettlementDeps;
  events: SettlementEvents;
  /** 已解锁功能图标（原作 getNewOpen 面）；缺省读 base.openIcon。 */
  openIcon?: number[];
}

/** 每日 embryonic 递减/出世、历练天数递减、10日升境扫描、季末跑马灯记账、20日升境播报记账。 */
export function dayRefresh(data: SaveData, deps: SettlementDeps, date: GameDate, events: SettlementEvents): void {
  if (date.month === 12 && date.day === 30) data.base.fatimeCount = date.year;
  // 武比配对（P2-B 集成）：原文 XXSJTimefhF.dayRefresh 首句
  // `12!=o&&6!=o||1!=e||d.checkWubiInfoAdd()` —— 月份为 6 或 12 且 day==1 时尝试补配对，
  // 位于胚胎循环之前。函数自带「未解锁 100015 / 已满 3 组 / 候选不足」三处早退，幂等。
  if (WUBI_PAIR_MONTHS.includes(date.month) && date.day === WUBI_PAIR_DAY) {
    checkWubiInfoAdd(data, deps);
  }
  // 胚胎：先递减，%30==0 发 1120，<=0 出世（删行、embryonic=0、sons 待窗面）。
  for (const k of Object.keys(data.embryonicRole.objs)) {
    const row = data.embryonicRole.objs[k];
    row.day -= 1;
    if (row.day % 30 === 0) events.msgs.push({ code: 1120, payload: row.id });
    if (row.day <= 0) {
      const r = getRole1(data, row.id);
      if (r) r.embryonic = 0;
      delete data.embryonicRole.objs[k];
      events.bornIds.push(row.id);
    }
  }
  // 历练天数递减（归来结算窗面由 lilianSettle 在上层触发；此处只递减并记录归零）。
  for (const row of Object.values(data.lilianInfo.objs)) {
    if (row.days > 0) row.days -= 1;
    if (row.days === 0 && row.finish === 0) events.lilianDone.push(row.id);
  }
  // 每月 10 日升境扫描。
  if (date.day === 10) {
    for (const r3 of Object.values(data.roleInfo3.objs)) {
      const r1 = getRole1(data, r3.id);
      const up = upJingjie(data, deps, r3.id);
      if (up.upNum > 0 && r1) events.msgs.push({ code: 1120, payload: r1.id });
    }
  }
  // 季末（3/6/9/12 月末日）：跑马灯选支 104/105 数值面 + 清季度账。
  if (date.day === 30 && [3, 6, 9, 12].includes(date.month)) {
    const gold = data.base.gold;
    const branch = gold - 6 * (data.pmdInfo.lsZc - data.pmdInfo.lsAdd) >= 0 ? 104 : 105;
    events.msgs.push({ code: 2001, payload: { branch, lsZc: data.pmdInfo.lsZc, lsAdd: data.pmdInfo.lsAdd, gold } });
    data.pmdInfo.lsZc = 0;
    data.pmdInfo.lsAdd = 0;
  }
  // 每月 20 日升境人数播报后清 jjInfo。
  if (date.day === 20) {
    const count = data.pmdInfo.jjInfo.length;
    if (count > 0) {
      events.msgs.push({ code: 2001, payload: { kind: "jj116", count } });
      data.pmdInfo.jjInfo = [];
    }
  }
}

/** 月刷新：先清奇祭冷却，再全体 roleInfo3 灌装四维(setRoleInfoPage 纯加法面)，isXl==1 且 expDay>0 发修，最后月耗顺序结算。 */
export function monthRefresh(data: SaveData, deps: SettlementDeps, date: GameDate, events: SettlementEvents): void {
  void date;
  if (data.jzttInfo.qwTime > 0) data.jzttInfo.qwTime = 0;
  const mult = 1 + ((data.tjshenwuInfo as unknown as Record<string, number>)[1] || 0) / 100;
  const fixed = (data.tjshenwuInfo as unknown as Record<string, number>)[2] || 0;
  void events;
  for (const r3 of Object.values(data.roleInfo3.objs)) {
    applyRolePage(data, r3.gongfaAdd as Record<string, unknown>, r3.id);
    if (r3.isXl === 1 && r3.expDay > 0) addExp(data, deps, r3.id, { mult, fixed });
  }
  monthLsUseSettle(data);
}

/** 年刷新：先清牲祭冷却；roleInfo3 快照(gongfa/baowu 差分→生平 sp3/sp5)；roleInfo1 年龄/stage/驻颜入队。 */
export function yearRefresh(data: SaveData, deps: SettlementDeps, date: GameDate, events: SettlementEvents): void {
  void deps;
  void date;
  if (data.jzttInfo.swTime > 0) data.jzttInfo.swTime = 0;
  const bgx = data.roleInfo5.roleBGX as Record<string, { gf?: number[]; bw?: Record<string, number>; xf?: number }>;
  for (const r3 of Object.values(data.roleInfo3.objs)) {
    const snap = bgx[String(r3.id)] ?? (bgx[String(r3.id)] = {});
    const novelGf: number[] = [];
    const curGf = [...r3.gongfa];
    if (snap.gf) {
      for (const gid of curGf) {
        if (!snap.gf.includes(gid)) {
          const gfInfo = data.gfInfo.objs[String(gid)];
          const row = gfInfo ? deps.config.groupRow("lz_gong_up", gfInfo.id, "gong_id", gfInfo.lv - 1) : undefined;
          if (row) novelGf.push(row.id);
        }
      }
      snap.gf = curGf;
    } else {
      for (const gid of curGf) {
        const gfInfo = data.gfInfo.objs[String(gid)];
        const row = gfInfo ? deps.config.groupRow("lz_gong_up", gfInfo.id, "gong_id", gfInfo.lv - 1) : undefined;
        if (row) novelGf.push(row.id);
      }
      snap.gf = curGf;
    }
    if (novelGf.length > 0) {
      const r1 = getRole1(data, r3.id);
      if (r1) {
        const rec = [3, r1.age, ...novelGf];
        addLifeRecord(data, r1.id, rec);
      }
    }
    const novelBw: number[] = [];
    for (const slot of Object.keys(r3.baowu)) {
      const bid = r3.baowu[slot];
      if (!bid || bid <= 0) continue;
      if (snap.bw) {
        if (snap.bw[slot] !== bid) { novelBw.push(bid); snap.bw[slot] = bid; }
      } else {
        novelBw.push(bid);
        snap.bw = snap.bw || {};
        snap.bw[slot] = bid;
      }
    }
    if (novelBw.length > 0) {
      const r1 = getRole1(data, r3.id);
      if (r1) addLifeRecord(data, r1.id, [5, r1.age, ...novelBw]);
    }
    events.yearSnapshots.push(r3.id);
  }
  let queuedZhuyan = false;
  for (const r1 of Object.values(data.roleInfo1.objs)) {
    if (r1.death) continue;
    if (r1.embryonic) continue;
    if (r1.peak > 0) {
      const snap = bgx[String(r1.id)];
      const xfSame = !!(snap && snap.xf === r1.peak);
      if (!xfSame) {
        (snap ?? (bgx[String(r1.id)] = {} as { gf?: number[]; bw?: Record<string, number>; xf?: number })).xf = r1.peak;
        const xfInfo = data.xFInfo.objs[String(r1.peak)];
        const row = xfInfo ? deps.config.groupRow("lz_peak", xfInfo.id, "id", xfInfo.lv - 1) : undefined;
        if (row) addLifeRecord(data, r1.id, [14, r1.age, row.id]);
      }
    }
    r1.age += 1;
    if (r1.age === 30 && r1.zhuyan === 0) {
      data.infoOt.zyArr.push(r1.id);
      queuedZhuyan = true;
    }
    const ns = xxGtStage(r1.age, r1.zhuyan === 1);
    if (ns !== r1.stage) r1.stage = ns;
  }
  if (queuedZhuyan) events.msgs.push({ code: 2015 });
  events.msgs.push({ code: 2002 });
}

/** 自然日四项重置（eveDayCz）：同自然日不重复由调用方按 checkTimeToday 守卫；outTime 总更新。 */
export function eveDayCz(data: SaveData, nowMs: number, isNewNaturalDay: boolean): boolean { // infoRed 类型兼容见下
  if (isNewNaturalDay) {
    data.lingjiang.now = 0;
    if (data.base.openIcon.includes(100002)) {
      data.qiandaoInfo.dayy += 1;
      if (data.qiandaoInfo.dayy >= 8) {
        data.qiandaoInfo.dayy = 1;
        data.qiandaoInfo.award = [0, 0, 0, 0, 0, 0, 0, 0];
        data.qiandaoInfo.award2 = [0, 0, 0, 0, 0, 0, 0, 0];
      }
    }
    data.huodong.infoRed = [] as unknown[];
    data.zudiInfo.state = 0;
    data.zudiInfo.arr = [];
  }
  data.config.outTime = nowMs;
  return isNewNaturalDay;
}

export function isSameNaturalDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** timeCount 进位后的单日结算总入口：突发链判定 → 年 → 月 → 日（与时钟事件序对齐，由 GameClock onDay 钩子单次调用）。 */
export function settleOneDay(ctx: DayContext, newDate: GameDate): { chain: ReturnType<typeof tufaChainDay>; tufa6Cleared: boolean } {
  const { data, deps, events } = ctx;
  const openIcon = (ctx.openIcon ?? data.base.openIcon) as number[];
  const chain = tufaChainDay(newDate, openIcon);
  let tufa6Cleared = false;
  if (chain.dealTufa6First && chain.tryChain) {
    // dealTufa6 成功（1月1日且已解锁）：清天降三聚合并发 1101(33) 面，短路 dealTufa1。
    if (newDate.month === 1 && newDate.day === 1 && openIcon.includes(100012)) {
      (data.tjshenwuInfo as unknown as Record<string, unknown>).objs = {};
      (data.tjshenwuInfo as unknown as Record<string, number>)[1] = 0;
      (data.tjshenwuInfo as unknown as Record<string, number>)[2] = 0;
      (data.tjshenwuInfo as unknown as Record<string, number>)[3] = 0;
      events.tufa.push("dealTufa6:1101(33)");
      tufa6Cleared = true;
    }
  }
  if (chain.dealTufa1 && !tufa6Cleared) events.tufa.push("dealTufa1:1101(1)");
  // dealTufa2-5 固定日期链（6/6→7、8/8→10、tufaDay→21、3/3→28）只记动作不弹窗。
  if (newDate.month === 6 && newDate.day === 6) events.tufa.push("dealTufa2:1101(7)");
  if (newDate.month === 8 && newDate.day === 8) events.tufa.push("dealTufa3:1101(10)");
  if ([28, 24, 20, 16, 12].includes(newDate.day)) events.tufa.push("dealTufa4:1101(21)");
  if (newDate.month === 3 && newDate.day === 3) events.tufa.push("dealTufa5:1101(28)");
  // 年/月钩子由时钟 advanceOneDay 先行触发，此处仅承载每日面；调用方若直接调用本函数须自行保证顺序。
  dayRefresh(data, deps, newDate, events);
  // 可玩性平衡层：声势达标自动升阶并领奖（默认关闭 = 原作手动点「升阶领奖」）。
  // 放在 dayRefresh 之后，事件/婚礼等当日新增声势要到次日才自动升阶，与手动操作窗口不冲突。
  if (autoPrestigeEnabled()) autoPromotePrestige(data, deps as never);
  return { chain, tufa6Cleared };
}
