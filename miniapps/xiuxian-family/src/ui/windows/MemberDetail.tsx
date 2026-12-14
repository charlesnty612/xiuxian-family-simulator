/**
 * 成员详情（roster.memberDetail，payload { roleId }）：P3-C 表现层。
 *
 * 业务与数值一律沿用 P0/P1 的纯函数（getRole1 / getShowRoleAttInfo / sublineView /
 * upgradeDanThree），本文件只换表现：头像、状态标签、属性行图标、统一按钮与空态。
 * 口径出处：P3-接口与边界.md §3 C 行、§4.2；P3-内部接口约定.md §1（A 组件签名）。
 *
 * 头像：role 原样交给 Avatar → avatarForRole（胚胎优先、驻颜固定 stage4、变体由稳定 id 决定）。
 * 状态：embryonic>=1 显示「孕育中」并配 embryo 图；zhuyan>0 显示驻颜标记。
 * 属性行图标只做语义映射：修炼状态→top_jixu/top_zanting，月耗灵石→res_1，称谓→top_bangzhu；
 * manifest 无「天资/灵根/印记」专用图标，故这三行不硬塞图标（登记为表现层近似）。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { iconForResource, iconForTop } from "../assets/index.js";
import { Avatar, EmptyState, Icon, ScrollRegion, Tag, WxButton } from "../components/index.js";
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

/** 确定性种子：由成员/境界/三子项 id/资源等存档要点派生 FNV-1a（照 EventWindow.stableSeed，无墙钟）。升阶后 id 与资源变化，下一次点击种子自然不同。 */
function stableDanSeed(data: import("../../core/types.js").SaveData, roleId: number, jinjie: number, dan: [number, number, number]): number {
  let h = 2166136261 >>> 0;
  const mix = (n: number) => { h = Math.imul(h ^ (n | 0), 16777619) >>> 0; };
  mix(roleId); mix(jinjie); mix(dan[0]); mix(dan[1]); mix(dan[2]);
  mix(data.base.year); mix(data.base.month); mix(data.base.day);
  mix(data.base.gold); mix(data.base.diamond); mix(data.base.tuiyan); mix(data.base.shenyuan);
  mix(num(data.shijiaInfo.impetus));
  return h >>> 0;
}

