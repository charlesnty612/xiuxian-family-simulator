import {
  GameClock,
  SAVE_KEYS,
  SaveStore,
  createSeededRandom,
  createSettlementEvents,
  defaultGameConfig,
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
import { applyEventOption, runDailyEventChain, type EventPacket as CoreEventPacket } from "../core/events/index.js";
import { registerAllDomainEvents } from "../core/events/domain/index.js";
import { emitEvent } from "../ui/shell/eventBus.js";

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
  /** Fires on every rAF frame of the time loop (UI refresh hook, ~60fps). */
  onFrame?: (status: SaveStatus) => void;
  /** Inject the frame loop for tests; defaults to requestAnimationFrame. */
  frame?: (cb: (nowMs: number) => void) => number;
}

export const DEFAULT_SAVE_POLL_MS = 300;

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
            // settleOneDay 只承载每日面（突发链判定 + dayRefresh）；年/月已由上方钩子按新日期结算，
            // 与时钟 year->month->day 序一致；isDeathUp 复位语义在时钟 tick 尾完成，本层不重复。
            settleOneDay({ data: this.store.data, deps, events: this.settlementEvents }, d);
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
              this.settlementEvents.bornIds.length = 0;
              for (const packet of packets) {
                const bound: CoreEventPacket = {
                  ...packet,
                  payload: packet.payload
                    ? {
                        ...packet.payload,
                        // 注入结算器带「当前包」：多步事件的下一步按上一步返回的包结算。
                        onApply: (current: CoreEventPacket, optionId: string) =>
                          applyEventOption({ data: this.store.data, deps, date: this.clock.getDate() }, current, optionId),
                      }
                    : packet.payload,
                };
                emitEvent(bound);
              }
            } catch {
              // 事件链异常不影响每日结算与时间推进；当日出生记录一并清掉，避免异常日次次重发。
              this.settlementEvents.bornIds.length = 0;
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
    this.onFrame = options.onFrame;
    this.frame = options.frame ?? ((cb) => globalThis.requestAnimationFrame(cb));
  }

  get data(): SaveData {
    return this.store.data;
  }

  loadFromStorage(): SaveData {
    const data = this.store.load();
    this.clock.restore({ year: data.base.year, month: data.base.month, day: data.base.day });
    if (data.base.stopGame) this.clock.pause("manual");
    else this.clock.resume("manual");
    return data;
  }

  newGame(): SaveData {
    this.store.clear();
    this.store.saveDirty();
    this.clock.restore({ year: 1, month: 1, day: 1 });
    this.clock.pause("manual");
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
    this.clock.setAccelerated(on);
  }

  advanceMs(dtMs: number): number {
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
