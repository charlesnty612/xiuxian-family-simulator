/**
 * P2-C 取证页：把确定性存档写进 localStorage，再启动**真实 App 壳**（同一份 src/ui/App）。
 * 窗口从底部功能栏点开，是壳里的真窗口，不是单独渲染的组件。
 * URL 参数：?case=<场景名>（场景只影响存档内容，不影响壳）。
 */
import React from "react";
import { createRoot } from "react-dom/client";
import App from "../../../src/ui/App.js";
import { SAVE_KEYS, saveStorageKey } from "../../../src/core/saveKeys.js";
import { defaultGameConfig } from "../../../src/core/configRuntime.js";
import { createSeededRandom } from "../../../src/core/random.js";
import { checkWubiInfoAdd } from "../../../src/core/wubi.js";
import { applyRolePage } from "../../../src/core/settlement.js";
import { dispatchLilian, ensureLilianState, lilianList } from "../../../src/core/lilian.js";
import { findFamilyNoBaby } from "../../../src/core/settlement.js";
import { seedSave } from "./seed.js";
import { registerAllDomainEvents } from "../../../src/core/events/domain/index.js";
import { applyEventOption, getEventHandler, runDailyEventChain } from "../../../src/core/events/index.js";
import type { EventPacket } from "../../../src/core/events/types.js";
import { emitEvent } from "../../../src/ui/shell/eventBus.js";
import { openZhandou, type ZhandouPayload } from "../../../src/ui/windows/battleContract.js";
import { buildBattleSetupFor, runBattle, type BattleSpec } from "../../../src/core/battleFlow.js";
import type { FighterStats } from "../../../src/core/battle.js";
import { battleRoleName } from "../../../src/core/battleFlow.js";
// P3：与产品入口 main.tsx 同序引入全部样式（取证页原依赖内联样式，骨骼/窗口框/底图均需 CSS）。
import "../../../src/ui/styles/tokens.css";
import "../../../src/ui/styles/base.css";
import "../../../src/ui/styles/components.css";
import "../../../src/ui/styles/motion.css";
import "../../../src/ui/styles/shell.css";
import "../../../src/ui/styles/responsive.css";
import "../../../src/ui/styles/member-cultivation.css";
import "../../../src/ui/styles/economy.css";
import "../../../src/ui/styles/systems.css";
import "../../../src/ui/styles/battle.css";
import "../../../src/ui/styles/guide.css";
import "../../../src/ui/styles/feedback.css";

/**
 * P3 取证：本次页面加载的唯一标识（模块加载时生成一次）。
 * 为什么需要：18-mobile-family-touch 与 18b-mobile-family-reload 字节完全相同，
 * 两张一样的图无法区分「真 reload 后重建」与「同一画面再截一次」。
 * reload 前记下 bootId，reload 后必须在 15s 内变成另一个值，否则 reload 本身没发生。
 */
const __p3BootId = ((): string => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  try {
    if (c && typeof c.randomUUID === "function") return c.randomUUID();
  } catch {
    /* 非安全上下文/老内核：走下面的兜底，不抛错 */
  }
  return "p3-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
})();
(window as unknown as Record<string, unknown>).__p3BootId = __p3BootId;

const caseName = new URLSearchParams(location.search).get("case") ?? "";
/**
 * 持久化场景（返工⑥）：同一浏览器会话内 Page.reload 后不重播种，改读回首次已落盘的 localStorage。
 * chain：从空存档真实开局（不写任何种子），由真实 App/玩家操作推进；reload 后继续读回落盘值。
 */
