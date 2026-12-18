import { useConst } from "../core/settlement.js";
import {
  GameClock,
  SAVE_KEYS,
  SaveStore,
  createSeededRandom,
  createSettlementEvents,
  defaultGameConfig,
  eveDayCz,
  isSameNaturalDay,
  settleOneDay,
  dayRefresh as settleDayRefresh,
  monthRefresh as settleMonthRefresh,
  yearRefresh as settleYearRefresh,
  type ClockEvents,
  type DayStepProvider,
  type GameConfig,
  type GameDate,
  type KeyValueStorage,
  type PauseReason,
  type RandomSource,
  type SaveData,
  type SaveKey,
  type SettlementEvents,
} from "../core/index.js";
import {
  applyEventOption, runDailyEventChain,
  type EventApplyExtra, type EventPacket as CoreEventPacket,
} from "../core/events/index.js";
import { registerAllDomainEvents } from "../core/events/domain/index.js";
import { aliveMembersOf, checkChengjiu, chengjiuCounters, ensureChengjiu, gameDaysOf } from "../core/chengjiu.js";
import { ensureYoujian, seedShenyuanGiftMail, seedSystemMails } from "../core/youjian.js";
import { settleEnding } from "../core/endings.js";
import { consumeGoalMilestones } from "../core/goals.js";
import { emitEvent } from "../ui/shell/eventBus.js";
import { pushFeed } from "../ui/shell/feedStore.js";
import { celebrate } from "../ui/feedback/store.js";

export interface GameSessionOptions {
  storage: KeyValueStorage;
  dayStepProvider?: DayStepProvider;
  aliveCount?: () => number;
  rng?: RandomSource;
  onDailyRoll?: (roll: number, date: GameDate) => void;
  events?: ClockEvents;
  /** 注入真实配置（默认 defaultGameConfig）；测试可替换为子集配置。 */
  config?: GameConfig;
  /** 关闭日/月/年结算钩子（纯时钟回归时用）；默认开启，变更经 SaveStore 落盘。 */
  settlement?: boolean;
  savePollMs?: number;
  /** Fires after each autosave tick that wrote something (UI refresh hook). */
  onAutosave?: (status: SaveStatus) => void;
  /** Fires once when qTime acceleration expires (shell refreshes buttons/audio cues). */
  onAccelerationExpired?: () => void;
  /** Fires on every rAF frame of the time loop (UI refresh hook, ~60fps). */
  onFrame?: (status: SaveStatus) => void;
  /** Inject the frame loop for tests; defaults to requestAnimationFrame. */
  frame?: (cb: (nowMs: number) => void) => number;
}

export const DEFAULT_SAVE_POLL_MS = 300;

/** 原作加速口径（WJiasu）：耗仙晶 10（资源 2），qTime=1,800,000ms（30 分钟），2 倍速。 */
export const ACCELERATION_COST_DIAMOND = 10;
export const ACCELERATION_DURATION_MS = 1_800_000;

export interface SaveStatus {
  lastSavedAt: number | null;
  lastWrittenKeys: readonly SaveKey[];
  dirty: boolean;
  updateCounts: Record<SaveKey, number>;
}

/**
 * GameSession: SaveStore + GameClock assembly.
 * Business settlement hooks in via events/onDailyRoll in later tasks;
 * this class only loads/restores, advances time, dirty-checks every 300ms.
 */
export class GameSession {
  readonly store: SaveStore;
  readonly clock: GameClock;
  readonly config: GameConfig;
  readonly settlementEvents: SettlementEvents;
  private timer: ReturnType<typeof setInterval> | null = null;
  private rafId: number | null = null;
  private lastFrameMs: number | null = null;
  /** qTime sub-second remainder (ms not yet converted to whole-second decrements). */
  private qRemainderMs = 0;
  /** True when this session owns the accelerated multiplier via qTime (so expiry can restore 1×). */
  private accelManaged = false;
  private readonly onAccelerationExpired?: () => void;
  private readonly savePollMs: number;
  private readonly onAutosave?: (status: SaveStatus) => void;
  private readonly onFrame?: (status: SaveStatus) => void;
  private readonly frame: (cb: (nowMs: number) => void) => number;

