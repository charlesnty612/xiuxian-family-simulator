import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { GameSession } from "../app/GameSession.js";
import { LocalStorageAdapter, createDefaultSave } from "../core/index.js";
import type { SaveData } from "../core/index.js";
import { subscribeEvents } from "./shell/eventBus.js";
import { FeatureBar } from "./shell/FeatureBar.js";
import { FamilyMap } from "./shell/FamilyMap.js";
import { computeOfflineAward, shouldTriggerOffline } from "./shell/offline.js";
import { buildWindowIndex, collectWindows, findWindowByEntryLabel } from "./shell/registry.js";
import { ResourceBar } from "./shell/ResourceBar.js";
import { getResourceView, getTotemView } from "./shell/resources.js";
import { TimeControls } from "./shell/TimeControls.js";
import { WindowLayer } from "./shell/WindowLayer.js";
import { countModalWindows, pushWindow, removeWindow } from "./shell/windowStack.js";
import { detectUnlocks, totalMonths } from "./shell/unlock.js";
import { createSeededRandom } from "../core/random.js";
import { checkWubiInfoAdd } from "../core/wubi.js";
import type { WindowContext, WindowInstance } from "./shell/types.js";

/**
 * 主界面（P1 壳层）：资源条、时间按钮、家谱地图、底部功能栏与窗口层。
 * 业务窗口由各线注册表经 import.meta.glob 发现，本文件不写死任何业务窗口清单；
 * 缺失的注册表（开局向导/成员详情/驻颜/事件弹窗等由其他线交付）只会静默跳过，不报错。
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
  const attemptedWizardRef = useRef<string | null>(null);
  const attemptedZhuyanRef = useRef<string | null>(null);
  const pendingNewFeatureRef = useRef<PendingNewFeature[]>([]);

  const bump = useCallback((): void => {
    setTick((t) => t + 1);
  }, []);

  const openWindow = useCallback((id: string, payload?: unknown): boolean => {
    if (!WINDOWS_BY_ID.has(id)) return false;
    setStack((prev) => pushWindow(prev, id, payload));
    return true;
  }, []);

  const closeInstance = useCallback((instanceId: number): void => {
    setStack((prev) => removeWindow(prev, instanceId));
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

  const handleReset = useCallback((): void => {
    const s = sessionRef.current;
    if (!s) return;
    s.newGame();
    setStack([]);
    pendingNewFeatureRef.current = [];
    attemptedWizardRef.current = null;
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
        close: () => closeInstance(instance.instanceId),
        open: (id, payload) => {
          openWindow(id, payload);
        },
        payload: instance.payload,
        refresh: () => bump(),
        requestReset: handleReset,
      };
    },
    [bump, closeInstance, handleReset, mutateData, openWindow],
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
    s.startAutosave();
    s.startTimeLoop();
    const onVisibility = (): void => {
      if (document.visibilityState === "hidden") {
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
  const guideId = session ? session.data.config.guideId : 0;
  const zyArr = session ? session.data.infoOt.zyArr ?? [] : [];
  const zyCount = zyArr.length;
  const zySig = zyArr.join(",");
  const monthsNow = totalMonths(dateNow.year, dateNow.month);
  const openIconSig = session ? (session.data.base.openIcon ?? []).join(",") : "";
  const stackEmpty = stack.length === 0;

  useEffect(() => {
    const s = sessionRef.current;
    if (!s || !session) return;
    if (guideId < 1000 && stackEmpty) {
      const key = "guide:" + guideId;
      if (attemptedWizardRef.current !== key) {
        attemptedWizardRef.current = key;
        if (openWindow("roster.startWizard")) return;
      }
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
  }, [session, guideId, zySig, zyCount, stackEmpty, monthsNow, openIconSig, openWindow, mutateData]);

  const handleTotemEntry = useCallback((): void => {
    const target =
      findWindowByEntryLabel(ALL_WINDOWS, "评价") ??
      findWindowByEntryLabel(ALL_WINDOWS, "图腾");
    if (target) {
      setNotice(null);
      openWindow(target.id);
    } else {
      setNotice("图腾与评价窗口尚未接入注册表。");
    }
  }, [openWindow]);

  if (!session) {
    return (
      <main style={rootStyle}>
        <div style={{ padding: 24, color: "#8a7a52" }} data-testid="save-status">{derivedStatus}</div>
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
  const toggleAccelerate = (): void => {
    const s = sessionRef.current;
    if (!s) return;
    s.setAccelerated(!s.clock.isAccelerated());
    bump();
  };

  return (
    <div style={rootStyle}>
      <ResourceBar
        resources={getResourceView(session.data)}
        totem={getTotemView(session.data, session.config)}
        onTotemEntry={handleTotemEntry}
      />
      <TimeControls
        date={dateNow}
        manualPaused={session.clock.getPauseReasons().includes("manual")}
        accelerated={session.clock.isAccelerated()}
        sec={session.data.base.sec}
        onTogglePause={togglePause}
        onToggleAccelerate={toggleAccelerate}
      />
      <div style={statusRowStyle}>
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
    </div>
  );
}