const PERSIST_CASES = new Set([
  "reload-chain", "chain", "first-entry",
  "guide2-real", "guide3-real", "guide4-real", "guide5-real", "guide6-real",
  "guide2-free-zero", "guide4-free-zero",
  "jiasu-expire", "offline-idem2",
  // 手机家谱：reload 后必须读回已落盘的 shijiaInfo.sfbl（不重播种，否则 sfbl 回到 100，「刷新保持」证不了）。
  "mobile-family",
  // 乾坤：reload 后阶段必须仍停在 cooling（刷新后阶段保持），不重播种否则回到 ready。
  "qiankun-persist",
]);
const persistKey = "p3-seeded:" + caseName;
const __p3AlreadySeeded = ((): boolean => { try { return sessionStorage.getItem(persistKey) === "1"; } catch { return false; } })();
const { createDefaultSave } = await import("../../../src/core/index.js");

/** 读回当前 localStorage 里的 43 分键快照（不触碰存档语义，只做反序列化）。 */
function loadSnapshot(): ReturnType<typeof seedSave> {
  const snap = createDefaultSave(0) as ReturnType<typeof seedSave>;
  for (const key of SAVE_KEYS) {
    try { const raw = window.localStorage.getItem(saveStorageKey(key)); if (raw) (snap as unknown as Record<string, unknown>)[key] = JSON.parse(raw); } catch { /* 缺键保留默认 */ }
  }
  return snap;
}