  constructor(options: GameSessionOptions) {
    // P1 第二批集成：先把四条领域线的处理器与结算器登记进事件框架（幂等，重复构造/刷新不叠加）。
    // 登记后 type 1/2/3/5/7/8/11/12/19/29 在真机上走领域结算器，不再落到「该事件尚未实现结算」。
    registerAllDomainEvents();
    this.store = new SaveStore(options.storage);
    this.config = options.config ?? defaultGameConfig;
    this.settlementEvents = createSettlementEvents();
    const rng = options.rng ?? createSeededRandom(1);
    const deps = { config: this.config, rng };
    const settleOn = options.settlement ?? true;
    const userEvents = options.events ?? {};
    const events: ClockEvents = settleOn
      ? {
          onYearEnd: (d) => { settleYearRefresh(this.store.data, deps, d, this.settlementEvents); userEvents.onYearEnd?.(d); },
          onMonthEnd: (d) => { settleMonthRefresh(this.store.data, deps, d, this.settlementEvents); userEvents.onMonthEnd?.(d); },
          onDay: (d) => {
            // bornIds 生命周期（P2-C 收口）：每个游戏日开始前清掉上一日残留（dayRefresh 只 append
            // 不重置），结算与事件链都跑完后**不再立即清空**——同日的其它消费者（成就、邮件、
            // 统计）仍能读到本日新生儿，不会拿到空数组。此前在链后立刻 length=0，P2 新增的
            // 同日消费者只能看到空。
            this.settlementEvents.bornIds.length = 0;
            // settleOneDay 只承载每日面（突发链判定 + dayRefresh）；年/月已由上方钩子按新日期结算，
            // 与时钟 year->month->day 序一致；isDeathUp 复位语义在时钟 tick 尾完成，本层不重复。
            const titBefore = Number(this.store.data.shijiaInfo.titId) || 0;
            settleOneDay({ data: this.store.data, deps, events: this.settlementEvents }, d);
            // 自动升阶提示（PLAYABLE_BALANCE.autoPrestige）：把升阶结果写进主屏动态，免得玩家不知道评价阶变了。
            const titAfter = Number(this.store.data.shijiaInfo.titId) || 0;
            if (titAfter > titBefore) {
              const row = this.config.row("lz_clan_title", titAfter) as unknown as { title?: unknown; star?: unknown } | undefined;
              const titleName = typeof row?.title === "string" && row.title.length > 0 ? row.title : ("评价 " + titAfter + " 阶");
              pushFeed({
                kind: "event",
                tone: "gold",
                text: "家族声势达标，评价自动晋升至「" + titleName + "」（" + titAfter + " 阶），升阶奖励已发放",
                windowId: "economy.prestige",
                year: d.year,
                month: d.month,
                day: d.day,
              });
            }
            // P1 集成：事件链挂载（契约 §5）。结算之后跑每日事件链，事件包经壳层总线
            // 交给主界面打开 events.popup；payload.onApply 绑定本会话的 config/rng，
            // 使弹窗走注入结算器（窗口自身亦有确定性回退，绑定在前优先）。
            // 发射失败/抛错不阻断主推进（事件链为展示与选择层，数值根已在 settleOneDay 内）。
            try {
              // ctx.bornIds 传当日出世新生儿（dayRefresh 写入）：链据此先发 type 3 出生公告。
              // 传快照而非原数组引用，链跑完立即清空原数组，避免次日再发同一批公告。
              const packets = runDailyEventChain({
                data: this.store.data, deps, date: d, bornIds: [...this.settlementEvents.bornIds],
              });
              for (const packet of packets) {
                const bound: CoreEventPacket = {
                  ...packet,
                  payload: packet.payload
                    ? {
                        ...packet.payload,
                        // 注入结算器带「当前包」：多步事件的下一步按上一步返回的包结算。
                        onApply: (current: CoreEventPacket, optionId: string, extra?: EventApplyExtra) =>
                          applyEventOption({ data: this.store.data, deps, date: this.clock.getDate() }, current, optionId, extra),
                      }
                    : packet.payload,
                };
                emitEvent(bound);
              }
            } catch {
              // 事件链异常不影响每日结算与时间推进。bornIds 由下一游戏日开头统一清空
              // （见 onDay 首行），这里不再清，避免同日消费者读到空。
            }
            // P2-C 集成：成就每日检查（原作 SJHomeh.checkChengjiuxx 由 cache.cjType 脏标记驱动，
            // 本地不落盘脏标记，改为每个游戏日按存档派生值全量查一次；68 行表，开销可忽略）。
            // 计数器口径：day=累计游戏天数、members=活人数、years=家族年数、welfare=福利领取累计
            // （由签到线在领取成功后写 cjInfo.counters.welfare，此处只取高水位）。
            try {
              ensureChengjiu(this.store.data);
              checkChengjiu(this.store.data, deps, {
                day: gameDaysOf(this.store.data),
                members: aliveMembersOf(this.store.data),
                years: this.store.data.base.year,
                welfare: chengjiuCounters(this.store.data).welfare,
              });
            } catch {
              // 成就检查异常不影响时间推进与当日结算。
            }
            // P2-C 集成：邮件公告播种（原作在 1102 事件前把满足 lz_gonggao 时间窗的公告推入 arr2
            // 并以 yjIds 去重；单机没有远程下发，改为每日按本地表补种，已推过的不会重复）。
            try {
              ensureYoujian(this.store.data);
              seedSystemMails(this.store.data, deps, Date.now());
            } catch {
              // 播种异常不影响推进。
            }
            // 可玩性重做第 3 阶段：家族结局判定（传承＝立族满 100 年；灭族＝无在世成员且无胚胎）。
            // 首次达成会写 base 标记并直开结局窗（payload.openWindow）；标记已存在时 settleEnding 返回 null。
            try {
              const ending = settleEnding(this.store.data, this.config);
              if (ending) {
                emitEvent({
                  type: 32,
                  payload: {
                    title: ending.title,
                    body: ending.body,
                    requiresPlayerChoice: false,
                    options: [],
                    openWindow: "shell.ending",
                    details: { ending: ending.kind, year: ending.year },
                  },
                } as CoreEventPacket);
              }
            } catch {
              // 结局判定异常不影响时间推进与当日结算。
            }
            // 家族目标阶段播报：新达成阶段写一条主屏动态（金调，可点开待办汇总看目标进度）。
            // 老档/新档首次只记基线不播报（consumeGoalMilestones 内处理），标记写 base.goalStage。
            try {
              const arrived = consumeGoalMilestones(this.store.data);
              for (const step of arrived) {
                pushFeed({
                  kind: "event",
                  tone: "gold",
                  text: "家族进入新阶段「" + step.title + "」：" + step.desc,
                  windowId: "shell.todo",
                  year: d.year,
                  month: d.month,
                  day: d.day,
                });
              }
              if (arrived.length > 0) {
                // 与动态流同步的高光播报（1.2 秒金光印章，不阻塞点击；timer 已 unref，Node 测试安全）。
                const lastStep = arrived[arrived.length - 1]!;
                celebrate(
                  "家族新阶段 · " + lastStep.title,
                  arrived.length > 1 ? "连达 " + arrived.length + " 阶，最后：" + lastStep.desc : lastStep.desc,
                );
              }
            } catch {
              // 阶段播报异常不影响时间推进与当日结算。
            }
            userEvents.onDay?.(d);
          },
        }
      : userEvents;
    void settleDayRefresh;
    this.clock = new GameClock({
      date: { year: 1, month: 1, day: 1 },
      dayStepProvider: options.dayStepProvider,
      aliveCount: options.aliveCount ?? (() => Object.keys(this.store.data.roleInfo1.objs).filter((k) => {
        const r = this.store.data.roleInfo1.objs[k];
        return r && !r.death && !(r.embryonic >= 1);
      }).length),
      rng,
      onDailyRoll: options.onDailyRoll,
      events,
    });
    this.savePollMs = options.savePollMs ?? DEFAULT_SAVE_POLL_MS;
    this.onAutosave = options.onAutosave;
    this.onAccelerationExpired = options.onAccelerationExpired;
    this.onFrame = options.onFrame;
    this.frame = options.frame ?? ((cb) => globalThis.requestAnimationFrame(cb));
  }