/** 属性行图标：只映射有语义的三种（其它行不塞图标）。 */
function rowIcon(key: string, isXl: number): ReactElement | null {
  if (key === "修炼状态") return <Icon art={iconForTop(isXl === 1 ? "jixu" : "zanting")} size={16} />;
  if (key === "月耗灵石") return <Icon art={iconForResource(1)} size={16} />;
  if (key === "称谓") return <Icon art={iconForTop("bangzhu")} size={16} />;
  return null;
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
  const [showLife, setShowLife] = useState<boolean>(true);
  const [danMsg, setDanMsg] = useState<string>("");
  if (!r1) {
    return (
      <section aria-label="成员详情" className="wx-mem-detail" data-testid="member-detail">
        <h2>成员详情</h2>
        <EmptyState text="未找到该成员，可能已不在族中；请从家谱点选族人查看。" />
        <div className="wx-mem-actions">
          <WxButton onClick={() => ctx.close()}>关闭</WxButton>
        </div>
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
  const expPct = nextRealm ? Math.floor((num(r1.exp) / Math.max(1, expNeed)) * 100) : 100;
  const isXl = num(r3?.isXl);
  const isEmbryonic = num(r1.embryonic) >= 1;
  const isZhuyan = num(r1.zhuyan) > 0;
  const realmName = realm ? str(realm.name) : "未知境界";
  const bodyName = body ? str(body.name) : num(r1.body) > 0 ? "灵根（暂无资料）" : "暂无灵根";
  const rows: Array<[string, string]> = [
    ["姓名", r1.xing + r1.ming],
    ["字辈", zi ? zi : "（无字辈）"],
    ["性别", sexText(num(r1.sex))],
    ["年龄", num(r1.age) + " 岁"],
    ["辈分", "第 " + num(r1.tabId) + " 代"],
    ["境界", realmName],
    ["升境进度", expNeed > 0 ? expPct + "%（" + num(r1.exp) + " / " + expNeed + "）" : "已至顶境或未入品"],
    ["天资", String(num(r1.tianz))],
    ["灵根", bodyName],
    ["印记", stamp ? str(stamp.name) : "尚未觉醒"],
    ["仙峰", num(r1.peak) === 0 ? "未入峰" : peakCfg ? str(peakCfg.name) : "未知仙峰"],
    ["修为（月增）", String(r3 ? num(r3.expDay) : 0)],
    ["月耗灵石", String(r3 ? num(r3.lsUse) : 0)],
    ["修炼状态", isEmbryonic ? "孕育中（尚未出世）" : r3 ? xlText(isXl) : "—"],
    ["四维", "攻 " + num(att.att) + " · 命 " + num(att.hp) + " · 防 " + num(att.def) + " · 速 " + num(att.speed)],
    ["暗疾", String(num(r1.anji))],
  ];
  // 仙路子线：视图与成本为纯计算（不消耗随机），用固定桩 rng 仅满足统一 deps 签名；
  // 真正升阶（MemberDetail 仙路区块按钮）另用种子源走 upgradeDanThree 复刻 upEven。
  const subDeps = { config: cfg, rng: { next: () => 0 } };
  const subItems = sublineView(data, subDeps, r1.id);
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
  return (
    <section aria-label="成员详情" className="wx-mem-detail" data-testid="member-detail">
      <header className="wx-mem-head">
        <Avatar
          role={r1}
          size={72}
          alt={isEmbryonic ? "胚胎" : (r1.xing + r1.ming)}
          className={isEmbryonic ? "wx-mem-avatar-embryo" : "wx-mem-avatar"}
        />
        <div className="wx-mem-head-main">
          <h2 className="wx-mem-name" data-testid="member-name">
            {r1.xing}{r1.ming}
          </h2>
          <div className="wx-mem-tags">
            <span data-testid="member-sex"><Tag tone="ink">{sexText(num(r1.sex))}</Tag></span>
            <span data-testid="member-realm"><Tag tone="jade">{realmName}</Tag></span>
            <span data-testid="member-age"><Tag tone="muted">{num(r1.age) + " 岁"}</Tag></span>
            {isZhuyan ? <span data-testid="member-zhuyan"><Tag tone="gold">已驻颜</Tag></span> : null}
            {isEmbryonic ? <span data-testid="member-embryonic"><Tag tone="danger">孕育中</Tag></span> : null}
          </div>
        </div>
      </header>

      <ScrollRegion className="wx-mem-scroll" testId="member-detail-scroll">
        <dl className="wx-mem-rows">
          {rows.map(([k, v]) => (
            <div key={k} className="wx-mem-row" data-row={k}>
              <dt>{k}</dt>
              <dd>
                {rowIcon(k, isXl) ? <span className="wx-mem-row-icon">{rowIcon(k, isXl)}</span> : null}
                {v}
              </dd>
            </div>
          ))}
          <div className="wx-mem-row" data-row="功法槽">
            <dt>功法槽</dt>
            <dd>
              {!r3 ? "暂无" : (r1.gongfaPos ?? []).map((slot, i) => {
                const gid = gongfaIds[slot];
                // 玩家看的是功法名，不是存档里的功法行 id（旧显示「功法#12」）。
                const gRow = slot >= 0 && gid ? rosterRow(cfg, "lz_gong", gid) : undefined;
                const gName = gRow ? str((gRow as { name?: unknown }).name) : "";
                return <span key={i} className="wx-mem-slot">槽{i + 1}：{slot >= 0 && gid ? (gName || "功法") : "空"}</span>;
              })}
            </dd>
          </div>
          <div className="wx-mem-row" data-row="称谓">
            <dt>称谓</dt>
            <dd>
              <span className="wx-mem-row-icon"><Icon art={iconForTop("bangzhu")} size={16} /></span>
              {relToAnchor ? "相对族长：" + relToAnchor.titleOfB + (relToAnchor.titleOfAFromB ? "（族长为其「" + relToAnchor.titleOfAFromB + "」）" : "") : "无可比血缘"}
            </dd>
          </div>
        </dl>

        <div className="wx-mem-sect">
          <h3>仙路</h3>
          {subItems.length === 0 ? (
            <EmptyState text="尚未觉醒仙路子项。" />
          ) : (
            <ul className="wx-mem-sublines">
              {subItems.map((it) => (
                <li key={it.key}>{it.label}：{it.name}（品阶 {it.grade} · 加成 {it.add} · 声望 {it.impetus}）</li>
              ))}
            </ul>
          )}
          {danCost ? (
            <p className="wx-mem-cost">
              <Icon art={iconForResource(danCost[0])} size={16} />
              结丹三子项可升阶：{resourceLabel(danCost[0])} × {danCost[1]}{" "}
              <WxButton
                variant="primary"
                disabled={!canAffordDan}
                disabledReason={danBlockReason || undefined}
                onClick={onUpgradeDan}
                testId="member-dan-upgrade"
              >
                升阶
              </WxButton>
              {canAffordDan ? null : <span className="wx-mem-warn">（{resourceLabel(danCost[0])}不足）</span>}
            </p>
          ) : danKnown ? (
            <p>结丹三子项已至最高品阶。</p>
          ) : (
            <p>尚未结丹，暂无可升阶项。</p>
          )}
          {danMsg ? <p role="status" className="wx-mem-note">{danMsg}</p> : null}
        </div>

        {showLife ? (
          <div className="wx-mem-sect">
            <h3>生平</h3>
            {life.length === 0 ? <EmptyState text="尚无生平记录。" /> : (
              <ol className="wx-mem-life">
                {life.map((t, i) => <li key={i}>{t}</li>)}
              </ol>
            )}
          </div>
        ) : null}
      </ScrollRegion>

      <div className="wx-mem-actions">
        <WxButton onClick={() => { playSfx("click"); ctx.open("roster.rename", { roleId: r1.id }); }}>
          改名
        </WxButton>
        <WxButton onClick={() => { playSfx("click"); setShowLife((s) => !s); }}>
          {showLife ? "收起生平" : "展开生平"}
        </WxButton>
        <WxButton onClick={() => { playSfx("cancel"); ctx.close(); }}>
          关闭
        </WxButton>
      </div>
    </section>
  );
}

export default MemberDetailView;