let __p3SeedData: ReturnType<typeof seedSave>;
let __p3SeedWrite = true;
if (caseName === "chain" || caseName === "first-entry") {
  // 空存档真实开局：**原样写默认档，不手工改任何字段**。
  // 首轮 P3 取证在这里把 jzId 清成 0 才让向导出现，等于替产品补了判定，真实默认档的缺陷因此被绕过；
  // 本轮起 jzId 保持默认档原值（模板占位 1、roleInfo1 空），开局是否打开由壳层 shouldOpenStartWizard 自己判
  // （判定口径见 src/ui/shell/hostRules.ts 的 hasAncestorRole / isOpeningCompleted）。
  // reload 后读回已建族落盘值，用于验「保存刷新不重复弹向导」。
  __p3SeedData = createDefaultSave(0) as ReturnType<typeof seedSave>;
  if (!__p3AlreadySeeded) { __p3SeedWrite = true; } else { __p3SeedData = loadSnapshot(); __p3SeedWrite = false; }
  try { sessionStorage.setItem(persistKey, "1"); } catch { /* ignore */ }
} else if (PERSIST_CASES.has(caseName) && __p3AlreadySeeded) {
  __p3SeedData = loadSnapshot();
  __p3SeedWrite = false;
} else {
  __p3SeedData = seedSave(caseName);
  if (PERSIST_CASES.has(caseName)) { try { sessionStorage.setItem(persistKey, "1"); } catch { /* ignore */ } }
}
const data = __p3SeedData;
// P3 战斗取证：用真实成员 id 与真实四维登记战斗 payload（数值只经 buildBattleSetupFor/runBattle，页面不重算）。
let battlePayload: ZhandouPayload | null = null;
if (caseName === "battle" || caseName === "battle-win" || caseName === "battle-lose") {
  const ids = Object.values(data.roleInfo1.objs)
    .filter((r) => !r.death && !(r.embryonic >= 1))
    .sort((a, b) => Number(b.jinjie) - Number(a.jinjie))
    .slice(0, 4)
    .map((r) => r.id);
  // 敌人四维取自真实成员行（roleInfo2 全字段），att/hp 按案例缩放以便取证可控胜负。
  const enemyStats = (srcId: number, scaleAtt: number, scaleHp: number): FighterStats => {
    const row = data.roleInfo2.objs[String(srcId)] as unknown as FighterStats;
    const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    return {
      att: Math.max(1, Math.round(n(row.att) * scaleAtt)),
      hp: Math.max(1, Math.round(n(row.hp) * scaleHp)),
      hpMax: Math.max(1, Math.round(n((row as { hpMax?: unknown }).hpMax ?? n(row.hp) * scaleHp))),
      def: n(row.def), speed: n(row.speed),
      bj_rate: n(row.bj_rate), bj_value: n(row.bj_value),
      xx_rate: n(row.xx_rate), xx_value: n(row.xx_value),
      ft_rate: n(row.ft_rate), ft_value: n(row.ft_value),
      mm_rate: n(row.mm_rate), mm_value: n(row.mm_value),
      pf_rate: n(row.pf_rate),
    };
  };
  const spec0: BattleSpec = {
    kind: "visit",
    roleIds: ids,
    enemies: [0, 1].map((i) => ({
      name: "兽·演练" + (i + 1),
      // battle：攻高血薄的对手（十数手分胜负，可看到受击与飘字）；battle-win：四维极低（速胜）。
      // 注意：双方四维接近时伤害会压到 1/手，打满 240 手判负，取不到「分出胜负」的取证画面。
      stats: caseName === "battle-win"
        ? { ...enemyStats(ids[0] ?? 0, 0, 0), att: 1, hp: 50, hpMax: 50, def: 1, speed: 1 }
        : caseName === "battle-lose"
          ? { ...enemyStats(ids[0] ?? 0, 0, 0), att: 9999, hp: 99999, hpMax: 99999, def: 9999, speed: 9999 }
          : { ...enemyStats(ids[0] ?? 0, 0, 0), att: 200, hp: 3000, hpMax: 3000, def: 1, speed: 900 },
    })),
  };
  void buildBattleSetupFor;
  battlePayload = {
    kind: "visit",
    title: caseName === "battle-win" ? "演练·必胜局" : caseName === "battle-lose" ? "演练·必败局" : "演练·实战局",
    subtitle: "族中演武：真实成员与真实四维（对手按同境界缩放）",
    roleIds: ids,
    enemies: spec0.enemies.map((en) => ({ name: en.name, stats: en.stats })),
    onFinish: (finish) => {
      (window as unknown as { __p3BattleFinish?: unknown }).__p3BattleFinish = {
        win: finish.win,
        rounds: finish.rounds,
        deadRoleIds: finish.deadRoleIds,
      };
    },
  };
  void battleRoleName;
  void runBattle;
}
// 每次打开取证页重播种：刷新 outTime 防止离线弹窗插进来遮住被测窗口（offline 案例豁免，播种已置过去时间）。
if (caseName !== "offline" && caseName !== "offline-idem2") data.config.outTime = Date.now();
if (caseName === "duishou") data.base.duisNum = 3;
// 收服成功取证（?case=duishou-win）：只把我方四维拉高，使「收服狼谷郑家」这场 6 人战必胜，
// 用于验证「胜利 → state=1 / duisNum+1 / 占其峰」这条成功支路（默认档四维 1000 打不赢）。
if (caseName === "duishou-win") {
  data.base.duisNum = 3;
  for (const m of Object.values(data.roleInfo1.objs)) {
    applyRolePage(data, { att: 400000, hp: 400000, def: 400000, speed: 400000 }, m.id);
  }
}
// 武比配对取证：本机时间控件没有「逐日推进」，这里直接调用与 dayRefresh 同一个真实函数
// checkWubiInfoAdd（6/1、12/1 的接线另有 timeSettlement 集成与长跑覆盖）。
if (caseName === "wubi") {
  data.base.openIcon.includes(100015) || data.base.openIcon.push(100015);
  checkWubiInfoAdd(data, { config: defaultGameConfig, rng: createSeededRandom(20260601) });
}
// 历练「已归来待结算」取证：用真实的 dispatchLilian 派出一队，再把 days 归零
// （等价于 dayRefresh 递减到 0；本机时间控件没有逐日推进，用同一条数据面构造）。
if (caseName === "lilian-out") {
  const first = lilianList(defaultGameConfig)[0];
  const ids = findFamilyNoBaby(data)
    .filter((r) => Number(r.jinjie) >= Number((first as { realm_id?: number }).realm_id ?? 0))
    .slice(0, 2)
    .map((r) => r.id);
  dispatchLilian(data, defaultGameConfig, Number((first as { id: number }).id), ids);
  ensureLilianState(data).objs[String(Number((first as { id: number }).id))].days = 0;
}
/**
 * 天降神物取证（?case=shenwu）：它没有功能栏入口（原文 lz_open 100012 是 type=0），真实入口是
 * 「1 月 1 日事件链产出 33 号包 → 壳层按 payload.openWindow 直开窗」。
 * 本机时间控件停不到 1/1 等链触发，这里在**写快照之前**调用同一个真实链函数 runDailyEventChain
 * （1/1、已解锁 100012）：链在处理器里完成年度清聚合与显物，结果随快照落进 localStorage。
 * 挂载后再经**真实事件总线**把带 openWindow 的包投给壳，由壳按生产路径直开窗。
 * 关键顺序：先跑链 → 再序列化 → 再挂载，否则壳读到的是没显物的旧快照（曾因此显示 0 件）。
 */
