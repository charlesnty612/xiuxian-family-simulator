/**
 * 成员详情（roster.memberDetail，payload { roleId }）：域 A 表现层。
 *
 * 业务与数值一律沿用 P0/P1 的纯函数（getRole1 / getShowRoleAttInfo / sublineView /
 * upgradeDanThree / equipGongfa / unequipGongfa），本文件只换表现：头像、状态标签、
 * 四维独立数值卡、可点功法槽 + 功法列表浮层、星标切换。
 *
 * 口径：
 * - 首屏第一屏放最关心的三件事：境界、修为进度、状态标签；四维独立成 4 格数值卡；
 * - 标题条与关闭钮由窗口外壳统一渲染，正文不再自绘；
 * - 数值统一 formatNumber；禁用原因走 WxButton disabledReason；反馈走 toast()。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { iconForResource } from "../assets/index.js";
import {
  Avatar,
  Card,
  DescList,
  Drawer,
  EmptyState,
  Glyph,
  Icon,
  ListItem,
  LockedState,
  Notice,
  ScrollRegion,
  Section,
  StatGrid,
  StickyFooter,
  Tag,
  WxButton,
  formatNumber,
  type DescItem,
} from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { maybePlayEmoteVoice } from "../audio/emote.js";
import { toast } from "../feedback/index.js";
import { lifespanInfoOf, lifespanWarnText } from "../shell/lifespan.js";
import { toggleStar, useUiPrefs } from "../shell/uiPrefs.js";
import { defaultGameConfig, type GameConfig } from "../../core/configRuntime.js";
import { generationCharOf, formatLifeRecords, queryRelation, rosterRow } from "../../core/roster.js";
import { createSeededRandom } from "../../core/random.js";
import { resourceLabel } from "../../core/resourceLabels.js";
import { checkConst, getRole1, getShowRoleAttInfo } from "../../core/settlement.js";
import { danUpgradeCost, sublineView, upgradeDanThree } from "../../core/subline.js";
import {
  GONGFA_KINDS,
  equipGongfa,
  gongfaCapacity,
  gongfaMainDelta,
  gongfaPool,
  gongfaRowFor,
  unequipGongfa,
} from "../../core/gongfa.js";
import { gongfaArtOf } from "./GongfaWindow.js";
import type { RosterWindowCtx } from "./StartWizard.js";
import type { SaveData } from "../../core/types.js";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function sexText(sex: number): string {
  return sex === 2 ? "女" : sex === 1 ? "男" : "未知";
}
function xlText(isXl: number): string {
  if (isXl === -1) return "已满级停修";
  if (isXl === 1) return "修炼中";
  return "停修（灵石不足）";
}

const KIND_NAMES: Record<number, string> = { 1: "真元", 2: "杀伐", 3: "气血", 4: "炼体", 5: "步法" };

/**
 * 查找功法当前第一个空闲席位下标（0 .. cap - 1）；无空席或未拥有返回 -1。
 * `equipGongfa` 的 `slot` 是功法自身 `gf.num` 的席位下标，不是成员的 `gongfaPos` 类型下标。
 */
export function findFreeGongfaSeat(
  data: import("../../core/types.js").SaveData,
  config: typeof defaultGameConfig,
  gongId: number,
): number {
  const gf = data.gfInfo?.objs?.[String(gongId)];
  if (!gf) return -1;
  const cap = gongfaCapacity(config, gongId, gf.lv);
  if (!(cap > 0)) return -1;
  const occupants = Array.isArray(gf.num) ? gf.num : [];
  for (let i = 0; i < cap; i += 1) {
    if (!(Number(occupants[i]) > 0)) return i;
  }
  return -1;
}

const EQUIP_ERR: Record<string, string> = {
  locked: "图腾等级不足，暂不能装配。",
  "no-gongfa": "功法不存在。",
  "no-role": "成员不可装配（需在世且已觉醒印记）。",
  "bad-slot": "槽位无效。",
  full: "该槽位超出当前容量。",
  occupied: "该成员已在本功法其它槽位。",
};

/**
 * 成员详情的「上一位 / 下一位」浏览顺序（第 20 批，P1-6）：
 * 在世且非胚胎成员，族长排第一，其余按 id 升序——与改名窗的选人顺序一致，
 * 避免玩家在详情里翻到已故先祖或未出世的胚胎。
 */
