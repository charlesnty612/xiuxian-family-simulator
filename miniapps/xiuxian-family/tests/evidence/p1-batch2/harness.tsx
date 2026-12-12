/**
 * P1 第二批实测页（只用于取证截图，不进产品包、不被主界面引用）。
 *
 * 用的都是产品代码本身：
 * - 存档由 roster 的真实开局链建出来的（rollAncestor→createAncestor→commitGeneration→completeOpening），
 *   不是手搓的假档；
 * - 事件包由真实处理器产生（type 1/3/7/12/19/29 + 经营线 2/5/8/11），门槛骰按种子试到命中；
 * - 选项点击走真实的 EventPopupView，结算走真实 applyEventOption（含领域结算器、多步 next）；
 * - 功法窗是真实的 GongfaWindow 组件。
 *
 * 用法（URL 参数）：
 *   ?case=<key>                必填，见 CASES
 *   &pick=<n>                  可选，渲染后真实点击第 n 个事件选项按钮（0 起）
 *   &pick2=<n>                 可选，第一步之后继续点第 n 个（多步事件专用）
 *   &gd=1                      显示功法窗
 *   &member=<id>               功法窗选中的成员（可选）
 * 页面顶部 banner 会打印 case、事件类型、选项 id 与存档读数，便于截图自带读数。
 */
import { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { createDefaultSave } from "../../../src/core/defaultSave.js";
import { defaultGameConfig } from "../../../src/core/configRuntime.js";
import { createSeededRandom } from "../../../src/core/random.js";
import type { SaveData } from "../../../src/core/types.js";
import {
  commitGeneration, completeOpening, createAncestor, createRole, indexBloodFamily, indexDaiBelong,
  indexFemaleRole, rollAncestor, rollGeneration, totemChoices,
} from "../../../src/core/roster.js";
import { addConst, getRole1 } from "../../../src/core/settlement.js";
import { addProp } from "../../../src/core/propStore.js";
import { applyEventOption, registerAllDomainEvents } from "../../../src/core/events/index.js";
import { EventPopupView } from "../../../src/ui/windows/EventWindow.js";
import type { EventContext, EventPacket } from "../../../src/core/events/types.js";
import { domain as marriageDomain } from "../../../src/core/events/domain/marriage.js";
import { domain as rosterDomain } from "../../../src/core/events/domain/roster.js";
import { domain as economyDomain } from "../../../src/core/events/domain/economy.js";
import { domain as cultivationDomain } from "../../../src/core/events/domain/cultivation.js";
import { GongfaWindow } from "../../../src/ui/windows/GongfaWindow.js";

registerAllDomainEvents();

interface CtxLike {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const params = new URLSearchParams(location.search);
const CASE = params.get("case") ?? "yuanfen";
const PICK = params.get("pick");
const PICK2 = params.get("pick2");
const SHOW_GONGFA = params.get("gd") === "1";

const DAY = { year: 16, month: 1, day: 11 } as const;

/** 真实开局链建出的存档 + 让各事件可达的前置（配偶/子嗣/资源/图腾等级/评价阶）。 */
function buildSave(): SaveData {
  const data = createDefaultSave(1730000000000);
  const deps = { config: defaultGameConfig, rng: createSeededRandom(20261212) };
  const preview = rollAncestor(defaultGameConfig, createSeededRandom(20261212));
  const anc = createAncestor(data, deps, { ...preview, xing: "王", ming: "玄德" });
  commitGeneration(data, rollGeneration(defaultGameConfig, createSeededRandom(777)));
  const totemId = Number((totemChoices(defaultGameConfig)[0] as { id?: unknown }).id ?? 201);
  completeOpening(data, deps, totemId);
  data.base.year = DAY.year; data.base.month = DAY.month; data.base.day = DAY.day;
  data.jzttInfo.lv = 40;
  data.shijiaInfo.titId = 8;
  addConst(data, [1, 5000000]);
  addConst(data, [2, 20000]);
  addConst(data, [3, 5000]);
  addConst(data, [4, 2000]);
  data.dazhenInfo.num = 200;
  addProp(data, 4101, 10);
  addProp(data, 4102, 10);
  // 配偶（女方进 femaleRole）+ 若干子嗣；再留一名未婚成员供缘分尝试
  const ancRow = getRole1(data, anc.roleId)!;
  const wife = createRole(data, deps, 1, {
    xing: "李", ming: "婉", sex: 2, age: 21, tianz: 320, jinjie: 6, body: 3, stamp: 2, hou: 5, peiou: ancRow.id,
  });
  ancRow.peiou = wife.id;
  // 候选池全部靠索引推进（findYuanfenRen/fertilityCandidates 都遍历 bloodFamily / femaleRole，
  // 只建 roleInfo1 行不进索引的话这些事件永远没有候选——首版截图就是这个原因空池）。
  indexBloodFamily(data, wife.id);
  indexDaiBelong(data, 1, wife.id);
  indexFemaleRole(data, wife.id);
  const kidIds: number[] = [];
  // 只给这对夫妇 2 个孩子：原作排除链 child.length>=3 就退出候选，生满三胎会让 type 3 永远无候选。
  for (let i = 0; i < 2; i++) {
    const kid = createRole(data, deps, 2, {
      xing: "王", ming: ["承明", "承正"][i] as string, sex: i === 1 ? 2 : 1,
      age: 20 + i * 4, tianz: 160 + i * 10, jinjie: 4 + i, body: 4, stamp: 1, hou: 3,
    });
    kidIds.push(kid.id);
    ancRow.child.push(kid.id);
    const wifeRow = getRole1(data, wife.id)!;
    if (!Array.isArray(wifeRow.child)) wifeRow.child = [];
    wifeRow.child.push(kid.id);
    const kr = getRole1(data, kid.id)!;
    kr.parent1 = ancRow.id;
    kr.parent2 = wife.id;
    indexBloodFamily(data, kid.id);
    indexDaiBelong(data, 2, kid.id);
    if (i === 1) indexFemaleRole(data, kid.id);
  }
  // 第三代再补一名已育成员（不计入这对夫妇的孩子，避免触发 child>=3 排除）
  const extra = createRole(data, deps, 3, { xing: "王", ming: "承远", sex: 1, age: 26, tianz: 150, jinjie: 3, body: 4, stamp: 1, hou: 3 });
  indexBloodFamily(data, extra.id);
  indexDaiBelong(data, 3, extra.id);
  // 未婚候选（缘分用）：18 岁以上、有境界与印记、无配偶
  const single = createRole(data, deps, 2, { xing: "王", ming: "承志", sex: 1, age: 24, tianz: 200, jinjie: 5, body: 5, stamp: 1 });
  indexBloodFamily(data, single.id);
  indexDaiBelong(data, 2, single.id);
  return data;
}

function ctxOf(data: SaveData, seed: number): EventContext {
  return { data, deps: { config: defaultGameConfig, rng: createSeededRandom(seed) }, date: { ...DAY } };
}

/** 用真实处理器试种子直到命中（门槛是万分率骰，命中与否只取决于种子）。 */
function firstHit(data: SaveData, handler: (ctx: EventContext) => EventPacket | null, seedFrom = 1, seedTo = 6000): { packet: EventPacket; seed: number } | null {
  for (let seed = seedFrom; seed <= seedTo; seed++) {
    const p = handler(ctxOf(data, seed));
    if (p) return { packet: p, seed };
  }
  return null;
}

type CaseDef = {
  key: string;
  title: string;
  /** 事件类型（功法窗为 null） */
  type: number | null;
  run: () => { data: SaveData; packet?: EventPacket; seed?: number; bornId?: number; wifeId?: number };
};

const CASES: Record<string, CaseDef> = {
  yuanfen: {
    key: "yuanfen", title: "type 1 缘分（相遇→婚礼 多步）", type: 1,
    run: () => {
      const data = buildSave();
      const hit = firstHit(data, marriageDomain.handlers[1]);
      return { data, packet: hit?.packet, seed: hit?.seed };
    },
  },
  fertility: {
    key: "fertility", title: "type 3 孕育（确认/付神源刷新/放弃）", type: 3,
    run: () => {
      const data = buildSave();
      const hit = firstHit(data, marriageDomain.handlers[3]);
      return { data, packet: hit?.packet, seed: hit?.seed };
    },
  },
  birth: {
    key: "birth", title: "type 3 出生公告（自动型）", type: 3,
    run: () => {
      const data = buildSave();
      const deps = { config: defaultGameConfig, rng: createSeededRandom(9) };
      // 直接从真实建胚胎路径造一个当日新生儿（不入胚胎队列，作为已出世者）
      const ancRow = getRole1(data, Number(data.shijiaInfo.jzId))!;
      const wifeId = Number(ancRow.peiou);
      const kids = Object.keys(data.roleInfo1.objs).length;
      void kids;
      const baby = createRole(data, deps, 3, { xing: "王", ming: "承安", sex: 1, age: 1, tianz: 180, jinjie: 0, body: 4, stamp: 0 });
      getRole1(data, baby.id)!.parent1 = ancRow.id;
      getRole1(data, baby.id)!.parent2 = wifeId;
      const ctx: EventContext = { ...ctxOf(data, 7), bornIds: [baby.id] };
      const packet = marriageDomain.handlers[3](ctx) ?? undefined;
      return { data, packet, bornId: baby.id, wifeId };
    },
  },
  emotion: {
    key: "emotion", title: "type 12 增进感情（三项/付仙晶换一批/婉拒）", type: 12,
    run: () => {
      const data = buildSave();
      const hit = firstHit(data, marriageDomain.handlers[12]);
      return { data, packet: hit?.packet, seed: hit?.seed };
    },
  },
  stampwake: {
    key: "stampwake", title: "type 7 印记觉醒（自动型，6 月 6 日）", type: 7,
    run: () => {
      const data = buildSave();
      const deps = { config: defaultGameConfig, rng: createSeededRandom(3) };
      // 造一个未觉醒的幼年成员，把日期设到 6 月 6 日
      createRole(data, deps, 3, { xing: "王", ming: "承觉", sex: 1, age: 4, tianz: 120, jinjie: 1, body: 3, stamp: 0 });
      const ctx: EventContext = { data, deps: { config: defaultGameConfig, rng: createSeededRandom(5) }, date: { year: 16, month: 6, day: 6 } };
      const packet = rosterDomain.handlers[7](ctx) ?? undefined;
      return { data, packet };
    },
  },
  stampchange: {
    key: "stampchange", title: "type 19 印记变化（冲击更高品阶 / 随机变换）", type: 19,
    run: () => {
      const data = buildSave();
      const hit = firstHit(data, rosterDomain.handlers[19]);
      return { data, packet: hit?.packet, seed: hit?.seed };
    },
  },
  buygongfa: {
    key: "buygongfa", title: "type 29 购买功法（三档出价）", type: 29,
    run: () => {
      const data = buildSave();
      const hit = firstHit(data, cultivationDomain.handlers[29]);
      return { data, packet: hit?.packet, seed: hit?.seed };
    },
  },
  qiwu: {
    key: "qiwu", title: "type 8 奇物（三处可选）", type: 8,
    run: () => {
      const data = buildSave();
      const hit = firstHit(data, economyDomain.handlers[8]);
      return { data, packet: hit?.packet, seed: hit?.seed };
    },
  },
  trader: {
    key: "trader", title: "type 11 奇物商人（逐件选购）", type: 11,
    run: () => {
      const data = buildSave();
      const hit = firstHit(data, economyDomain.handlers[11]);
      return { data, packet: hit?.packet, seed: hit?.seed };
    },
  },
  estate: {
    key: "estate", title: "type 2 产业（两档办理）", type: 2,
    run: () => {
      const data = buildSave();
      const hit = firstHit(data, economyDomain.handlers[2]);
      return { data, packet: hit?.packet, seed: hit?.seed };
    },
  },
  guard: {
    key: "guard", title: "type 5 图腾守护（接受 / 五倍神源）", type: 5,
    run: () => {
      const data = buildSave();
      const hit = firstHit(data, economyDomain.handlers[5]);
      return { data, packet: hit?.packet, seed: hit?.seed };
    },
  },
  gongfa: {
    key: "gongfa", title: "功法窗（开局按图腾预建的 40 部专属功法）", type: null,
    run: () => ({ data: buildSave() }),
  },
};

const def = CASES[CASE] ?? CASES.yuanfen;

function readNums(data: SaveData): string {
  const gf = Object.keys(data.gfInfo.objs).length;
  const people = Object.keys(data.roleInfo1.objs).length;
  return "存档读数：灵石 " + data.base.gold + " · 仙晶 " + data.base.diamond + " · 神源 " + data.base.shenyuan +
    " · 推演点 " + data.base.tuiyan + " · 成员 " + people + " · 功法池 " + gf + " 行 · 图腾 lv" + data.jzttInfo.lv +
    " · 日期 " + data.base.year + "年" + data.base.month + "月" + data.base.day + "日";
}

function App(): React.ReactElement {
  const built = useMemo(() => def.run(), []);
  const [data] = useState<SaveData>(built.data);
  const [tick, setTick] = useState(0);
  const packet = built.packet;
  const ctx: CtxLike = {
    data,
    mutate: (fn) => { fn(); setTick((t) => t + 1); },
    close: () => {},
    open: () => {},
    payload: packet,
    refresh: () => setTick((t) => t + 1),
  };
  void tick;

  // 真实点击：渲染后按 pick / pick2 点真按钮（不是改 state 假装已结算）
  useEffect(() => {
    const fire = (indexText: string | null, delay: number): number => {
      if (indexText === null) return 0;
      const idx = Number(indexText);
      return window.setTimeout(() => {
        const buttons = document.querySelectorAll('[aria-label="事件选项"] button');
        const btn = buttons[idx] as HTMLButtonElement | undefined;
        if (btn) btn.click();
      }, delay);
    };
    const t1 = fire(PICK, 60);
    const t2 = fire(PICK2, 260);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
  }, []);

  const banner = document.getElementById("banner");
  if (banner) {
    const optIds = (packet?.payload?.options ?? []).map((o) => o.id).join(" | ");
    banner.innerHTML =
      "<b>" + def.title + "</b> · case=" + def.key +
      (packet ? " · 事件类型 " + packet.type + (packet.kind !== undefined ? " kind " + packet.kind : "") : "") +
      (packet ? " · 需要选择 " + String(packet.payload?.requiresPlayerChoice) : "") +
      (optIds ? " · 选项 " + optIds : "") +
      (PICK !== null ? " · 已点第 " + PICK + " 项" : "") +
      (PICK2 !== null ? " · 再点第 " + PICK2 + " 项" : "") +
      "<br/><span id=\"nums\">" + readNums(data) + "</span>";
  }

  if (SHOW_GONGFA || def.key === "gongfa") {
    return <div className="win"><GongfaWindow ctx={ctx} /></div>;
  }
  if (!packet) {
    return <div className="win"><h2>{def.title}</h2><p>本次种子范围内未命中门槛（不该出现，请换种子）。</p></div>;
  }
  const bound: EventPacket = {
    ...packet,
    payload: packet.payload
      ? {
          ...packet.payload,
          onApply: (current: EventPacket, optionId: string) =>
            applyEventOption(ctxOf(data, Number(built.seed ?? 1) + 999983), current, optionId),
        }
      : packet.payload,
  };
  return <div className="win"><EventPopupView ctx={{ ...ctx, payload: bound }} /></div>;
}

createRoot(document.getElementById("root")!).render(<App />);
