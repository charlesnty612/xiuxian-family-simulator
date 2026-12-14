import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { GameSession } from "../app/GameSession.js";
import { LocalStorageAdapter, createDefaultSave } from "../core/index.js";
import type { SaveData } from "../core/index.js";
import { subscribeEvents } from "./shell/eventBus.js";
import { FeatureBar } from "./shell/FeatureBar.js";
import { FamilyMap } from "./shell/FamilyMap.js";
import { computeOfflineAward, markOfflineHandled, shouldTriggerOffline } from "./shell/offline.js";
import { buildWindowIndex, collectWindows, findWindowByEntryLabel } from "./shell/registry.js";
import { ResourceBar } from "./shell/ResourceBar.js";
import { getResourceView, getTotemView } from "./shell/resources.js";
import { TimeControls } from "./shell/TimeControls.js";
import { WindowLayer } from "./shell/WindowLayer.js";
import { countModalWindows, hasOpenWindow, pushWindow, removeWindow } from "./shell/windowStack.js";
import { detectUnlocks, totalMonths } from "./shell/unlock.js";
import { activateAccelerationVia, isOpeningCompleted, shouldOpenStartWizard } from "./shell/hostRules.js";
import { createSeededRandom } from "../core/random.js";
import { checkWubiInfoAdd } from "../core/wubi.js";
import type { WindowContext, WindowInstance } from "./shell/types.js";
import { activateTriggeredGuides, advanceCurrentGuide, advanceGuideOnAction, advanceGuideOnWindowClose, currentGuide, skipGuideGroup, type GuideWindowContext } from "./guide/index.js";
import { GuideLayer } from "./guide/GuideLayer.js";
import { FeedbackHost, toast } from "./feedback/index.js";
import { noteAudioVisibility, syncAudioSettings, unlockAudio } from "./audio/index.js";