  get data(): SaveData {
    return this.store.data;
  }

  loadFromStorage(): SaveData {
    const data = this.store.load();
    // 老存档一次性补给：系统邮件「神源补给」附件 神源 100000（已新建档首日不重复发，新人礼自带 100k）。
    const progressed = Number(data.base.year) > 1 || Number(data.base.month) > 1 || Number(data.base.day) > 1;
    if (progressed && seedShenyuanGiftMail(data, Date.now()) > 0) this.store.saveDirty();
    this.clock.restore({ year: data.base.year, month: data.base.month, day: data.base.day });
    if (data.base.stopGame) this.clock.pause("manual");
    else this.clock.resume("manual");
    // 读取时恢复 qTime 加速状态（原作加速剩余落盘在 infoOt.qTime，P3 §5.3）：
    // qTime>0 则时钟倍率恢复 2× 且由本会话托管到期恢复。
    if (data.infoOt.qTime > 0) {
      this.accelManaged = true;
      this.clock.setAccelerated(true);
    }
    return data;
  }

  /**
   * 自然日同步（原作 checkTimeToday → eveDayCz）：页面载入 / 回到前台 / autosave 巡检时调用。
   * - 上次记录时间 config.outTime 与 nowMs 不在同一自然日 → 跨日：签到日序 +1（满 8 回卷）、
   *   清祖地当日状态（zudiInfo.state/arr）、清活动红点、令奖计数归零，并把 outTime 写为 nowMs；
   * - outTime 缺失（旧档/半损档）：只补写时间戳，不推进任何日序；
   * - 同一自然日：不写盘（避免每拍 autosave 误标脏）。
   * 返回 true 表示本次跨入了新自然日。
   */
  syncNaturalDay(nowMs: number = Date.now()): boolean {
    const prev = this.data.config.outTime;
    const prevMs = typeof prev === "number" && Number.isFinite(prev) && prev > 0 ? prev : 0;
    const rolled = prevMs > 0 && !isSameNaturalDay(prevMs, nowMs);
    if (prevMs > 0 && !rolled) return false;
    eveDayCz(this.data, nowMs, rolled);
    this.store.saveDirty();
    return rolled;
  }

