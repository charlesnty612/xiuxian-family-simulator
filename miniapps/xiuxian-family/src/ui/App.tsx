import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { GameSession } from "../app/GameSession.js";
import { LocalStorageAdapter, createDefaultSave } from "../core/index.js";
import type { SaveData } from "../core/index.js";
import { subscribeEvents } from "./shell/eventBus.js";
import { DomainBar, type DomainBarItem } from "./shell/DomainBar.js";
import { DomainMenu } from "./shell/DomainMenu.js";
import { EventFeed } from "./shell/EventFeed.js";
import { FamilyMap } from "./shell/FamilyMap.js";
import { computeOfflineAward, markOfflineHandled, shouldTriggerOffline } from "./shell/offline.js";
import { buildWindowIndex, collectWindows, totemEntryWindow } from "./shell/registry.js";
import { ResourceBar } from "./shell/ResourceBar.js";
import { getResourceView, getTotemView } from "./shell/resources.js";
import { TimeControls } from "./shell/TimeControls.js";
import { WindowLayer } from "./shell/WindowLayer.js";
import { countBlockingWindows, countModalWindows, hasOpenWindow, pushWindow, removeWindow, replaceWindow } from "./shell/windowStack.js";
import { detectUnlocks, totalMonths } from "./shell/unlock.js";
import { activateAccelerationVia, familySummary, isOpeningCompleted, mainGoalChip, shouldAutoStartTimeAfterGuideEnd, shouldOpenStartWizard, shouldShowStartHint } from "./shell/hostRules.js";
import { createSeededRandom } from "../core/random.js";
import { checkWubiInfoAdd } from "../core/wubi.js";
import { unlockMonthsFor } from "../core/balance.js";
import type { WindowContext, WindowInstance } from "./shell/types.js";
import {
  DOMAINS,
  WELFARE_DOMAIN,
  WELFARE_KEY,
  domainOfWindow,
  featureWhereText,
  firstOpenEntry,
  nextLockedEntry,
  resolveDomainEntries,
  splitDomainTabs,
  unlockConditionText,
  windowIdForAnchor,
  type DomainEntry,
  type DomainKey,
} from "./shell/domains.js";
import { badgeForDomain, badgeForWindow, computeBadges, type BadgeCounts } from "./shell/badges.js";
import { breakthroughSignText, deriveFeedItems, deriveMajorBreakthroughs, deriveMinorBreakthroughs, snapshotOf, type FeedSnapshot } from "./shell/feedDerive.js";
import { clearFeed, pushFeed, pushFeedAll } from "./shell/feedStore.js";
import { shouldSilenceEvent, silentFeedItem } from "./shell/eventSilence.js";
import { autoPickFeedItem, runAutoPick, shouldAutoPick } from "./shell/autoPick.js";
import { baowuStockOf, diffBaowuGains, highGradeGains } from "./windows/events/baowuGain.js";
import type { ApplyEventResult, EventPacket as CoreEventPacket } from "../core/events/types.js";
import { useGlobalShortcuts } from "./shell/shortcuts.js";
import { readUiPrefs, updateUiPrefs, useUiPrefs } from "./shell/uiPrefs.js";
import { estimateMonthlyNetGold } from "./shell/income.js";
import { activateTriggeredGuides, advanceCurrentGuide, advanceGuideOnAction, advanceGuideOnTimeResume, advanceGuideOnWindowClose, currentGuide, GUIDE_GROUP1_DONE, guideAwaitingTimeResume, skipAllGuides, skipGuideGroup, timeTogglePlan, type GuideWindowContext } from "./guide/index.js";
import { GuideLayer } from "./guide/GuideLayer.js";
import { isShellTargetAnchor, windowIdForTargetAnchor } from "./guide/windowTargets.js";
import { FeedbackHost, celebrate, pushBreakthrough, resetFeedback, toast } from "./feedback/index.js";
import { WindowHelpButton } from "./shell/WindowHelpButton.js";
import { triggerEventBackdrop } from "./windows/events/eventBackdrop.js";
import { clearLilianPickCache } from "./windows/LilianWindow.js";
import { noteAudioVisibility, playSfx, syncAudioSettings, unlockAudio } from "./audio/index.js";
import { Glyph, formatNumber } from "./components/index.js";

/**
 * 主界面（P1 壳层 · V2 导航归一）：资源条、时间条、家谱地图 + 家族动态流、底部 5 域导航与窗口层。
 *
 * V2 改动：
 * - 顶栏与底栏都不再有「更多」：右上角只有「消息/福利（总红点）+ 设置」；
 *   底部固定 5 个一级域（家族 / 修炼 / 产业 / 宝库 / 外界），域内用窗口标题条下的页签切换子系统；
 * - 全站待办红点由 `badges.ts` 只读计算（节流刷新，不逐帧重算）；
 * - 主屏家谱底部浮置家族动态流（存档快照差分推导，不新增存档字段）。
 *
 * 业务窗口由各线注册表经 import.meta.glob 发现，本文件不写死任何业务窗口清单。
 */

const windowModules = import.meta.glob("./windows/*.registry.tsx", { eager: true });
const ALL_WINDOWS = collectWindows(windowModules as unknown as Record<string, unknown>);
const WINDOWS_BY_ID = buildWindowIndex(ALL_WINDOWS);
/**
 * 已注册功能栏入口的 openId 集合（P2-A §6.2）：解锁弹窗只对「真的有入口」的功能弹，
 * 避免出现玩家点不到的空承诺（openIcon 登记口径不变）。
 */
const REGISTERED_ENTRY_OPEN_IDS: ReadonlySet<number> = new Set(
  ALL_WINDOWS
    .map((w) => w.entry?.openId)
    .filter((v): v is number => typeof v === "number"),
);

interface PendingNewFeature {
  openId: number;
  name: string;
  num: number;
  /** lz_open.des 功能简介（可为空串）。 */
  des: string;
  /** 解锁后的入口位置（featuresWhereText，可为空串）。 */
  where: string;
}

/** 根容器内联只保留定位与列布局；底色与字体交给 shell.css。 */
const rootStyle: CSSProperties = {
  position: "fixed", inset: 0, display: "flex", flexDirection: "column",
};

/** 红点 / 净增率的刷新节流：时钟逐帧 bump，这里最多每 800ms 重算一次。 */
const BADGE_THROTTLE_MS = 800;