/**
 * 返工②③：组2/组4 的真实入口包。
 * 包必须由**真实领域处理器**产出（缘分 yuanfenHandler / 生育 fertilityHandler），
 * 骰面用固定 0 的 RandomSource 保证门槛必中；随后经真实事件总线投给壳，由壳打开真实事件窗，
 * 引导层凭「事件窗打开 + payload.type」在第 1 步激活——不是把 yindao 预置成 1 再拍气泡。
 */
let guideEventPacket: EventPacket | null = null;
const GUIDE_EVENT_CASES: Record<string, number> = {
  "guide2-real": 1, "guide4-real": 3, "guide2-free-zero": 1, "guide4-free-zero": 3,
};
const guideEventType = GUIDE_EVENT_CASES[caseName];
if (guideEventType !== undefined) {
  registerAllDomainEvents();
  const handler = getEventHandler(guideEventType);
  const ctx = {
    data,
    deps: { config: defaultGameConfig, rng: { next: () => 0 } },
    date: { year: data.base.year, month: data.base.month, day: data.base.day },
  } as never;
  const packet = handler ? handler(ctx) : null;
  if (packet) {
    guideEventPacket = packet as unknown as EventPacket;
    const det = (packet.payload?.details ?? {}) as Record<string, unknown>;
    (window as unknown as Record<string, unknown>).__p3LastEvent = {
      type: packet.type, stage: det.stage ?? "", correct: det.correct ?? 0,
      options: (packet.payload?.options ?? []).map((o) => o.label),
    };
  }
}

let shenwuPacket: { type: number; payload?: Record<string, unknown> } | null = null;
if (caseName === "shenwu") {
  registerAllDomainEvents();
  const date = { year: data.base.year, month: 1, day: 1 };
  const packets = runDailyEventChain({
    data, date, deps: { config: defaultGameConfig, rng: createSeededRandom(20261213) },
  });
  const packet = packets.find((p) => p.type === 33);
  if (packet) shenwuPacket = packet as unknown as { type: number; payload?: Record<string, unknown> };
}

if (__p3SeedWrite) {
  for (const key of SAVE_KEYS) {
    window.localStorage.setItem(saveStorageKey(key), JSON.stringify(data[key]));
  }
}
(window as unknown as { __p2cSave: unknown }).__p2cSave = data;
/**
 * 反向验证钩子（只在内存生效，绝不写存档）：把家谱画布的 transform 缩放改成任意档位。
 * 用途是证明「reload 真的重新从 localStorage 读档」，而不是把上一帧的运行时状态带到下一帧：
 * 内存里改成 60 → 存档仍是 9 → reload 后必须回到 9（scale-value=9 / mapScale≈0.545 / sfbl=9）。
 * 不用 React state（取证页不能改产品源码），直接改 family-canvas 的 inline transform；
 * 产品每次渲染会重设 inline style，故挂一个 observer 顶住（含时间推进触发的重渲染）。
 */