export function memberNavIds(data: SaveData): number[] {
  const list: Array<{ id: number; isJz: boolean }> = [];
  for (const key of Object.keys(data.roleInfo1.objs)) {
    const r = data.roleInfo1.objs[key];
    if (!r) continue;
    if (num(r.death) > 0) continue;
    if (num(r.embryonic) >= 1) continue;
    list.push({ id: num(r.id), isJz: num(data.shijiaInfo.jzId) === num(r.id) });
  }
  list.sort((a, b) => (a.isJz === b.isJz ? a.id - b.id : a.isJz ? -1 : 1));
  return list.map((x) => x.id);
}

/**
 * 在当前顺序里取上一位 / 下一位（delta = -1 / +1）；到两端回绕，让玩家能一直点下去。
 * 当前成员不在顺序里（已故、胚胎或空列表）返回 null——此时详情窗不显示切换条。
 */
export function memberNavTarget(ids: readonly number[], currentId: number, delta: -1 | 1): number | null {
  const i = ids.indexOf(currentId);
  if (i < 0 || ids.length === 0) return null;
  return ids[(i + delta + ids.length) % ids.length];
}

/** 亲属展示数据（第 25 批）：成员详情「亲属」分区用的一行摘要。 */
export interface MemberKin {
  id: number;
  name: string;
  generation: number;
  realm: string;
  alive: boolean;
  embryonic: boolean;
  age: number;
}

export interface MemberKinGroups {
  parents: MemberKin[];
  spouse: MemberKin[];
  children: MemberKin[];
}

