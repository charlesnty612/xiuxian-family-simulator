/**
 * 成员详情（roster.memberDetail，payload { roleId }）：域 A 表现层。
 *
 * 业务与数值一律沿用 P0/P1 的纯函数（getRole1 / getShowRoleAttInfo / sublineView /
 * upgradeDanThree），本文件只换表现：头像、状态标签、分组属性、统一按钮与空态。
 *
 * 口径：
 * - 首屏第一屏放最关心的三件事：境界、修为进度、状态标签；次要属性进分组折叠；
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
  EmptyState,
  Icon,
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
import { toast } from "../feedback/index.js";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { generationCharOf, formatLifeRecords, queryRelation, rosterRow } from "../../core/roster.js";
import { createSeededRandom } from "../../core/random.js";
import { resourceLabel } from "../../core/resourceLabels.js";
import { checkConst, getRole1, getShowRoleAttInfo } from "../../core/settlement.js";
import { danUpgradeCost, sublineView, upgradeDanThree } from "../../core/subline.js";
import type { RosterWindowCtx } from "./StartWizard.js";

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
  const roleId = num(payload.roleId) || anchorId;
  const r1 = roleId ? getRole1(data, roleId) : undefined;
  const [danMsg, setDanMsg] = useState<string>("");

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
    { label: "四维", value: "攻 " + num(att.att) + " · 命 " + num(att.hp) + " · 防 " + num(att.def) + " · 速 " + num(att.speed) },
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

  const gongfaIds = r3 ? (r3.gongfa ?? []) : [];
  const gongfaSlots = (r1.gongfaPos ?? []).map((slot, i) => {
    const gid = gongfaIds[slot];
    // 玩家看的是功法名，不是存档里的功法行 id（旧显示「功法#12」）。
    const gRow = slot >= 0 && gid ? rosterRow(cfg, "lz_gong", gid) : undefined;
    const gName = gRow ? str((gRow as { name?: unknown }).name) : "";
    return "槽" + (i + 1) + "：" + (slot >= 0 && gid ? (gName || "功法") : "空");
  });

  return (
    <section aria-label="成员详情" className="wx-stack wx-mbr-detail" data-testid="member-detail">
      <Card tone="flat" padding="sm" className="wx-mbr-head-card">
        <div className="wx-mbr-head">
          <Avatar
            role={r1}
            size={72}
            alt={isEmbryonic ? "胚胎" : (r1.xing + r1.ming)}
            className={isEmbryonic ? "wx-mbr-avatar-embryo" : "wx-mbr-avatar"}
          />
          <div className="wx-mbr-head-main">
            <h2 className="wx-mbr-name" data-testid="member-name">
              {r1.xing}{r1.ming}
            </h2>
            <div className="wx-mbr-tags">
              <span data-testid="member-sex"><Tag tone="ink">{sexText(num(r1.sex))}</Tag></span>
              <span data-testid="member-realm"><Tag tone="jade">{realmName}</Tag></span>
              <span data-testid="member-age"><Tag tone="muted">{num(r1.age) + " 岁"}</Tag></span>
              {isZhuyan ? <span data-testid="member-zhuyan"><Tag tone="gold">已驻颜</Tag></span> : null}
              {isEmbryonic ? <span data-testid="member-embryonic"><Tag tone="danger">孕育中</Tag></span> : null}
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

      <ScrollRegion testId="member-detail-scroll">
        <Section title="基础属性" collapsible defaultOpen>
          <DescList dense items={detailItems} />
        </Section>

        <Section title="功法与称谓" collapsible defaultOpen={false}>
          <DescList
            items={[
              { label: "功法槽", value: gongfaSlots.length ? gongfaSlots.join("　") : "暂无" },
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
    </section>
  );
}

export default MemberDetailView;