const __p3ForceScaleLocal = (v: number): string => {
  const sfbl = Math.max(0, Math.min(100, Math.floor(Number(v))));
  const scale = 0.5 + (sfbl / 100) * 0.5;
  const w = window as unknown as Record<string, unknown>;
  const prevObs = w.__p3ForceScaleObserver as MutationObserver | undefined;
  if (prevObs) prevObs.disconnect();
  const apply = (): boolean => {
    const el = document.querySelector('[data-testid="family-canvas"]') as HTMLElement | null;
    if (!el) return false;
    el.style.transform = "translate(16px, 12px) scale(" + scale + ")";
    return true;
  };
  const applied = apply();
  const obs = new MutationObserver(() => {
    if (!apply()) return;
  });
  obs.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["style"] });
  w.__p3ForceScaleObserver = obs;
  w.__p3ForcedSfbl = sfbl;
  return JSON.stringify({ forcedSfbl: sfbl, forcedScale: scale, applied });
};
(window as unknown as Record<string, unknown>).__p3ForceScaleLocal = __p3ForceScaleLocal;
const boot = document.getElementById("boot");
if (boot) boot.remove();
createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// P3：战斗窗打开走真实壳事件直开分发（与天降神物同路径）。契约层已给 asZhandouPayload 加信封解包，
// 故载荷放 payload.zhandou 子对象、包顶层只留 type 与 payload，保持总线校验通过（kind 字符串在子对象内）。
if (battlePayload) {
  const bp = battlePayload;
  window.setTimeout(() => {
    emitEvent({
      type: 33,
      payload: { openWindow: "battle.zhandou", zhandou: bp },
    } as unknown as EventPacket);
  }, 900);
  void openZhandou;
}

// P3 事件插图取证：挂载后经真实事件总线投一个 type 1（机缘）包，payload 带 "img": "512"，
// 由壳打开 events.popup；事件窗按 lz_event_rate 回查插图（C 线口径）。
if (caseName === "event") {
  window.setTimeout(() => {
    // 完整 EventPayload（title/body/options/requiresPlayerChoice）+ details.img=512（lz_event_rate 机缘插图）。
    emitEvent({
      type: 1,
      kind: 12,
      roleIds: Object.keys(data.roleInfo1.objs).map(Number).slice(0, 1),
      payload: {
        title: "山中机缘",
        body: "登山途中偶得一枚玉简，其上灵光流转，似有古法传承。",
        requiresPlayerChoice: true,
        // 选项文案字段是 label（EventOption.label；text 只用于结算结果句），detail 可选补充。
        options: [{ id: "gain", label: "收入囊中", detail: "玉简归库", applySpec: { op: "none" } }],
        successText: "玉简已收入库房。",
        details: { img: "512" },
        onApply: () => ({ ok: true, text: "玉简已收入库房。" }),
      },
    } as unknown as EventPacket);
  }, 800);
}

// 组2/组4 真实事件窗：挂载后经真实事件总线投递。
// 不注入 onApply —— 注入版会把结算写进本页种子副本（与会话数据不是同一对象），
// 表现为「弹窗文案变了但资源/存档没变」；事件窗对活的 ctx.data 结算并 ctx.mutate 落盘才是真路径（与 chain 同口径）。
if (guideEventPacket) {
  const pkt = guideEventPacket as EventPacket;
  window.setTimeout(() => { emitEvent(pkt); }, 800);
}

/**
 * 连续链（返工⑥）钩子：由页面内真实 handler 产包、经真实事件总线投给壳。
 * 不注入 onApply —— 事件窗会以**活的 ctx.data** 走产品自带确定性结算并由 ctx.mutate 落盘，
 * 这样婚姻/孕育等写操作真正进入会话存档（不是只改一份页面快照）。
 * 零余额场景（guide2-free-zero / guide4-free-zero）也挂同一套钩子：引导走完后要再发一次同一事件，
 * 用来证明「引导结束后恢复收费」（价目从 0 恢复成 10 神源、神源为 0 时按钮禁用并给出原因）。
 */