  newGame(): SaveData {
    this.store.clear();
    this.store.saveDirty();
    this.clock.restore({ year: 1, month: 1, day: 1 });
    this.clock.pause("manual");
    this.clock.setAccelerated(false);
    this.accelManaged = false;
    this.qRemainderMs = 0;
    this.data.base.stopGame = true;
    return this.data;
  }

  start(): void {
    this.clock.resume("manual");
    this.data.base.stopGame = false;
  }

  pause(reason: PauseReason = "manual"): void {
    this.clock.pause(reason);
    if (reason === "manual") this.data.base.stopGame = true;
  }

  resume(reason: PauseReason = "manual"): void {
    this.clock.resume(reason);
    if (reason === "manual") this.data.base.stopGame = false;
  }

  setAccelerated(on: boolean): void {
    // 外部直设倍率（内部/测试口径）：放弃 qTime 托管，UI 不得用它开启免费无限加速（P3 收口）。
    this.accelManaged = false;
    this.clock.setAccelerated(on);
  }

  /**
   * P3 原作口径加速购买（WJiasu：cost=[2,10] 仙晶 10 → infoOt.qTime=1_800_000ms，
   * 期间日步长减半即 2 倍速）：qTime>0 时拦截且不重复扣费；仙晶<10 时拒绝。
   * openId 100010/总月数 20 的解锁门由壳层 unlock 口径先行校验（JiasuWindow.canActivateAcceleration），
   * 本函数只做资金与重复拦截的最终守卫。成功即落盘并返回 true。
   */
  tryActivateAcceleration(): boolean {
    if (this.data.infoOt.qTime > 0) return false;
    if (!useConst(this.data, [2, ACCELERATION_COST_DIAMOND])) return false;
    this.data.infoOt.qTime = ACCELERATION_DURATION_MS;
    this.accelManaged = true;
    this.qRemainderMs = 0;
    this.clock.setAccelerated(true);
    this.clock.syncToBase(this.data.base);
    this.store.saveDirty();
    return true;
  }

  /** 加速剩余毫秒（infoOt.qTime 的存档口径）。 */
  accelerationRemainingMs(): number {
    const q = this.data.infoOt.qTime;
    return q > 0 ? Math.floor(q) : 0;
  }