/** 有限数值归一：有限 Number 否则 0。 */
function finiteNumber(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function kinOf(data: SaveData, config: GameConfig, id: number): MemberKin | null {
  const row = getRole1(data, id);
  if (!row) return null;
  const name = (str(row.xing) + str(row.ming)) || ("#" + id);
  const generation = finiteNumber(row.tabId);
  const jinjie = finiteNumber(row.jinjie);
  const realmRow = rosterRow(config, "lz_realm", jinjie);
  const realm = realmRow && realmRow.name != null && String(realmRow.name) !== ""
    ? String(realmRow.name)
    : "境界#" + jinjie;
  return {
    id,
    name,
    generation,
    realm,
    alive: !Number(row.death),
    embryonic: Number(row.embryonic) === 1,
    age: finiteNumber(row.age),
  };
}

/** 按候选顺序收集亲属：有限正数、按 id 去重、跳过自己、跳过存档无行。 */
function collectKin(data: SaveData, config: GameConfig, roleId: number, candidates: readonly unknown[]): MemberKin[] {
  const out: MemberKin[] = [];
  const seen = new Set<number>();
  for (const raw of candidates) {
    const id = Number(raw);
    if (!Number.isFinite(id) || !(id > 0)) continue;
    if (id === roleId || seen.has(id)) continue;
    seen.add(id);
    const k = kinOf(data, config, id);
    if (k) out.push(k);
  }
  return out;
}

/** 成员亲属（父母 / 配偶 / 子女）：纯读存档，父←parent1→parent2、配偶←peiou、子女←child 原序。 */
export function memberKin(data: SaveData, config: GameConfig, roleId: number): MemberKinGroups {
  const r = getRole1(data, roleId);
  if (!r) return { parents: [], spouse: [], children: [] };
  const parents = [num(r.parent1), num(r.parent2)];
  const spouse = [num(r.peiou)];
  const children = Array.isArray(r.child) ? r.child : [];
  return {
    parents: collectKin(data, config, roleId, parents),
    spouse: collectKin(data, config, roleId, spouse),
    children: collectKin(data, config, roleId, children),
  };
}

function kinMeta(k: MemberKin): string {
  const gen = k.generation > 0 ? "第 " + k.generation + " 代" : "第 — 代";
  const ageText = k.embryonic ? "孕育中" : k.alive ? k.age + " 岁" : "享年 " + k.age + " 岁";
  return gen + " · " + k.realm + " · " + ageText;
}

function kinStatus(k: MemberKin): "孕育中" | "在世" | "已故" {
  return k.embryonic ? "孕育中" : k.alive ? "在世" : "已故";
}

function kinTone(k: MemberKin): "danger" | "jade" | "muted" {
  return k.embryonic ? "danger" : k.alive ? "jade" : "muted";
}

/** 确定性种子：由成员/境界/三子项 id/资源等存档要点派生 FNV-1a（照 EventWindow.stableSeed，无墙钟）。 */
function stableDanSeed(data: import("../../core/types.js").SaveData, roleId: number, jinjie: number, dan: [number, number, number]): number {
  let h = 2166136261 >>> 0;
  const mix = (n: number) => { h = Math.imul(h ^ (n | 0), 16777619) >>> 0; };
  mix(roleId); mix(jinjie); mix(dan[0]); mix(dan[1]); mix(dan[2]);
  mix(data.base.year); mix(data.base.month); mix(data.base.day);
  mix(data.base.gold); mix(data.base.diamond); mix(data.base.tuiyan); mix(data.base.shenyuan);
  mix(num(data.shijiaInfo.impetus));
  return h >>> 0;
}

export function MemberDetailView(props: { ctx: RosterWindowCtx }): ReactElement {
  const { ctx } = props;
  const data = ctx.data;
  const cfg = defaultGameConfig;
  const payload = (ctx.payload ?? {}) as { roleId?: unknown };
  // 功能栏「成员」入口没有 payload：回落到族长（与家谱顶部节点一致），避免玩家看到空窗。
  const anchorId = num(data.shijiaInfo.jzId) || num(data.shijiaInfo.firstId);
  /** 第 20 批：切换当前查看的成员（组件内态，换窗/关窗即回到 payload 指向的成员）。 */
  const [roleId, setRoleId] = useState<number>(() => num(payload.roleId) || anchorId);
  const r1 = roleId ? getRole1(data, roleId) : undefined;
  const [danMsg, setDanMsg] = useState<string>("");
  // 功法浮层当前打开的功法类型（0 = 关闭，1..5 对应真元/杀伐/气血/炼体/步法）；组件内态，关窗即失。
  const [openKind, setOpenKind] = useState<number>(0);
  const prefs = useUiPrefs();
  const starred = r1 ? prefs.starredRoleIds.includes(r1.id) : false;

  if (!r1) {
    return (
      <section aria-label="成员详情" className="wx-stack wx-mbr-detail" data-testid="member-detail">
        <EmptyState
          title="未找到该成员"
          description="可能已不在族中；请从家谱点选族人查看。"
          icon="user"
        />
      </section>
    );
  }

  const r3 = data.roleInfo3.objs[String(r1.id)];
  const realm = rosterRow(cfg, "lz_realm", num(r1.jinjie));
  const nextRealm = rosterRow(cfg, "lz_realm", num(r1.jinjie) + 1);
  const body = rosterRow(cfg, "lz_body", num(r1.body));
  const stamp = num(r1.stamp) ? rosterRow(cfg, "lz_stamp", num(r1.stamp)) : undefined;
  const peakRow = num(r1.peak) ? data.xFInfo.objs[String(r1.peak)] : undefined;
  const peakCfg = peakRow ? rosterRow(cfg, "lz_peak", num(peakRow.id)) : undefined;
  const att = getShowRoleAttInfo(data, { config: cfg, rng: { next: () => 0 } }, r1.id);
  const zi = generationCharOf(data, num(r1.tabId));
  const life = formatLifeRecords(data, cfg, r1.id);
  const relToAnchor = anchorId && anchorId !== r1.id ? queryRelation(data, cfg, anchorId, r1.id) : null;
  const expNeed = nextRealm ? num(nextRealm.exp) : 0;
  const isXl = num(r3?.isXl);
  const isEmbryonic = num(r1.embryonic) >= 1;
  const isZhuyan = num(r1.zhuyan) > 0;
  const realmName = realm ? str(realm.name) : "未知境界";
  const bodyName = body ? str(body.name) : num(r1.body) > 0 ? "灵根（暂无资料）" : "暂无灵根";
  const peakText = num(r1.peak) === 0 ? "未入峰" : peakCfg ? str(peakCfg.name) : "未知仙峰";
  const statusText = isEmbryonic ? "孕育中（尚未出世）" : r3 ? xlText(isXl) : "—";
  /** V2.1 寿元预警：只在数据侧有寿元口径时出角标（见 shell/lifespan.ts）。 */
  const lifeInfo = lifespanInfoOf(r1, realm);

  const detailItems: DescItem[] = [
    { label: "姓名", value: r1.xing + r1.ming },
    { label: "字辈", value: zi ? zi : "（无字辈）" },
    { label: "性别", value: sexText(num(r1.sex)) },
    { label: "年龄", value: num(r1.age) + " 岁" },
    { label: "辈分", value: "第 " + num(r1.tabId) + " 代" },
    { label: "天资", value: formatNumber(num(r1.tianz)) },
    { label: "灵根", value: bodyName },
    { label: "印记", value: stamp ? str(stamp.name) : "尚未觉醒" },
    { label: "仙峰", value: peakText },
    { label: "修为（月增）", value: formatNumber(r3 ? num(r3.expDay) : 0) },
    { label: "月耗灵石", value: formatNumber(r3 ? num(r3.lsUse) : 0) },
    { label: "修炼状态", value: statusText },
    { label: "暗疾", value: formatNumber(num(r1.anji)) },
  ];

  // 仙路子线：视图与成本为纯计算（不消耗随机），用固定桩 rng 仅满足统一 deps 签名；
  // 真正升阶（仙路区块按钮）另用种子源走 upgradeDanThree 复刻 upEven。
  const subDeps = { config: cfg, rng: { next: () => 0 } };
  const subItems = sublineView(data, subDeps, r1.id);
  // 未觉醒的子项是「未知」占位（品阶/加成/声望均为 0），不上屏；只展示已成型的子项。
  const awakened = subItems.filter((it) => it.name !== "未知");
  const danCost = danUpgradeCost(data, subDeps, r1.id);
  const canAffordDan = danCost ? checkConst(data, danCost) : false;
  const danKnown = subItems.some((it) => it.table === "lz_jiedan" && it.id > 0);
  const danBlockReason = !danCost ? "" : !canAffordDan ? resourceLabel(danCost[0]) + "不足" : "";

  const onUpgradeDan = (): void => {
    if (danBlockReason) {
      toast(danBlockReason, "error");
      playSfx("error");
      return;
    }
    let msg = "";
    ctx.mutate(() => {
      const seed = stableDanSeed(data, r1.id, num(r1.jinjie), [num(r3?.danX), num(r3?.danW), num(r3?.danG)]);
      const res = upgradeDanThree(data, { config: cfg, rng: createSeededRandom(seed) }, r1.id);
      msg = res.text;
    });
    if (msg) setDanMsg(msg);
    toast(msg || "结丹子项已升阶。", msg ? "success" : "info");
    playSfx("levelup");
    ctx.refresh();
  };

  // 功法槽：gongfaPos 按功法类型（1..5）记 gongId；gongfaIds 为本成员已装功法列表（r3.gongfa）。
  const gongfaIds = r3 ? (r3.gongfa ?? []) : [];
  const posArr = Array.isArray(r1.gongfaPos) ? r1.gongfaPos : [];
  const gongfaSlots = GONGFA_KINDS.map((kind) => {
    const gpos = num(posArr[kind]);
    const gongId = gpos > 0 ? gpos : 0;
    const gRow = gongId ? gongfaRowFor(cfg, gongId) : undefined;
    const gName = gRow ? str((gRow as { name?: unknown }).name) : "";
    return { kind, label: KIND_NAMES[kind] ?? ("槽" + kind), gongId, gName, occupied: gongId > 0 };
  });

  // 浮层功法池：仅展示当前所点功法类型（openKind）中已解锁的功法，按主增量降序（并列 id 升序确定化）；未解锁功法不上屏。
  const gongfaDeps = { config: cfg, rng: { next: () => 0 } };
  const drawerPool = (openKind > 0 ? gongfaPool(data, gongfaDeps, openKind).filter((p) => !p.locked) : [])
    .slice()
    .sort((a, b) => gongfaMainDelta(gongfaRowFor(cfg, b.id)) - gongfaMainDelta(gongfaRowFor(cfg, a.id)) || a.id - b.id);

  const onSlotClick = (kind: number): void => { setOpenKind(kind); playSfx("click"); };

  // 第 20 批：上一位 / 下一位（在世成员，族长首位，两端回绕）；当前成员已故 / 胚胎时不显示切换条。
  const navIds = memberNavIds(data);
  const navIndex = navIds.indexOf(r1.id);
  const showNav = navIndex >= 0 && navIds.length > 1;
  /** 第 25 批：窗内切到另一位族人（亲属芯片 / 上一位 / 下一位共用，一次点击只播一次音）。 */
  const jumpTo = (id: number): void => {
    if (id === r1.id) return;
    setRoleId(id);
    setOpenKind(0);
    setDanMsg("");
    playSfx("click");
  };
  const goMember = (delta: -1 | 1): void => {
    const target = memberNavTarget(navIds, r1.id, delta);
    if (target === null || target === r1.id) return;
    jumpTo(target);
  };
  const kin = memberKin(data, cfg, r1.id);

  const onDrawerPick = (gongId: number): void => {
    const equipped = gongfaIds.includes(gongId);
    if (equipped) {
      ctx.mutate(() => { unequipGongfa(data, gongfaDeps, gongId, r1.id); });
      toast("已撤下功法。", "info");
      playSfx("cancel");
      setOpenKind(0);
      ctx.refresh();
      return;
    }
    const seat = findFreeGongfaSeat(data, cfg, gongId);
    if (seat < 0) {
      // 席位上限读 lz_gong_up.num；为 0 是表行缺失，不是「被占满」，两者别用同一句文案糊过去。
      const gf = data.gfInfo.objs[String(gongId)];
      const cap = gf ? gongfaCapacity(cfg, gongId, gf.lv) : 0;
      toast(
        cap > 0 ? "该功法席位已满，请前往「修炼 · 功法」调整席位。" : "该功法的席位配置缺失，暂无法装配。",
        "error",
      );
      playSfx("error");
      return;
    }
    let err = "";
    ctx.mutate(() => {
      const res = equipGongfa(data, gongfaDeps, gongId, r1.id, seat);
      if (res !== "ok") err = EQUIP_ERR[res] ?? "装配未生效。";
    });
    if (err) {
      toast(err, "error");
      playSfx("error");
    } else {
      toast("已装配功法。", "success");
      playSfx("confirm");
      setOpenKind(0);
    }
    ctx.refresh();
  };

  return (
    <section aria-label="成员详情" className="wx-stack wx-mbr-detail" data-testid="member-detail">
      {showNav ? (
        <div className="wx-mbr-nav" data-testid="member-nav">
          <WxButton
            size="sm"
            variant="ghost"
            testId="member-prev"
            ariaLabel="上一位在世族人"
            onClick={() => goMember(-1)}
          >
            {"‹ 上一位"}
          </WxButton>
          <span className="wx-mbr-nav-pos" data-testid="member-nav-pos">
            {"在世第 " + (navIndex + 1) + " / " + navIds.length + " 位"}
          </span>
          <WxButton
            size="sm"
            variant="ghost"
            testId="member-next"
            ariaLabel="下一位在世族人"
            onClick={() => goMember(1)}
          >
            {"下一位 ›"}
          </WxButton>
        </div>
      ) : null}
      <Card tone="flat" padding="sm" className="wx-mbr-head-card">
        <div className="wx-mbr-head">
          <button
            type="button"
            className="wx-mbr-avatar-btn"
            data-testid="member-avatar"
            aria-label={"与 " + (r1.xing + r1.ming) + " 互动"}
            title="点一点头像，偶尔会听到族人的声音"
            onClick={() => {
              maybePlayEmoteVoice();
            }}
          >
            <Avatar
              role={r1}
              size={72}
              alt={isEmbryonic ? "胚胎" : (r1.xing + r1.ming)}
              className={isEmbryonic ? "wx-mbr-avatar-embryo" : "wx-mbr-avatar"}
            />
          </button>
          <div className="wx-mbr-head-main">
            <h2 className="wx-mbr-name" data-testid="member-name">
              {r1.xing}{r1.ming}
            </h2>
            <div className="wx-mbr-tags">
              <span data-testid="member-sex"><Tag tone="ink">{sexText(num(r1.sex))}</Tag></span>
              <span data-testid="member-realm"><Tag tone="jade">{realmName}</Tag></span>
              <span data-testid="member-age"><Tag tone="muted">{num(r1.age) + " 岁"}</Tag></span>
              <span data-testid="member-tianz"><Tag tone="gold">{"天资 " + formatNumber(num(r1.tianz))}</Tag></span>
              <span data-testid="member-body"><Tag tone="jade">{"灵根 " + bodyName}</Tag></span>
              <span data-testid="member-stamp"><Tag tone="ink">{"印记 " + (stamp ? str(stamp.name) : "尚未觉醒")}</Tag></span>
              {isZhuyan ? <span data-testid="member-zhuyan"><Tag tone="gold">已驻颜</Tag></span> : null}
              {isEmbryonic ? <span data-testid="member-embryonic"><Tag tone="danger">孕育中</Tag></span> : null}
              {lifeInfo?.warn ? (
                <span data-testid="member-lifespan"><Tag tone="warn">{lifespanWarnText(lifeInfo)}</Tag></span>
              ) : null}
            </div>
            <div className="wx-mbr-head-actions">
              <WxButton
                size="sm"
                variant={starred ? "primary" : "ghost"}
                onClick={() => { toggleStar(r1.id); playSfx("click"); }}
                testId="member-star"
              >
                <Glyph name="star" size={14} />
                {starred ? "已星标" : "星标"}
              </WxButton>
            </div>
          </div>
        </div>
      </Card>

      <StatGrid
        columns={2}
        items={[
          { label: "境界", value: realmName, tone: "gold" },
          {
            label: "修为",
            value: expNeed > 0 ? formatNumber(num(r1.exp)) + " / " + formatNumber(expNeed) : "已至顶境或未入品",
            tone: "good",
            progress: expNeed > 0 ? { value: num(r1.exp), max: expNeed } : undefined,
          },
        ]}
      />

      <StatGrid
        columns={4}
        items={[
          { label: "攻击", value: formatNumber(num(att.att)), tone: "default" },
          { label: "气血", value: formatNumber(num(att.hp)), tone: "good" },
          { label: "防御", value: formatNumber(num(att.def)), tone: "default" },
          { label: "速度", value: formatNumber(num(att.speed)), tone: "default" },
        ]}
      />

      <ScrollRegion testId="member-detail-scroll">
        <Section title="基础属性" collapsible defaultOpen>
          <DescList dense items={detailItems} />
        </Section>

        <Section
          title="亲属"
          collapsible
          defaultOpen
          summary={"父母 " + kin.parents.length + " · 配偶 " + kin.spouse.length + " · 子女 " + kin.children.length}
        >
          <div className="wx-mbr-kin" data-testid="member-kin">
            {([
              { key: "parents", label: "父母", list: kin.parents },
              { key: "spouse", label: "配偶", list: kin.spouse },
              { key: "children", label: "子女", list: kin.children },
            ] as const).map(({ key, label, list }) => (
              <div className="wx-mbr-kin-group" data-testid={"member-kin-" + key} key={key}>
                <span className="wx-mbr-kin-label">{label}</span>
                {list.length === 0 ? (
                  <span className="wx-mbr-kin-none">无记录</span>
                ) : (
                  <div className="wx-mbr-kin-list">
                    {list.map((k) => (
                      <button
                        type="button"
                        key={k.id}
                        className="wx-mbr-kin-chip"
                        data-testid={"member-kin-person-" + k.id}
                        aria-label={k.name + "（" + kinStatus(k) + "），" + kinMeta(k) + "；点开看详情"}
                        onClick={() => jumpTo(k.id)}
                      >
                        <span className="wx-mbr-kin-main">
                          <span className="wx-mbr-kin-name">{k.name}</span>
                          <Tag tone={kinTone(k)}>{kinStatus(k)}</Tag>
                        </span>
                        <span className="wx-mbr-kin-meta">{kinMeta(k)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </Section>

        <Section title="功法与称谓" collapsible defaultOpen={false}>
          <div className="wx-mbr-gongfa-slots">
            {gongfaSlots.map((s) => (
              <button
                type="button"
                key={s.kind}
                className="wx-mbr-gongfa-slot"
                data-testid={"member-gongfa-slot-" + s.kind}
                onClick={() => onSlotClick(s.kind)}
              >
                <span className="wx-mbr-gongfa-slot-label">{s.label}</span>
                <span className={"wx-mbr-gongfa-slot-name" + (s.occupied ? "" : " wx-mbr-gongfa-slot-empty")}>
                  {s.occupied ? s.gName || "功法" : "空槽"}
                </span>
              </button>
            ))}
          </div>
          <DescList
            items={[
              {
                label: "称谓",
                value: relToAnchor
                  ? "相对族长：" + relToAnchor.titleOfB + (relToAnchor.titleOfAFromB ? "（族长为其「" + relToAnchor.titleOfAFromB + "」）" : "")
                  : "无可比血缘",
              },
            ]}
          />
        </Section>

        <Section
          title="仙路"
          collapsible
          defaultOpen={false}
          summary={awakened.length > 0 ? `已觉醒 ${awakened.length} 项仙路子项` : "尚未觉醒仙路子项，随历练与境界提升逐步解锁"}
        >
          {awakened.length === 0 ? (
            <LockedState
              title="仙路子项尚未觉醒"
              reason="当前成员还没有成型的仙路或结丹子项。"
              condition="随历练推进、境界提升并结丹后逐步解锁。"
            />
          ) : (
            <ul className="wx-mbr-sublines">
              {awakened.map((it) => (
                <li key={it.key}>{it.label}：{it.name}（品阶 {it.grade} · 加成 {it.add} · 声望 {it.impetus}）</li>
              ))}
            </ul>
          )}
          {danCost ? (
            <div className="wx-mbr-dan-row">
              <span className="wx-mbr-dan-cost">
                <Icon art={iconForResource(danCost[0])} size={16} />
                结丹三子项可升阶：{resourceLabel(danCost[0])} × {formatNumber(danCost[1])}
              </span>
              <WxButton
                variant="primary"
                disabled={!canAffordDan}
                disabledReason={danBlockReason || undefined}
                onClick={onUpgradeDan}
                testId="member-dan-upgrade"
              >
                升阶
              </WxButton>
            </div>
          ) : danKnown ? (
            <p className="wx-muted">结丹三子项已至最高品阶。</p>
          ) : (
            <p className="wx-muted">尚未结丹，暂无可升阶项。</p>
          )}
          {danMsg ? <Notice tone="success" title={danMsg} /> : null}
        </Section>

        <Section title="生平" collapsible defaultOpen summary={life.length === 0 ? "尚无生平记录" : undefined}>
          {life.length === 0 ? (
            <EmptyState title="尚无生平记录" description="事迹会随历练陆续记载。" />
          ) : (
            <ol className="wx-mbr-life">
              {life.map((t, i) => <li key={i}>{t}</li>)}
            </ol>
          )}
        </Section>
      </ScrollRegion>

      <StickyFooter>
        <WxButton
          variant="secondary"
          onClick={() => { playSfx("click"); ctx.open("roster.rename", { roleId: r1.id }); }}
        >
          改名
        </WxButton>
      </StickyFooter>

      <Drawer
        open={openKind > 0}
        title={openKind > 0 ? "装配功法 · " + (KIND_NAMES[openKind] ?? ("槽" + openKind)) : ""}
        onClose={() => setOpenKind(0)}
      >
        {drawerPool.length === 0 ? (
          <EmptyState title="暂无可装配功法" description="图腾升级解锁后可在此装配。" />
        ) : (
          <div className="wx-mbr-gongfa-list">
            {drawerPool.map((p) => {
              const gRow = gongfaRowFor(cfg, p.id);
              const name = String(gRow?.name ?? p.id);
              const equipped = gongfaIds.includes(p.id);
              return (
                <ListItem
                  key={p.id}
                  avatar={gongfaArtOf(cfg, p.id)}
                  title={name}
                  subtitle={p.lv + " 级 · " + (KIND_NAMES[p.gongType] ?? "功法")}
                  meta={equipped ? <Tag tone="jade">已装</Tag> : null}
                  action={
                    equipped ? (
                      <WxButton
                        size="sm"
                        variant="ghost"
                        onClick={() => onDrawerPick(p.id)}
                      >
                        撤装
                      </WxButton>
                    ) : (
                      <WxButton
                        size="sm"
                        variant="secondary"
                        onClick={() => onDrawerPick(p.id)}
                      >
                        装配
                      </WxButton>
                    )
                  }
                />
              );
            })}
          </div>
        )}
      </Drawer>
    </section>
  );
}

export default MemberDetailView;