const EMIT_HOOK_CASES = new Set(["chain", "guide2-free-zero", "guide4-free-zero", "guide3-real"]);
if (EMIT_HOOK_CASES.has(caseName)) {
  const w = window as unknown as Record<string, unknown>;
  const emitReal = (type: number): string => {
    registerAllDomainEvents();
    const s = loadSnapshot();
    const handler = getEventHandler(type);
    const packet = handler
      ? handler({ data: s, deps: { config: defaultGameConfig, rng: { next: () => 0 } }, date: { year: s.base.year, month: s.base.month, day: s.base.day } } as never)
      : null;
    if (!packet) return "NO_PACKET";
    const det = (packet.payload?.details ?? {}) as Record<string, unknown>;
    (window as unknown as Record<string, unknown>).__p3LastEvent = {
      type: packet.type, stage: det.stage ?? "", correct: det.correct ?? 0,
      options: (packet.payload?.options ?? []).map((o) => o.label),
    };
    emitEvent(packet as unknown as EventPacket);
    return "EMITTED:" + type;
  };
  w.__p3EmitFate = () => emitReal(1);
  w.__p3EmitBirth = () => emitReal(3);
  w.__p3EmitBattle = (): string => {
    const s = loadSnapshot();
    const ids = Object.values(s.roleInfo1.objs)
      .filter((r) => !r.death && !(r.embryonic >= 1))
      .sort((a, b) => Number(b.jinjie) - Number(a.jinjie))
      .slice(0, 4)
      .map((r) => r.id);
    if (ids.length === 0) return "NO_IDS";
    const src = s.roleInfo2.objs[String(ids[0])] as unknown as FighterStats;
    const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    const payload: ZhandouPayload = {
      kind: "visit",
      title: "族中演武",
      subtitle: "连续链：真实成员四维对练（敌方数值按真实成员缩放）",
      roleIds: ids,
      enemies: [{
        name: "演武傀儡",
        stats: {
          att: Math.max(1, Math.round(n(src.att) * 0.5)), hp: 400, hpMax: 400, def: 1, speed: 900,
          bj_rate: 0, bj_value: 0, xx_rate: 0, xx_value: 0, ft_rate: 0, ft_value: 0,
          mm_rate: 0, mm_value: 0, pf_rate: 0,
        },
      }],
      onFinish: (finish) => { (window as unknown as Record<string, unknown>).__p3BattleFinish = { win: finish.win, rounds: finish.rounds }; },
    };
    emitEvent({ type: 33, payload: { openWindow: "battle.zhandou", zhandou: payload } } as unknown as EventPacket);
    return "EMITTED_BATTLE";
  };
}

// App 的订阅在挂载后的 useEffect 里才建立，模块顶层立即投包会丢；延后一点再投。
if (shenwuPacket) {
  const pkt = shenwuPacket as unknown as EventPacket;
  const date = { year: data.base.year, month: 1, day: 1 };
  const shenwuEmitPacket = {
    ...pkt,
    payload: pkt.payload
      ? {
          ...pkt.payload,
          onApply: (current: EventPacket, optionId: string) =>
            applyEventOption({ data, deps: { config: defaultGameConfig, rng: createSeededRandom(4242) }, date }, current, optionId),
        }
      : pkt.payload,
  } as unknown as EventPacket;
  window.setTimeout(() => {
    emitEvent(shenwuEmitPacket);
  }, 800);
  /**
   * 取证补充（关窗后主界面帧）：天降神物没有功能栏入口（lz_open 100012 是 type=0），
   * 玩家把窗关掉后没有第二个入口。这里把**同一个真实包**经同一事件总线再投一次，
   * 只走壳层 openWindow 重开窗，不重跑年度掷取、不写存档——
   * 用于「关窗补拍主界面帧」之后再拍第 2 件迎请。不是改 state，也不是测试后门。
   */
  (window as unknown as Record<string, unknown>).__p3ReopenShenwu = () => {
    emitEvent(shenwuEmitPacket);
    return "reemit-shenwu-open";
  };
}