  /**
   * qTime 递减（P3 §5.3 原作口径，模块 XXSJTimefhF.countZxTimeOut 核对）：
   * 每流逝 1000ms 真实时间减 1000；yindaoStop/stopGame/timeStop 任一暂停标志在时不递减
   * （暂停期间不消耗、后台页面 rAF 停摆由 dt 缺口天然跳过）。归零时恢复 1× 倍率并回调一次。
   */
  private tickQTime(dtMs: number): void {
    if (this.clock.getPauseReasons().length > 0) return;
    if (!(this.data.infoOt.qTime > 0)) {
      if (this.accelManaged && this.clock.isAccelerated()) {
        this.accelManaged = false;
        this.clock.setAccelerated(false);
        this.onAccelerationExpired?.();
      }
      return;
    }
    this.qRemainderMs += dtMs;
    while (this.qRemainderMs >= 1000 && this.data.infoOt.qTime > 0) {
      this.qRemainderMs -= 1000;
      this.data.infoOt.qTime -= 1000;
      if (this.data.infoOt.qTime <= 0) {
        this.data.infoOt.qTime = 0;
        this.qRemainderMs = 0;
      }
    }
    // 本拍归零即恢复倍率并回调（不等下一帧），UI 与时钟口径一致。
    if (this.data.infoOt.qTime <= 0 && this.accelManaged && this.clock.isAccelerated()) {
      this.accelManaged = false;
      this.clock.setAccelerated(false);
      this.onAccelerationExpired?.();
    }
    this.store.saveDirty();
  }

  advanceMs(dtMs: number): number {
    // qTime 先于日推进递减：到期恢复须赶在当天推进前（原作 countZxTimeOut 与 timeCount 同拍独立）。
    this.tickQTime(dtMs);
    const days = this.clock.tick(dtMs);
    this.clock.syncToBase(this.data.base);
    this.store.saveDirty();
    return days;
  }

  advanceDays(days: number): GameDate[] {
    const visited = this.clock.advanceDays(days);
    this.clock.syncToBase(this.data.base);
    this.store.saveDirty();
    return visited;
  }

  getDate(): GameDate {
    return this.clock.getDate();
  }

  getSaveStatus(): SaveStatus {
    const updateCounts = {} as Record<SaveKey, number>;
    for (const key of SAVE_KEYS) updateCounts[key] = this.store.getUpdateCount(key);
    return {
      lastSavedAt: this.store.getLastSavedAt(),
      lastWrittenKeys: this.store.getLastWrittenKeys(),
      dirty: this.store.hasUnsavedChanges(),
      updateCounts,
    };
  }

  startAutosave(): void {
    this.stopAutosave();
    this.timer = setInterval(() => {
      try {
        // 长开页面跨过午夜时，靠 autosave 巡检触发自然日重置（签到日序 / 祖地当日状态）。
        if (this.syncNaturalDay()) this.onAutosave?.(this.getSaveStatus());
        this.clock.syncToBase(this.data.base);
        const written = this.store.saveDirty();
        if (written.length > 0) this.onAutosave?.(this.getSaveStatus());
      } catch {
        // persistence failure keeps polling; dirty flag stays visible
      }
    }, this.savePollMs);
  }

  stopAutosave(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Real elapsed-time driving: a rAF loop feeds measured dt into clock.tick,
   * so start/pause/accelerate actually move the calendar (the panel's Begin
   * button previously only cleared the pause flag). Paused frames are skipped
   * without consuming banked accumulator time (clock.tick guards dt<=0/paused
   * and lastFrameMs still advances, so resume has no jump).
   */
  startTimeLoop(): void {
    this.stopTimeLoop();
    this.lastFrameMs = null;
    const step = (nowMs: number) => {
      const prev = this.lastFrameMs;
      this.lastFrameMs = nowMs;
      if (prev !== null) {
        this.advanceMs(nowMs - prev);
        this.onFrame?.(this.getSaveStatus());
      }
      this.rafId = this.frame(step);
    };
    this.rafId = this.frame(step);
  }

  stopTimeLoop(): void {
    if (this.rafId !== null) {
      globalThis.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.lastFrameMs = null;
  }

  flush(): SaveKey[] {
    this.clock.syncToBase(this.data.base);
    return this.store.saveDirty();
  }
}