export default function App() {
  const sessionRef = useRef<GameSession | null>(null);
  const [session, setSession] = useState<GameSession | null>(null);
  const [tick, setTick] = useState(0);
  void tick;
  const [stack, setStack] = useState<WindowInstance[]>([]);
  const [badges, setBadges] = useState<BadgeCounts | null>(null);
  const [netGold, setNetGold] = useState<number | null>(null);
  const hiddenAtRef = useRef<number | null>(null);
  const offlineHandledForRef = useRef<number | null>(null);
  const attemptedZhuyanRef = useRef<string | null>(null);
  const pendingNewFeatureRef = useRef<PendingNewFeature[]>([]);
  const audioUnlockedRef = useRef(false);
  const badgeStampRef = useRef(0);
  const badgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const badgeStackRef = useRef<WindowInstance[]>(stack);
  const feedSnapRef = useRef<FeedSnapshot | null>(null);
  const netGoldRef = useRef<number | undefined>(undefined);
  /** V2.1：界面偏好（localStorage 键 xiuxian_ui_prefs_v1，不碰存档）。 */
  const prefs = useUiPrefs();
  /** V2.1：家谱回中信号（快捷键 R）；数值变化一次触发一次。 */
  const [recenterSignal, setRecenterSignal] = useState(0);
  /** 底栏域功能选择列表当前打开的域（null = 关闭）。 */
  const [domainMenuKey, setDomainMenuKey] = useState<DomainKey | null>(null);
  /** V2.1：资源条正向增量飘字（上一帧取值 + 当前飘字 + 批次号）。 */
  const resourcePrevRef = useRef<Record<string, number>>({});
  const [floats, setFloats] = useState<Partial<Record<string, string>>>({});
  const [floatSeq, setFloatSeq] = useState(0);
  const floatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const bump = useCallback((): void => {
    setTick((t) => t + 1);
  }, []);

  const openWindow = useCallback((id: string, payload?: unknown): boolean => {
    if (!WINDOWS_BY_ID.has(id)) return false;
    setStack((prev) => pushWindow(prev, id, payload));
    return true;
  }, []);

  /**
   * 域内切换 / 底部域入口：栈顶已是某个域的子系统窗口时就地替换（不叠层、不触发关窗引导），
   * 否则压一个新窗口。
   */
  const switchDomainWindow = useCallback((windowId: string): void => {
    if (!WINDOWS_BY_ID.has(windowId)) return;
    setStack((prev) => {
      const top = prev[prev.length - 1];
      if (top) {
        const desc = WINDOWS_BY_ID.get(top.descriptorId);
        if (desc && desc.layer !== "popup" && domainOfWindow(top.descriptorId) !== null) {
          return replaceWindow(prev, top.instanceId, windowId, undefined);
        }
      }
      return pushWindow(prev, windowId, undefined);
    });
  }, []);

  /**
   * 打开开局向导（幂等）：用函数式更新在栈内判重，
   * 避免同一帧里两次 effect 各 push 一次，出现叠两层的开局窗。
   */
  const openStartWizard = useCallback((): void => {
    if (!WINDOWS_BY_ID.has("roster.startWizard")) return;
    setStack((prev) => (hasOpenWindow(prev, "roster.startWizard") ? prev : pushWindow(prev, "roster.startWizard", undefined)));
  }, []);

  const mutateData = useCallback(
    (fn: (data: SaveData) => void): void => {
      const s = sessionRef.current;
      if (!s) return;
      fn(s.data);
      s.flush();
      bump();
    },
    [bump],
  );

  /** 暂停 / 继续（时间条按钮与快捷键空格共用同一入口）。 */
  const togglePause = useCallback((): void => {
    const s = sessionRef.current;
    if (!s) return;
    const manualPaused = s.clock.getPauseReasons().includes("manual");
    const plan = timeTogglePlan(s.data, manualPaused, guideContextRef.current);
    if (plan === "pause") {
      s.pause("manual");
      bump();
      return;
    }
    if (plan === "resume") {
      s.resume("manual");
      bump();
      return;
    }
    // 第 59 批：步 13 边界——玩家在步 11/12 先点了「继续」时按钮已是「暂停」，再点一次同样按文案收口并让时间流动。
    // 第 56 批：玩家真点了「继续」就收口引导（guideId 置 1000），引导层卸载后即释放 guide 暂停，时间立刻开始流动。
    if (manualPaused) s.resume("manual");
    let ended = false;
    mutateData((data) => {
      ended = advanceGuideOnTimeResume(data, guideContextRef.current);
    });
    if (ended) toast("引导完成，时间开始流动。", "info");
    bump();
  }, [bump, mutateData]);

  /**
   * 关窗（原作「关窗即继续」）：组2..6 的关闭类步骤在这里收口。
   * 上下文必须在 removeWindow 之前取——gated 组依赖目标窗仍在栈上，先算 ctxBefore 再移除。
   */
  const closeInstance = useCallback(
    (instanceId: number, descriptorId?: string): void => {
      if (descriptorId) {
        const ctxBefore: GuideWindowContext = {
          openWindowIds: stack.map((d) => d.descriptorId),
          eventTypes: stack
            .map((d) => (d.payload as { type?: unknown } | null)?.type)
            .filter((t): t is number => typeof t === "number"),
        };
        mutateData((data) => {
          advanceGuideOnWindowClose(data, descriptorId, ctxBefore);
        });
      }
      setStack((prev) => removeWindow(prev, instanceId));
    },
    [mutateData, stack],
  );

  const handleReset = useCallback((): void => {
    const s = sessionRef.current;
    if (!s) return;
    s.newGame();
    setStack([]);
    pendingNewFeatureRef.current = [];
    attemptedZhuyanRef.current = null;
    offlineHandledForRef.current = null;
    hiddenAtRef.current = null;
    feedSnapRef.current = null;
    resourcePrevRef.current = {};
    if (floatTimerRef.current) {
      clearTimeout(floatTimerRef.current);
      floatTimerRef.current = null;
    }
    setFloats({});
    clearFeed();
    resetFeedback();
    clearLilianPickCache();
    bump();
  }, [bump]);

  const ctxFor = useCallback(
    (instance: WindowInstance): WindowContext => {
      const s = sessionRef.current;
      return {
        data: s ? s.data : createDefaultSave(),
        mutate: (fn) => mutateData(() => fn()),
        close: () => closeInstance(instance.instanceId, instance.descriptorId),
        open: (id, payload) => {
          openWindow(id, payload);
        },
        payload: instance.payload,
        refresh: () => bump(),
        requestReset: handleReset,
        // 原作 WJiasu 口径的加速购买：成功扣费才刷新（失败由窗口自己给反馈）。
        activateAcceleration: () => activateAccelerationVia(() => sessionRef.current, bump),
        /**
         * 引导动作收口（组2..6 的动作步：婚礼档 / 强化灵根 / 一键分配 / 奇物祭 / 升阶）。
         * 上下文按「当前仍在栈上」算（与 closeInstance 的 ctxBefore 同口径）：动作发生在窗口内部，
         * 目标窗仍在栈上，gated 组不会被门控掉。窗口只报信号，进度一律在这里 mutate + flush + bump。
         */
        guideAction: (signal) => {
          const ctxBefore: GuideWindowContext = {
            openWindowIds: stack.map((d) => d.descriptorId),
            eventTypes: stack
              .map((d) => (d.payload as { type?: unknown } | null)?.type)
              .filter((t): t is number => typeof t === "number"),
          };
          mutateData((data) => advanceGuideOnAction(data, signal, ctxBefore));
        },
        // 第 48 批：多步事件换屏（缘分相遇→婚礼）时把当前屏的包回写窗口栈，外壳关闭钮锚点才看得到最新阶段。
        updatePayload: (payload) => {
          setStack((prev) => prev.map((inst) => (inst.instanceId === instance.instanceId ? { ...inst, payload } : inst)));
        },
      };
    },
    [bump, closeInstance, handleReset, mutateData, openWindow, stack],
  );

  const checkOffline = useCallback((): boolean => {
    const s = sessionRef.current;
    if (!s) return false;
    const stamp = hiddenAtRef.current ?? (typeof s.data.config.outTime === "number" ? s.data.config.outTime : 0);
    if (!stamp) return false;
    if (offlineHandledForRef.current === stamp) return false;
    const elapsedMs = Date.now() - stamp;
    const guidePaused = s.clock.getPauseReasons().includes("guide");
    if (!shouldTriggerOffline({ elapsedMs, guideId: s.data.config.guideId, year: s.data.base.year, guidePaused })) return false;
    offlineHandledForRef.current = stamp;
    const award = computeOfflineAward(elapsedMs);
    // 返工⑧：消费离开时刻，同一段离开只入账一次（刷新/重复 visibilitychange 不会再触发）。
    markOfflineHandled(s.data, Date.now());
    s.flush();
    s.pause("timeStop");
    const opened = openWindow("shell.offline", award);
    if (!opened) s.resume("timeStop");
    return opened;
  }, [openWindow]);

  useEffect(() => {
    const s = new GameSession({
      storage: new LocalStorageAdapter(window.localStorage),
      onAutosave: () => bump(),
      onFrame: () => bump(),
    });
    s.loadFromStorage();
    const prevOutTime = typeof s.data.config.outTime === "number" && s.data.config.outTime > 0 ? s.data.config.outTime : 0;
    // 原作 checkTimeToday → eveDayCz：载入时先做自然日同步（跨日则推进签到日序、清祖地当日状态）。
    s.syncNaturalDay();
    // syncNaturalDay 会把 outTime 写成当前时刻；离线奖励仍需按「上次存档时刻」判定，先留给 hiddenAtRef。
    if (hiddenAtRef.current === null && prevOutTime > 0) hiddenAtRef.current = prevOutTime;
    sessionRef.current = s;
    setSession(s);
    syncAudioSettings(s.data.config);
    s.startAutosave();
    s.startTimeLoop();
    const onVisibility = (): void => {
      const hidden = document.visibilityState === "hidden";
      noteAudioVisibility(hidden);
      if (hidden) {
        const now = Date.now();
        hiddenAtRef.current = now;
        s.data.config.outTime = now;
        s.flush();
      } else {
        if (s.syncNaturalDay()) bump();
        checkOffline();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    checkOffline();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      s.stopAutosave();
      s.stopTimeLoop();
      s.flush();
      if (sessionRef.current === s) sessionRef.current = null;
    };
  }, [bump, checkOffline]);

  useEffect(() => {
    return subscribeEvents((packet) => {
      // P2-C 集成：事件包可以指定「直开窗」。原作有少数事件不走 1102 分发、直接开自己的窗口
      // （天降神物 33 → WTianjiangshenwu，tianjiangGodItem 直开窗）。这里按包上的
      // payload.openWindow 打开对应窗口；窗口不存在或没指定时仍走通用 events.popup。
      const target = (packet.payload as { openWindow?: unknown } | undefined)?.openWindow;
      const id = typeof target === "string" && target !== "" ? target : "events.popup";
      // V2.1 §1 普通事件静默化：自动型包（处理器阶段已落盘）在开启偏好后不弹窗，
      // 改写一条主屏动态；抉择包 / 直开窗 / 关键高光包照常弹窗。
      // 开局引导未走完（guideId < 1000）时不静默，避免引导里「关闭事件窗」那类步骤等不到窗口。
      const s = sessionRef.current;
      const guidesSettled = s ? Number(s.data.config.guideId) >= GUIDE_GROUP1_DONE : false;
      // V2.2 事件自动选择：开着偏好时，抉择事件直接按规则结算，不弹窗、不停表。
      // 结算走会话注入的 onApply（与弹窗同一条 applyEventOption）；引导要玩家自己点的两族事件
      // （组2 缘分 type 1 / 组4 孕育 type 3）与开局引导期不自动，免得把引导步骤跳过去。任一步没写盘或抛错，
      // 就落到下面的常规弹窗，让玩家自己改选。
      /** 回退弹窗要开的包：自动选择跑到中途没落定时，开「停下来的那一屏」而不是首包
       *  （首包已进结算器的幂等闸，重开它只会显示「该事件已结算」）。 */
      let openPacket: unknown = packet;
      const uiPrefsNow = readUiPrefs();
      if (s && shouldAutoPick(packet, { enabled: uiPrefsNow.autoPickEvents, data: s.data, preferredTier: uiPrefsNow.autoPickTier })) {
        const injected = (packet.payload as { onApply?: (p: CoreEventPacket, id: string) => ApplyEventResult } | undefined)?.onApply;
        if (typeof injected === "function") {
          // 与弹窗同一份高光口径：结算前后差分 4 品以上宝物。
          const stockBefore = baowuStockOf(s.data);
          const outcome = runAutoPick(packet as unknown as CoreEventPacket, injected, { preferredTier: uiPrefsNow.autoPickTier });
          if (outcome.failed && outcome.error !== undefined) console.error("[events.autoPick] settlement threw", outcome.error);
          if (outcome.ok) {
            s.flush();
            bump();
            const gains = highGradeGains(diffBaowuGains(stockBefore, s.data));
            if (gains.length > 0) {
              const top = gains[0];
              celebrate("获得 " + top.name, top.pin + " 品重宝入库" + (gains.length > 1 ? "（另 " + (gains.length - 1) + " 件）" : ""));
              playSfx("award");
            }
            const item = autoPickFeedItem(packet as unknown as CoreEventPacket, outcome, s.getDate());
            if (item) pushFeed(item);
            return;
          }
          if (outcome.steps > 0) openPacket = outcome.packet;
        }
      }
      if (s && shouldSilenceEvent(packet, { silentEvents: readUiPrefs().silentEvents && guidesSettled })) {
        const item = silentFeedItem(packet, s.getDate());
        if (item) pushFeed(item);
        bump();
        return;
      }
      if (!openWindow(id, openPacket)) openWindow("events.popup", openPacket);
    });
  }, [bump, openWindow]);

  const modalCount = countModalWindows(stack, WINDOWS_BY_ID);
  /**
   * V2.1「看面板时保持时间流动」：开启后只有强制阻塞窗口（弹窗层 / 不可关闭）才暂停时钟，
   * 普通面板照常流动；关闭时维持原口径（任何窗口都暂停）。
   */
  const blockingCount = countBlockingWindows(stack, WINDOWS_BY_ID);
  const timeStopCount = prefs.keepTimeFlow ? blockingCount : modalCount;
  // 引导窗口上下文（返工①②③）：组2..6 只在对应目标窗真实打开时激活与展示，
  // 事件窗用 payload.type 区分缘分(1)/孕育(3)，其余组用注册表 id。
  const guideContext: GuideWindowContext = {
    openWindowIds: stack.map((inst) => inst.descriptorId),
    eventTypes: stack
      .map((inst) => (inst.payload as { type?: unknown } | null)?.type)
      .filter((t): t is number => typeof t === "number"),
    // 第 57 批：当前事件弹窗是否带可选项（出生公告 options=[] 与孕育窗同为 type 3；第 4 组第 1 步只属于孕育窗）。
    eventChoice: stack.some((inst) => {
      if (inst.descriptorId !== "events.popup") return false;
      const inner = (inst.payload as { payload?: { options?: unknown } } | null)?.payload;
      return Array.isArray(inner?.options) && inner.options.length > 0;
    }),
  };
  // 第 60 批：引导停在「让时间流动」的动作步（组 1 末步）时，时间条按钮按「继续」显示——
  // 玩家若在步 11/12 提前解除了 manual，步 13 按钮不再显示与文案相反的「暂停」（点击仍按 timeTogglePlan 收口）。
  const guideResumePending = session ? guideAwaitingTimeResume(session.data, guideContext) : false;
  const guideContextSig = (guideContext.openWindowIds ?? []).join(",") + "|" + (guideContext.eventTypes ?? []).join(",") + "|" + (guideContext.eventChoice ? "1" : "0");
  const guideActivatedRef = useRef<string>("");
  useEffect(() => {
    const s = sessionRef.current;
    if (!s || !session) return;
    const sig = [s.data.config.guideId, s.data.yindao.yindao2, s.data.yindao.yindao3, s.data.yindao.yindao4, s.data.yindao.yindao5, s.data.yindao.yindao6, guideContextSig].join(":");
    if (guideActivatedRef.current === sig) return;
    guideActivatedRef.current = sig;
    let changed = false;
    mutateData((data) => { changed = activateTriggeredGuides(data, guideContext) !== null; });
    if (changed) guideActivatedRef.current = "";
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, mutateData, tick, guideContextSig]);

  useEffect(() => {
    const s = sessionRef.current;
    if (!s || !session) return;
    if (timeStopCount > 0) s.pause("timeStop");
    else s.resume("timeStop");
  }, [timeStopCount, session]);

  // P1 集成：base.sec 回写真实日步长（厘秒）。步长由时钟的 DayStepProvider 按当前
  // 活人数给出（NumcdDayStepProvider 的真实 lz_numcd 档），与时间推进读取的同一口径；
  // 每次渲染按最新人数复算并写入存档（仅当变化，避免无谓脏标记），供存档与调试读数。
  useEffect(() => {
    const s = sessionRef.current;
    if (!s || !session) return;
    const next = s.clock.currentDayStepCentiseconds();
    if (s.data.base.sec !== next) {
      s.data.base.sec = next;
      s.flush();
    }
  });

  // 从实际存档状态推导的派生值（不使用只在首次挂载设置的初始文案，刷新后仍与存档一致）。
  const dateNow = session ? session.getDate() : { year: 1, month: 1, day: 1 };
  const totemView = session ? getTotemView(session.data, session.config) : undefined;
  // 开局是否真的走完（有真实老祖行且三页已收口）。只看 jzId>0 会被默认档的占位值 1 骗到，
  // 改由 hostRules.isOpeningCompleted 用「jzId 指向真实成员 + guideId>=1」判定（本文件不再自算口径）。
  const openingCompleted = session ? isOpeningCompleted(session.data) : false;
  const zyArr = session ? session.data.infoOt.zyArr ?? [] : [];
  const zyCount = zyArr.length;
  const zySig = zyArr.join(",");
  const monthsNow = totalMonths(dateNow.year, dateNow.month);
  const openIconSig = session ? (session.data.base.openIcon ?? []).join(",") : "";
  const stackEmpty = stack.length === 0;
  const accelRemainingMs = session ? session.accelerationRemainingMs() : 0;

  // ---------- V2：全站红点 + 灵石月净增率（带 trailing 补刷的节流重算，纯只读） ----------
  useEffect(() => {
    const s = sessionRef.current;
    if (!s || !session) return;
    const recompute = (): void => {
      badgeStampRef.current = Date.now();
      try {
        setBadges(computeBadges(s.data, { config: s.config, rng: createSeededRandom(20261213) }));
      } catch {
        // 红点链路绝不把壳层打崩
      }
      try {
        const net = estimateMonthlyNetGold(s.data, s.config).net;
        netGoldRef.current = net;
        setNetGold(net);
      } catch {
        // 估算失败就不显示净增率
      }
    };
    const stackChanged = badgeStackRef.current !== stack;
    badgeStackRef.current = stack;
    const elapsed = Date.now() - badgeStampRef.current;
    if (badgeTimerRef.current) {
      clearTimeout(badgeTimerRef.current);
      badgeTimerRef.current = null;
    }
    // 开窗/关窗立即重算；高频 tick 节流并安排 trailing 补刷，避免暂停后红点永久滞后。
    if (stackChanged || elapsed >= BADGE_THROTTLE_MS) {
      recompute();
      return;
    }
    badgeTimerRef.current = setTimeout(() => {
      badgeTimerRef.current = null;
      recompute();
    }, BADGE_THROTTLE_MS - elapsed);
    return () => {
      if (badgeTimerRef.current) {
        clearTimeout(badgeTimerRef.current);
        badgeTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, tick, stack]);

  // ---------- V2：主屏家族动态流（存档快照差分，不新增存档字段） ----------
  useEffect(() => {
    const s = sessionRef.current;
    if (!s || !session) return;
    const next = snapshotOf(s.data);
    const prev = feedSnapRef.current;
    feedSnapRef.current = next;
    if (!prev) return;
    const items = deriveFeedItems(prev, next, s.data, s.config, { netGold: netGoldRef.current });
    if (items.length > 0) pushFeedAll(items);
    // V2 §3.4 高光播报：只有跨大境界（lz_realm.grade 变档）才播，小境界不打扰。
    // celebrate 同一时刻只保留最新一条，同时突破多人时不会叠出多层金光。
    const majors = deriveMajorBreakthroughs(prev, next, s.config);
    if (majors.length > 0) {
      const last = majors[majors.length - 1];
      celebrate(last.name + " 突破至 " + last.realm, majors.length > 1 ? "同刻 " + majors.length + " 人突破大境界" : "大境界提升");
    }
    // R16：同 grade 的小境界突破只推底部破境签（同刻多人聚合成一句），不与大境界高光重复计。
    const minors = deriveMinorBreakthroughs(prev, next, s.config);
    const sign = breakthroughSignText(minors);
    if (sign !== "") pushBreakthrough(sign);
    // V2.1 §3 视听微反馈：突破 / 生子时补一声短音效（是否出声仍只由 isOpenEffect 决定）。
    if (majors.length > 0) playSfx("levelup");
    else if (items.some((item) => item.kind === "birth")) playSfx("birth");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, tick]);

  useEffect(() => {
    const s = sessionRef.current;
    if (!s || !session) return;
    // 开局向导只在「开局未完成」时打开（P3-内部接口约定 §4 的本地谓词，口径落在 hostRules）：
    // 全新默认档、页二/页三半途档、设置重置后的档都算未完成；三页收口（guideId>=1）后不再打开，
    // 因此三页完成（guideId=1，尚未走完 13 步引导）刷新也不重弹。
    if (shouldOpenStartWizard(s.data, stackEmpty)) {
      openStartWizard();
      return; // 开局未完成时向导就是主界面，不在这之上再叠别的窗口
    }
    if (!stackEmpty) return;
    if (zyCount > 0 && attemptedZhuyanRef.current !== zySig) {
      attemptedZhuyanRef.current = zySig;
      if (openWindow("roster.zhuyan")) return;
    }
    const detection = detectUnlocks(s.data, monthsNow, s.config, REGISTERED_ENTRY_OPEN_IDS);
    if (detection.toRegister.length > 0) {
      mutateData((data) => {
        let wubiJustUnlocked = false;
        for (const row of detection.toRegister) {
          if (!data.base.openIcon.includes(row.id)) {
            data.base.openIcon.push(row.id);
            if (row.id === 100015) wubiJustUnlocked = true;
          }
        }
        // 原作 SJHomeh 新功能开放循环：`100015==t.id&&m.checkWubiInfoAdd()` —— 武比功能解锁的
        // 同一刻立刻补一次配对，否则玩家要等到下一个 6/1 或 12/1 才有对阵（与原文差一个触发点）。
        if (wubiJustUnlocked) checkWubiInfoAdd(data, { config: s.config, rng: createSeededRandom(100015) });
      });
      for (const row of detection.toPopup) {
        if (!pendingNewFeatureRef.current.some((q) => q.openId === row.id)) {
          pendingNewFeatureRef.current.push({
            openId: row.id,
            name: row.name,
            num: unlockMonthsFor(row.id, row.num),
            des: row.des ?? "",
            where: featureWhereText(row.id, ALL_WINDOWS),
          });
        }
      }
    }
    // 体验打磨第 18 批：一次解锁多项时合并成一窗（items），不再「知道了」连点 N 次；
    // 载荷同时保留首项 openId/name/num/des/where，兼容旧式单条读取。
    const batch = pendingNewFeatureRef.current;
    if (batch.length > 0) {
      const batchPayload = {
        openId: batch[0].openId,
        name: batch[0].name,
        num: batch[0].num,
        des: batch[0].des,
        where: batch[0].where,
        items: batch.map((q) => ({ openId: q.openId, name: q.name, des: q.des, where: q.where })),
      };
      if (openWindow("shell.newFeature", batchPayload)) {
        pendingNewFeatureRef.current = [];
        playSfx("award");
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, openingCompleted, zySig, zyCount, stackEmpty, monthsNow, openIconSig, openWindow, openStartWizard, mutateData]);

  const handleTotemEntry = useCallback((): void => {
    const target = totemEntryWindow(ALL_WINDOWS);
    if (target) {
      openWindow(target.id);
    } else {
      // 不再用 notice 冒充反馈：失败走统一 toast（H 的反馈层）。
      toast("图腾窗口尚未接入", "error");
    }
  }, [openWindow]);

  /** 首次用户手势解锁音频（BGM 自动播放被拒时静默等待，见音频层契约）。 */
  const handleAudioGesture = useCallback((): void => {
    if (audioUnlockedRef.current) return;
    audioUnlockedRef.current = true;
    unlockAudio();
  }, []);

  /** 引导显示期间暂停 "guide"，结束后只释放自己持有的这一次。 */
  const handleGuidePauseChange = useCallback(
    (paused: boolean): void => {
      const s = sessionRef.current;
      if (!s) return;
      if (paused) s.pause("guide");
      else s.resume("guide");
      bump();
    },
    [bump],
  );

  const guideContextRef = useRef(guideContext);
  guideContextRef.current = guideContext;

  const handleGuideAdvance = useCallback((): void => {
    let started = false;
    mutateData((data) => {
      const ctx = guideContextRef.current;
      const group = currentGuide(data, ctx)?.group ?? 0;
      advanceCurrentGuide(data, ctx);
      // 第 46 批：第 13 步点「下一步」收口开局引导（玩家没点时间条「继续」）时与「跳过本组」同口径自动开局
      const s = sessionRef.current;
      if (s && shouldAutoStartTimeAfterGuideEnd(data, group, Number(data.config.guideId) >= GUIDE_GROUP1_DONE)) {
        s.resume("manual");
        started = true;
      }
    });
    if (started) toast("引导完成，时间开始流动。", "info");
  }, [mutateData]);

  const handleGuideSkip = useCallback((): void => {
    mutateData((data) => {
      const group = currentGuide(data, guideContextRef.current)?.group ?? 1;
      skipGuideGroup(data, group);
      // 跳过开局引导后若时间还停在默认停表态，自动开始流动（否则新玩家会卡在暂停的主屏）。
      const s = sessionRef.current;
      if (s && shouldAutoStartTimeAfterGuideEnd(data, group, Number(data.config.guideId) >= GUIDE_GROUP1_DONE)) {
        s.resume("manual");
        toast("引导已跳过，时间开始流动。", "info");
      }
    });
  }, [mutateData]);

  /** V2 §3.3：一次跳完六组（各组写入幂等，已完成的组不受影响）。 */
  const handleGuideSkipAll = useCallback((): void => {
    let started = false;
    mutateData((data) => {
      const group = currentGuide(data, guideContextRef.current)?.group ?? 1;
      skipAllGuides(data);
      // 在第 1 组（开局引导）里点「跳过全部引导」：时间仍停在默认停表态则自动开始流动。
      const s = sessionRef.current;
      if (s && shouldAutoStartTimeAfterGuideEnd(data, group, Number(data.config.guideId) >= GUIDE_GROUP1_DONE)) {
        s.resume("manual");
        started = true;
      }
    });
    toast(started ? "已跳过全部引导，时间开始流动。" : "已跳过全部引导。", "info");
  }, [mutateData]);

  // ---------- V2：导航归一（5 域 + 消息/福利页签） ----------
  const domainEntries = useMemo<Record<string, DomainEntry[]>>(() => {
    const out: Record<string, DomainEntry[]> = {};
    if (!session) {
      for (const def of DOMAINS) out[def.key] = [];
      out[WELFARE_KEY] = [];
      return out;
    }
    for (const def of DOMAINS) out[def.key] = resolveDomainEntries(def, WINDOWS_BY_ID, monthsNow, session.config);
    out[WELFARE_KEY] = resolveDomainEntries(WELFARE_DOMAIN, WINDOWS_BY_ID, monthsNow, session.config);
    return out;
    // 解锁只跟总月数与入口登记有关，不随逐帧 tick 变。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, monthsNow, openIconSig]);

  const domainItems: DomainBarItem[] = useMemo(
    () =>
      DOMAINS.map((def) => ({
        key: def.key as DomainKey,
        label: def.label,
        glyph: def.glyph,
        badge: badges ? badgeForDomain(def.key as DomainKey, badges) : 0,
        locked: firstOpenEntry(domainEntries[def.key] ?? []) === null,
      })),
    [domainEntries, badges],
  );

  /** 当前高亮的域：取栈里最靠上的域窗口（消息/福利不点亮底部域）。 */
  const activeDomainKey: DomainKey | null = useMemo(() => {
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      const def = domainOfWindow(stack[i].descriptorId);
      if (!def) continue;
      return def.key === WELFARE_KEY ? null : (def.key as DomainKey);
    }
    return null;
  }, [stack]);

  const openDomain = useCallback(
    (key: DomainKey): void => {
      const entries = domainEntries[key] ?? [];
      const openEntries = entries.filter((e) => e.visible && !e.locked);
      if (openEntries.length > 0) {
        playSfx("click");
        setDomainMenuKey(key);
        return;
      }
      // 整域都还没解锁：给可读预告（取最早解锁的那个），不给点不开的死入口。
      const next = nextLockedEntry(entries);
      const label = DOMAINS.find((d) => d.key === key)?.label ?? "";
      toast(next ? label + "：" + next.label + " " + unlockConditionText(next.remain) : label + "尚未开启", "info");
    },
    [domainEntries],
  );

  // 窗口栈变化（如引导自动开窗）时收起域功能列表，避免两层入口叠在一起。
  useEffect(() => {
    if (stack.length > 0) setDomainMenuKey(null);
  }, [stack]);

  const openWelfare = useCallback((): void => {
    const entries = domainEntries[WELFARE_KEY] ?? [];
    const first = firstOpenEntry(entries);
    if (first) switchDomainWindow(first.windowId);
    else toast("消息中心尚未开启", "info");
  }, [domainEntries, switchDomainWindow]);

  const domainTabsFor = useCallback(
    (descriptorId: string) => {
      const def = domainOfWindow(descriptorId);
      if (!def) return null;
      const view = splitDomainTabs(domainEntries[def.key] ?? []);
      return {
        domainLabel: def.label,
        tabs: view.tabs.map((e) => ({
          windowId: e.windowId,
          label: e.label,
          locked: e.locked,
          remain: e.remain,
          anchor: e.anchor,
          badge: badges ? badgeForWindow(e.windowId, badges) : 0,
        })),
        next: view.next ? { label: view.next.label, remain: view.next.remain } : null,
      };
    },
    [domainEntries, badges],
  );

  const handleDomainTab = useCallback(
    (windowId: string): void => {
      const def = domainOfWindow(windowId);
      const entry = def ? (domainEntries[def.key] ?? []).find((e) => e.windowId === windowId) : undefined;
      if (entry && entry.locked) {
        toast(entry.label + "：" + unlockConditionText(entry.remain), "info");
        return;
      }
      const anchor = entry?.anchor;
      switchDomainWindow(windowId);
      // 第 49 批：组 3/5/6 第 1 步圈的是域内页签（锚点来自 guideAnchorForWindow(windowId)，如 feature-baowu；
      // windowId 是 baowu.baowu 这类带域前缀的窗口 id，不是 "feature-" + windowId）：点页签即算跟完这步
      // （信号进 advanceGuideOnAction，组 1 与不命中由它自身门控；windowId 恰好等于这三组 GUIDE_REQUIRED_WINDOW 的窗口 id）。
      mutateData((data) => {
        advanceGuideOnAction(data, { windowId, anchors: anchor ? [anchor] : [] }, guideContextRef.current);
      });
    },
    [domainEntries, mutateData, switchDomainWindow],
  );

  // 引导当前步指向的子系统入口（feature-xxx）：锚点现在挂在域内页签上，
  // 栈里没有该子系统时自动打开它，保证引导圈得到、玩家点得到。
  const guideActive = session ? currentGuide(session.data, guideContext) !== null : false;
  const showStartHint = openingCompleted && !!session && shouldShowStartHint(session.data, guideActive);
  // 体验打磨第 19 批：开局完成后主屏常驻「下一目标」条（当前阶段 + 未达成要求 cur / need）。
  const goalChip = session ? mainGoalChip(session.data, guideActive, showStartHint) : null;
  const summaryChip = session ? familySummary(session.data, guideActive, showStartHint) : null;
  const guideFocusAnchor = session ? (currentGuide(session.data, guideContext)?.target ?? null) : null;
  const guideAnchorWindowId = windowIdForAnchor(guideFocusAnchor);
  const guideTargetWindowId = windowIdForTargetAnchor(guideFocusAnchor);

  useEffect(() => {
    if (!guideFocusAnchor || typeof document === "undefined") return;
    const top = stack.length > 0 ? stack[stack.length - 1] : null;
    if (guideAnchorWindowId) {
      // 入口锚点（feature-*）→ 原逻辑：栈里没该窗、栈空、锚点不在页面上才自动开窗
      if (stack.some((inst) => inst.descriptorId === guideAnchorWindowId)) return;
      if (stack.length > 0) return;
      if (document.querySelector('[data-guide-id="' + guideFocusAnchor + '"]')) return;
      openWindow(guideAnchorWindowId);
      return;
    }
    if (guideTargetWindowId) {
      // 窗口内锚点：页面上找不到（玩家只点了「下一步」，没跟着切页签/开窗）
      if (document.querySelector('[data-guide-id="' + guideFocusAnchor + '"]')) return;
      if (!top) { openWindow(guideTargetWindowId); return; }
      if (top.descriptorId === guideTargetWindowId) return; // 目标窗已在栈顶而锚点仍不在页面（如窗内切页签后该区域不渲染）→ 不再重复切换，避免替换窗口对象引发自激重渲染
      if (domainOfWindow(top.descriptorId) !== null) switchDomainWindow(guideTargetWindowId);
      return; // 栈顶是弹窗（事件/确认框）时不抢
    }
    if (isShellTargetAnchor(guideFocusAnchor)) {
      // 主屏锚点（time-toggle）：被域窗口盖住 → 收起栈顶域窗口露出主屏时间条（不动弹窗）
      if (top && domainOfWindow(top.descriptorId) !== null) closeInstance(top.instanceId, top.descriptorId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guideFocusAnchor, guideAnchorWindowId, guideTargetWindowId, stack]);

  /**
   * V2.1 §4 桌面快捷键（捕获阶段注册，先于窗口层自己的 Esc）：
   * 空格暂停/继续、1–5 直达五域、R 家谱回中、Esc 先关抽屉/确认框再交给窗口层关窗。
   */
  const hasConfirmOverlay = (): boolean =>
    typeof document !== "undefined" && document.querySelector('[data-testid="feedback-confirm-cancel"]') !== null;

  const closeTopOverlay = useCallback((): boolean => {
    if (typeof document === "undefined") return false;
    const confirmCancel = document.querySelector('[data-testid="feedback-confirm-cancel"]') as HTMLElement | null;
    if (confirmCancel) {
      confirmCancel.click();
      return true;
    }
    const helpClose = document.querySelector('[data-testid="window-help-close"]') as HTMLElement | null;
    if (helpClose) {
      helpClose.click();
      return true;
    }
    const drawerBackdrop = document.querySelector(".wx-drawer-root .wx-drawer-backdrop") as HTMLElement | null;
    if (drawerBackdrop) {
      drawerBackdrop.click();
      return true;
    }
    return false;
  }, []);

  useGlobalShortcuts({
    onTogglePause: () => {
      if (blockingCount > 0 || hasConfirmOverlay()) return;
      togglePause();
    },
    onOpenDomain: (index) => {
      if (blockingCount > 0 || hasConfirmOverlay()) return;
      const def = DOMAINS[index];
      if (def) openDomain(def.key as DomainKey);
    },
    onRecenterMap: () => {
      if (blockingCount > 0 || hasConfirmOverlay()) return;
      setRecenterSignal((n) => n + 1);
    },
    onEscape: closeTopOverlay,
  });

  useEffect(() => () => {
    if (floatTimerRef.current) clearTimeout(floatTimerRef.current);
  }, []);

  /**
   * V2.1 §3 资源飘字：与上一帧相比只给「正向增量」起 400ms 绿色飘字；
   * 负向（消耗）不起飘字，避免与亏损提示抢注意力。
   */
  useEffect(() => {
    const s = sessionRef.current;
    if (!s || !session) return;
    let view: ReturnType<typeof getResourceView>;
    try {
      view = getResourceView(s.data);
    } catch {
      return;
    }
    const prev = resourcePrevRef.current;
    const next: Partial<Record<string, string>> = {};
    let changed = false;
    for (const r of view) {
      const before = prev[r.key];
      if (before !== undefined && r.value > before) {
        next[r.key] = "+" + formatNumber(r.value - before);
        changed = true;
      }
      prev[r.key] = r.value;
    }
    if (!changed) return;
    setFloats(next);
    setFloatSeq((n) => n + 1);
    if (floatTimerRef.current) clearTimeout(floatTimerRef.current);
    floatTimerRef.current = setTimeout(() => setFloats({}), 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, tick]);

  if (!session) {
    return (
      <main style={rootStyle} className="wx-shell-root">
        <div className="wx-shell-loading" data-testid="save-status">正在载入存档…</div>
        <FeedbackHost />
      </main>
    );
  }

  /** V2.1：天骄星标集合（来自界面偏好，随偏好变化重算）。 */
  const starredSet = new Set<number>(prefs.starredRoleIds);
  /** V2.1：主屏「收菜」浮标的待办数（只读红点口径；0 时不显示浮标，不占主屏）。 */
  const todoCount = badges ? badges.total : 0;
  const menuDef = domainMenuKey ? DOMAINS.find((d) => d.key === domainMenuKey) ?? null : null;
  const menuEntries = domainMenuKey ? (domainEntries[domainMenuKey] ?? []).filter((e) => e.visible && !e.locked) : [];

  return (
    <div
      style={rootStyle}
      className="wx-shell-root"
      onPointerDown={handleAudioGesture}
      onKeyDown={handleAudioGesture}
    >
      <header className="wx-shell-topbar" data-testid="topbar">
        <ResourceBar
          resources={getResourceView(session.data)}
          floats={floats}
          floatSeq={floatSeq}
          onOpenWindow={(id) => {
            openWindow(id);
          }}
          onOpenWelfare={openWelfare}
          welfareBadge={badges?.welfare ?? 0}
          goldNetPerMonth={netGold ?? undefined}
        />
        {/*
          V2.2：时间条只留「暂停/继续 + 加速」。「看面板时保持时间流动」是界面偏好，
          收在设置窗（settings-keep-time-flow），不再和暂停键并排争夺「停」的语义。
        */}
        <TimeControls
          date={dateNow}
          manualPaused={session.clock.getPauseReasons().includes("manual")}
          guideResumePending={guideResumePending}
          accelerated={accelRemainingMs > 0}
          accelRemainingMs={accelRemainingMs}
          onTogglePause={togglePause}
          onAccelerateOpen={() => {
            openWindow("shell.jiasu");
          }}
          totem={totemView}
          onTotemEntry={handleTotemEntry}
        />
      </header>
      <div className="wx-shell-map-wrap" data-testid="map-wrap">
        <FamilyMap
          data={session.data}
          config={session.config}
          onEmptyAction={openStartWizard}
          starredRoleIds={starredSet}
          hideDead={prefs.hideDead}
          onToggleHideDead={() => {
            updateUiPrefs({ hideDead: !prefs.hideDead });
          }}
          recenterSignal={recenterSignal}
          onSelectMember={(roleId) => {
            openWindow("roster.memberDetail", { roleId });
          }}
          onScaleChange={(v) =>
            mutateData((data) => {
              data.shijiaInfo.sfbl = v;
            })
          }
        />

        {/*
          V2.3：家族初立提示（仅开局完成、无引导、族谱恰好 1 位在世成员时显示；添丁即自动消失，
          pointer-events: none 不挡拖图）。
          V2.4（第 22 批）：左上角三件浮层（初立提示 / 下一目标 / 族谱题签）收进同一列，叠放不再各自定位。
        */}
        <div className="wx-shell-map-top" data-testid="map-top-stack">
          {showStartHint ? (
            <div className="wx-shell-start-hint" data-testid="start-hint" role="note">
              <strong>{"家族初立"}</strong>
              <span>{"时间已开始流动：婚缘与生育事件会陆续到来。点右下角「收菜」领待办、看家族目标；点底部「家族」看成员与编年史。"}</span>
            </div>
          ) : null}
          {goalChip ? (
            <button
              type="button"
              className="wx-shell-goal-chip"
              data-testid="main-goal"
              data-stage={goalChip.stageId}
              aria-label={"下一目标：" + goalChip.title + "，" + goalChip.detail + "；点开看家族目标"}
              onClick={() => {
                playSfx("click");
                openWindow("shell.todo");
              }}
            >
              <span className="wx-shell-goal-chip-kicker">{"下一目标 · " + goalChip.title}</span>
              <span className="wx-shell-goal-chip-detail" data-testid="main-goal-detail">{goalChip.detail}</span>
            </button>
          ) : null}
          {summaryChip ? (
            /*
             * 第 22 批：只读题签（非按钮）——大族树顶行会贴到左上角，若做成按钮会吞掉被盖节点的点击；
             * 想看家族史走底部「家族」域的「家族编年史」页签。
             */
            <div className="wx-shell-family-chip" data-testid="family-summary" role="note">
              <span className="wx-shell-family-chip-kicker">{summaryChip.clan + " · 第 " + summaryChip.generation + " 代"}</span>
              <span className="wx-shell-family-chip-detail" data-testid="family-summary-detail">{"在世 " + summaryChip.alive + " 人 · 声势 " + formatNumber(summaryChip.impetus)}</span>
            </div>
          ) : null}
        </div>
        {/*
          V2.2：「收菜」浮标挂进动态流容器（extra 槽）：有动态时自然浮在三行之上，
          不再被动态行盖住；没有动态时它仍贴在家谱右下角。
        */}
        <EventFeed
          starredRoleIds={starredSet}
          onOpen={(windowId, payload) => {
            openWindow(windowId, payload);
          }}
          extra={
            /*
             * V2.3：浮标常驻——有待办叫「收菜」带计数，没待办叫「目标」（点开仍是待办汇总，
             * 顶部带家族目标面板），保证玩家任何时候都有一个进入待办/目标的总入口。
             */
            <button
              type="button"
              className="wx-shell-todo-float"
              data-testid="todo-float"
              data-empty={todoCount === 0 ? "true" : "false"}
              aria-label={todoCount > 0 ? "待办汇总，共 " + todoCount + " 项" : "待办汇总与家族目标"}
              onClick={() => {
                playSfx("click");
                openWindow("shell.todo");
              }}
            >
              <Glyph name="bag" />
              <span className="wx-shell-todo-float-label">{todoCount > 0 ? "收菜" : "目标"}</span>
              {todoCount > 0 ? <span className="wx-shell-todo-float-count">{todoCount}</span> : null}
            </button>
          }
        />
      </div>
      <DomainBar items={domainItems} activeKey={activeDomainKey} onSelect={openDomain} />
      {menuDef && menuEntries.length > 0 ? (
        <DomainMenu
          title={menuDef.label}
          glyph={menuDef.glyph}
          anchorKey={domainMenuKey ?? undefined}
          items={menuEntries.map((e) => ({
            windowId: e.windowId,
            label: e.label,
            badge: badges ? badgeForWindow(e.windowId, badges) : 0,
          }))}
          onSelect={(windowId) => {
            setDomainMenuKey(null);
            playSfx("click");
            handleDomainTab(windowId);
          }}
          onClose={() => setDomainMenuKey(null)}
        />
      ) : null}
      <WindowLayer
        stack={stack}
        descriptorsById={WINDOWS_BY_ID}
        ctxFor={ctxFor}
        domainTabsFor={domainTabsFor}
        onSelectDomainTab={handleDomainTab}
        titleExtra={(descriptor) => <WindowHelpButton windowId={descriptor.id} />}
        onPopupBackdrop={(descriptor) => (descriptor.id === "events.popup" ? triggerEventBackdrop() : false)}
      />
      <GuideLayer
        data={session.data}
        guideContext={guideContext}
        onPauseChange={handleGuidePauseChange}
        onAdvance={handleGuideAdvance}
        onSkip={handleGuideSkip}
        onSkipAll={handleGuideSkipAll}
      />
      <FeedbackHost />
    </div>
  );
}