/**
 * 主界面（P1 壳层）：资源条、时间按钮、家谱地图、底部功能栏与窗口层。
 * 业务窗口由各线注册表经 import.meta.glob 发现，本文件不写死任何业务窗口清单；
 * 缺失的注册表（开局向导/成员详情/驻颜/事件弹窗等由其他线交付）只会静默跳过，不报错。
 *
 * P3 接线（P3-内部接口约定 §4）：
 * - 引导层 GuideLayer 的暂停映射到 clock 的 "guide" 原因，推进/跳过经 mutate 落盘；
 * - 音频在首个手势解锁，设置随存档同步，页面隐藏/回前台通知音频层；
 * - 加速按钮改为打开 shell.jiasu，ctx.activateAcceleration 接 GameSession.tryActivateAcceleration；
 * - 开局向导只在「尚无老祖」时打开（三页完成 guideId=1 时不得重开）。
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
}

const rootStyle: CSSProperties = {
  position: "fixed", inset: 0, display: "flex", flexDirection: "column",
  background: "#f3eedd", fontFamily: "system-ui, sans-serif",
};
const statusRowStyle: CSSProperties = {
  display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap",
  padding: "4px 10px", fontSize: 12, color: "#8a7a52", background: "#f7f3e8", borderBottom: "1px solid #e5dcc2",
};
const noticeStyle: CSSProperties = { color: "#9a5b3c", fontWeight: 600 };

export default function App() {
  const sessionRef = useRef<GameSession | null>(null);
  const [session, setSession] = useState<GameSession | null>(null);
  const [tick, setTick] = useState(0);
  void tick;
  const [stack, setStack] = useState<WindowInstance[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const hiddenAtRef = useRef<number | null>(null);
  const offlineHandledForRef = useRef<number | null>(null);
  const attemptedZhuyanRef = useRef<string | null>(null);
  const pendingNewFeatureRef = useRef<PendingNewFeature[]>([]);
  const audioUnlockedRef = useRef(false);

  const bump = useCallback((): void => {
    setTick((t) => t + 1);
  }, []);

  const openWindow = useCallback((id: string, payload?: unknown): boolean => {
    if (!WINDOWS_BY_ID.has(id)) return false;
    setStack((prev) => pushWindow(prev, id, payload));
    return true;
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
    setNotice(null);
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
      if (!openWindow(id, packet)) openWindow("events.popup", packet);
    });
  }, [openWindow]);

  const modalCount = countModalWindows(stack, WINDOWS_BY_ID);
  // 引导窗口上下文（返工①②③）：组2..6 只在对应目标窗真实打开时激活与展示，
  // 事件窗用 payload.type 区分缘分(1)/孕育(3)，其余组用注册表 id。
  const guideContext: GuideWindowContext = {
    openWindowIds: stack.map((inst) => inst.descriptorId),
    eventTypes: stack
      .map((inst) => (inst.payload as { type?: unknown } | null)?.type)
      .filter((t): t is number => typeof t === "number"),
  };
  const guideContextSig = (guideContext.openWindowIds ?? []).join(",") + "|" + (guideContext.eventTypes ?? []).join(",");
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
    if (modalCount > 0) s.pause("timeStop");
    else s.resume("timeStop");
  }, [modalCount, session]);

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
  const dateText = "第 " + dateNow.year + " 年 · 第 " + dateNow.month + " 月 · 第 " + dateNow.day + " 日";
  const memberCount = session ? Object.keys(session.data.roleInfo1.objs).length : 0;
  const derivedStatus = !session
    ? "正在载入存档…"
    : memberCount === 0
      ? "已载入存档（暂无成员）· " + dateText
      : "已载入存档 · 成员 " + memberCount + " · " + dateText;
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

  useEffect(() => {
    const s = sessionRef.current;
    if (!s || !session) return;
    // 开局向导只在「开局未完成」时打开（P3-内部接口约定 §4 的本地谓词，口径落在 hostRules）：
    // 全新默认档、页二/页三半途档、设置重置后的档都算未完成；三页收口（guideId>=1）后不再打开，
    // 因此三页完成（guideId=1，尚未走完 13 步引导）刷新也不重弹。
    // 与前版的差别：不再用 attemptedWizardRef 一次性「只试一次」。原作 WKaishi1 没有关闭钮，
    // 开局未完成时向导就是主界面本身；这里同样在它被关掉后立刻重开，
    // 否则玩家会落到空族谱的主界面且没有任何入口能补完开局。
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
          pendingNewFeatureRef.current.push({ openId: row.id, name: row.name, num: row.num });
        }
      }
    }
    const next = pendingNewFeatureRef.current[0];
    if (next && openWindow("shell.newFeature", next)) {
      pendingNewFeatureRef.current.shift();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, openingCompleted, zySig, zyCount, stackEmpty, monthsNow, openIconSig, openWindow, openStartWizard, mutateData]);

  const handleTotemEntry = useCallback((): void => {
    const target =
      findWindowByEntryLabel(ALL_WINDOWS, "评价") ??
      findWindowByEntryLabel(ALL_WINDOWS, "图腾");
    if (target) {
      setNotice(null);
      openWindow(target.id);
    } else {
      // 不再用 notice 冒充反馈：失败走统一 toast（H 的反馈层），notice 行只保留时间/成员状态。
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
    mutateData((data) => advanceCurrentGuide(data, guideContextRef.current));
  }, [mutateData]);

  const handleGuideSkip = useCallback((): void => {
    mutateData((data) => {
      const group = currentGuide(data, guideContextRef.current)?.group ?? 1;
      skipGuideGroup(data, group);
    });
  }, [mutateData]);

  if (!session) {
    return (
      <main style={rootStyle} className="wx-shell-root">
        <div style={{ padding: 24, color: "#8a7a52" }} data-testid="save-status">{derivedStatus}</div>
        <FeedbackHost />
      </main>
    );
  }

  const togglePause = (): void => {
    const s = sessionRef.current;
    if (!s) return;
    if (s.clock.getPauseReasons().includes("manual")) s.resume("manual");
    else s.pause("manual");
    bump();
  };

  return (
    <div
      style={rootStyle}
      className="wx-shell-root"
      onPointerDown={handleAudioGesture}
      onKeyDown={handleAudioGesture}
    >
      <ResourceBar
        resources={getResourceView(session.data)}
        totem={getTotemView(session.data, session.config)}
        onTotemEntry={handleTotemEntry}
        onOpenWindow={(id) => {
          setNotice(null);
          openWindow(id);
        }}
        onTogglePause={togglePause}
        manualPaused={session.clock.getPauseReasons().includes("manual")}
        accelRemainingMs={accelRemainingMs}
      />
      <TimeControls
        date={dateNow}
        manualPaused={session.clock.getPauseReasons().includes("manual")}
        accelerated={accelRemainingMs > 0}
        accelRemainingMs={accelRemainingMs}
        sec={session.data.base.sec}
        onTogglePause={togglePause}
        onAccelerateOpen={() => {
          openWindow("shell.jiasu");
        }}
      />
      <div style={statusRowStyle} className="wx-shell-status-row">
        <span data-testid="save-status">{derivedStatus}</span>
        {notice ? (
          <span style={noticeStyle} role="status" aria-live="polite" data-testid="shell-notice">{notice}</span>
        ) : null}
      </div>
      <FamilyMap
        data={session.data}
        onSelectMember={(roleId) => {
          setNotice(null);
          openWindow("roster.memberDetail", { roleId });
        }}
        onScaleChange={(v) =>
          mutateData((data) => {
            data.shijiaInfo.sfbl = v;
          })
        }
      />
      <FeatureBar
        descriptors={ALL_WINDOWS}
        totalMonths={monthsNow}
        config={session.config}
        onOpen={(id) => {
          setNotice(null);
          openWindow(id);
        }}
        onLocked={(label, remain) => setNotice(label + "：还需 " + remain + " 月开启")}
      />
      <WindowLayer stack={stack} descriptorsById={WINDOWS_BY_ID} ctxFor={ctxFor} />
      <GuideLayer
        data={session.data}
        guideContext={guideContext}
        onPauseChange={handleGuidePauseChange}
        onAdvance={handleGuideAdvance}
        onSkip={handleGuideSkip}
      />
      <FeedbackHost />
    </div>
  );
}
