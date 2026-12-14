/**
 * 对手家族窗口（duishou.panel）。
 *
 * 交互面（对应原文 WDuishou 系列窗口）：
 * - 分页：按地域 range 分页（6 页 × 16 家 = 96 家），页 n 需 base.duisNum >= 前置家族行数累计
 *   （未解锁给「还需了结 N 家」）；原作 WDuishou.refreshPage 的页签即 range；
 * - 列表：state 序 [0,2,1]；每页只露首行未了结家族（原文 n.active），其余未了结家族标注待前序了结；
 * - 详情：名称/品阶/等级/守护/模式/占据峰/上缴、成员（名字/年龄/境界/四维/特性/部位/驻颜）；
 * - 四行动：显示胜算、消耗（10 神源翻倍）、预期收益；不满足条件时按钮禁用并给原因；
 * - 收服 / 剿灭：按 clan.mode 决定（mode1 收服占峰、mode2 剿灭岁入），点开战斗窗，
 *   onFinish 里才落盘（战斗窗不写业务存档）。
 *
 * P3（P3-接口与边界 §6.2 第 6 项）：按钮文案与战斗窗契约（battleContract）一致——发起前
 * 播 click 音效、按钮写「开战（…）」并以 detail.battle.label 为准；对手入口/成员头像按各自素材
 * （clan.guard 走 beastArt 的兽形守护图）展示；家族列表按页签分页（原作 6 页）。
 * 事件 22/30 参战改选、武比历史赛季的处置见回传 §6.2 表（原文缺入口或 core 缺函数，登记不补）。
 *
 * 组件只用 core/duishou.ts 的纯函数取数，不碰 DOM、不读存储，可在纯 Node 下 renderToString。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import {
  ACTION_LABEL, autoDefenders, battleEnemiesOf, clanDetail, doAction,
  duishouOverview, frontierClanId, settleDuishouBattle,
  type DuishouActionKey, type DuishouDeps,
} from "../../core/duishou.js";
import type { SaveData } from "../../core/types.js";
import { beastArt, iconForOpen } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import { ArtImg, EmptyState, Icon, ScrollRegion, Tag, WxButton } from "../components/index.js";
import { toast } from "../feedback/index.js";
import { openZhandou } from "./battleContract.js";

export interface DuishouWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

export interface DuishouWindowProps {
  ctx: DuishouWindowCtx;
  deps: DuishouDeps;
}

interface Hint { text: string; isError: boolean }

function numText(v: number): string {
  return String(Math.round(v));
}

/**
 * 家族守护图（纯函数）：lz_enmity_clan.guard 是守护名（如「狼牙」），并非素材编号，
 * 故按家族 id 稳定映射到 beast 兽形图（4201..4220 共 20 张），避免破图。
 */
export function duishouClanArt(clanId: number) {
  const idx = ((Math.trunc(clanId) - 1) % 20 + 20) % 20;
  return beastArt(4201 + idx);
}

export function DuishouWindowView(props: DuishouWindowProps): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const overview = duishouOverview(data, deps);
  const [hint, setHint] = useState<Hint>({ text: "", isError: false });
  const firstOpen = overview.ranges.find((r) => r.unlocked) ?? overview.ranges[0];
  const [range, setRange] = useState<number>(firstOpen ? firstOpen.range : 1);
  const initialClan = (() => {
    const fr = firstOpen ? frontierClanId(data, deps, firstOpen.range) : null;
    if (fr) return fr;
    const firstClan = firstOpen?.clans.find((c) => c.listed) ?? firstOpen?.clans[0];
    return firstClan ? firstClan.id : 0;
  })();
  const [clanId, setClanId] = useState<number>(initialClan);

  const rangeView = overview.ranges.find((r) => r.range === range) ?? firstOpen;
  const detail = clanId > 0 ? clanDetail(data, deps, clanId) : null;

  const pickRange = (next: number): void => {
    playSfx("click");
    setRange(next);
    const fr = frontierClanId(data, deps, next);
    if (fr) {
      setClanId(fr);
      return;
    }
    const rv = overview.ranges.find((r) => r.range === next);
    const fallback = rv?.clans.find((c) => c.listed) ?? rv?.clans[0];
    setClanId(fallback ? fallback.id : 0);
  };

  const pickClan = (id: number): void => {
    playSfx("click");
    setClanId(id);
  };

  const runAction = (key: DuishouActionKey, shenyuan: boolean): void => {
    if (!clanId) return;
    playSfx("click");
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const result = doAction(data, deps, clanId, key, { shenyuan });
      text = result.text;
      ok = result.ok;
      ctx.refresh();
    });
    setHint({ text, isError: !ok });
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "confirm" : "error");
  };

  const startBattle = (): void => {
    if (!detail || !detail.battle || !detail.battle.enabled) return;
    playSfx("click");
    const enemies = battleEnemiesOf(data, deps, clanId);
    const defenders = autoDefenders(data, deps, 6);
    if (enemies.length === 0 || defenders.length === 0) {
      setHint({ text: "敌我双方不足，暂无法开战。", isError: true });
      playSfx("error");
      return;
    }
    const mode = detail.battle.mode;
    openZhandou(ctx, {
      kind: "duishou",
      title: (mode === 1 ? "收服" : "剿灭") + detail.clan.name,
      subtitle: detail.battle.note,
      roleIds: defenders,
      enemies,
      onFinish: (finish) => {
        let text = "";
        let won = finish.win;
        ctx.mutate(() => {
          const settled = settleDuishouBattle(data, deps, clanId, mode, finish.win, defenders);
          text = settled.text;
          ctx.refresh();
        });
        setHint({ text, isError: !won });
        toast(text, won ? "success" : "error");
        playSfx(won ? "battle_win" : "battle_lose");
      },
    });
  };

  return (
    <section aria-label="对手家族" data-testid="duishou-panel" className="wx-sys-window">
      <h2 className="wx-sys-title">
        <Icon art={iconForOpen(100003)} size={26} className="wx-sys-title-icon" />
        {"对手家族（已了结 " + overview.settled + " / " + overview.total + " 家）"}
      </h2>
      <p className="wx-sys-meta">
        当前声望门槛：已了结 {overview.duisNum} 家。各页按地域解锁，页内先了结前序家族方可继续交涉。
      </p>

      <div className="wx-sys-tabs" role="tablist" aria-label="对手家族地域分页">
        {overview.ranges.map((r) => (
          <WxButton
            key={r.range}
            variant={r.range === range ? "primary" : "normal"}
            className="wx-sys-tab"
            testId="duishou-range"
            disabled={!r.unlocked}
            disabledReason={r.reason ?? undefined}
            onClick={() => pickRange(r.range)}
          >
            {r.label}
            {r.unlocked ? "" : "（锁）"}
          </WxButton>
        ))}
      </div>

      {rangeView && !rangeView.unlocked ? (
        <p className="wx-sys-warn" role="status" data-testid="duishou-range-lock">
          {rangeView.label}：{rangeView.reason}（已了结 {rangeView.have} / 需 {rangeView.need}）
        </p>
      ) : null}
      {hint.text ? (
        <p className={hint.isError ? "wx-sys-warn" : "wx-sys-ok"} role="alert" data-testid="duishou-hint">
          {hint.text}
        </p>
      ) : null}

      <div className="wx-sys-split">
        <div className="wx-sys-split-col">
          <h3 className="wx-sys-subtitle">
            第 {rangeView?.range ?? range} 页 · {rangeView?.label ?? "地域"}（{rangeView?.clans.length ?? 0} 家）
          </h3>
          {rangeView && rangeView.clans.length > 0 ? (
            <ScrollRegion className="wx-sys-scroll" testId="duishou-clan-scroll">
              <ol className="wx-sys-list">
                {rangeView.clans.map((c) => (
                  <li key={c.id} className="wx-sys-row" data-testid="duishou-clan-row">
                    <ArtImg art={duishouClanArt(c.id)} alt="" className="wx-sys-clan-art" />
                    <button
                      type="button"
                      className={"wx-sys-clan-btn" + (c.id === clanId ? " wx-sys-clan-btn-on" : "")}
                      data-testid="duishou-clan-pick"
                      onClick={() => pickClan(c.id)}
                      aria-pressed={c.id === clanId}
                    >
                      <strong>{c.name}</strong>
                      <span className="wx-sys-meta">（品阶 {c.grade}·等级 {c.lv}）</span>
                    </button>
                    <Tag tone={c.frontier ? "gold" : c.listed ? "ink" : "muted"}>{c.stateText}</Tag>
                    {c.frontier ? <Tag tone="jade">当前可交涉</Tag> : null}
                    {!c.listed ? <span className="wx-sys-meta">待前序家族了结</span> : null}
                  </li>
                ))}
              </ol>
            </ScrollRegion>
          ) : (
            <EmptyState text="本页暂无可交涉家族。" />
          )}
        </div>

        <div className="wx-sys-split-col">
          {detail ? (
            <article className="wx-sys-detail" data-testid="duishou-detail">
              <h3 className="wx-sys-subtitle">
                {detail.clan.name}（品阶 {detail.clan.grade}·等级 {detail.clan.lv}·{detail.clan.modeText}）
              </h3>
              <ul className="wx-sys-facts">
                <li>守护：{detail.guard || "无"}</li>
                <li>品阶：{detail.clan.grade}{detail.tierName ? "（称号 " + detail.tierName + (detail.tierStar ? "·" + detail.tierStar + "星" : "") + "）" : ""}</li>
                <li>模式：{detail.clan.modeText}（{detail.clan.mode === 1 ? "收服后占其峰" : "剿灭后岁入归我"}）</li>
                <li>占据峰：{detail.peakName || "无"}</li>
                <li>岁入：{numText(detail.output)} 灵石/月</li>
                <li>状态：{detail.clan.stateText} · 存活成员 {detail.aliveMembers} / {detail.members.length}</li>
                <li>交涉胜算：约 {detail.clan.successRate}%（花 10 神源可翻倍）</li>
              </ul>

              <h4 className="wx-sys-subtitle">成员</h4>
              {detail.members.length === 0 ? (
                <p className="wx-sys-meta">其族中已无可战之人。</p>
              ) : (
                <ScrollRegion className="wx-sys-scroll wx-sys-scroll-short" testId="duishou-member-scroll">
                  <ol className="wx-sys-list">
                    {detail.members.map((m) => (
                      <li key={m.id} className="wx-sys-row" data-dead={m.dead ? "1" : "0"}>
                        <span className="wx-sys-row-main">
                          {m.name}（{m.age} 岁·{m.realmGrade > 0 ? m.realmGrade + "品 " : ""}{m.realmName || "境界未知"}）
                          四维 {m.att}/{m.hp}/{m.def}/{m.speed}
                          {m.rangeText ? "（区间 " + m.rangeText + "）" : ""}
                          {m.traits ? "· 特性 " + m.traits : ""}
                          {m.zhuyan ? <Tag tone="jade">驻颜</Tag> : null}
                          {m.dead ? <Tag tone="muted">已阵亡</Tag> : null}
                        </span>
                      </li>
                    ))}
                  </ol>
                </ScrollRegion>
              )}

              <h4 className="wx-sys-subtitle">四行动</h4>
              <div className="wx-sys-actions">
                {detail.actions.map((a) => (
                  <div key={a.key} className="wx-sys-action">
                    <WxButton
                      disabled={!a.enabled}
                      disabledReason={a.reason ?? undefined}
                      testId={"duishou-action-" + a.key}
                      onClick={() => runAction(a.key, false)}
                    >
                      {ACTION_LABEL[a.key]}（胜算约 {a.rate}%）
                    </WxButton>
                    <WxButton
                      variant="primary"
                      disabled={!a.enabled || !a.cost.affordable}
                      disabledReason={a.reason ?? (!a.cost.affordable ? "神源不足" : undefined)}
                      testId={"duishou-action-double-" + a.key}
                      onClick={() => runAction(a.key, true)}
                    >
                      {ACTION_LABEL[a.key]}·加倍（{a.cost.amount} {a.cost.label}，胜算约 {a.doubleRate}%）
                    </WxButton>
                    <span className="wx-sys-meta">收益预期：{a.preview} · 本计：{a.stateText}</span>
                    {!a.enabled && a.reason ? <span className="wx-sys-warn">不可行：{a.reason}</span> : null}
                    {a.enabled && !a.cost.affordable ? <span className="wx-sys-warn">神源不足（普通档仍可行）</span> : null}
                  </div>
                ))}
              </div>

              <h4 className="wx-sys-subtitle">征讨</h4>
              {detail.battle ? (
                <div>
                  <div className="wx-sys-row-actions">
                    <WxButton
                      variant="primary"
                      disabled={!detail.battle.enabled}
                      disabledReason={detail.battle.reason ?? undefined}
                      testId="duishou-battle"
                      onClick={startBattle}
                    >
                      {detail.battle.label}{detail.clan.name}
                    </WxButton>
                    <span className="wx-sys-meta">{detail.battle.note}</span>
                  </div>
                  {!detail.battle.enabled && detail.battle.reason ? (
                    <p className="wx-sys-warn">不可行：{detail.battle.reason}</p>
                  ) : null}
                  {detail.battle.enabled ? (
                    <p className="wx-sys-meta">
                      出战 6 人：{detail.defenders.map((id) => {
                        const r = data.roleInfo1.objs[String(id)];
                        return r ? (r.xing || "") + (r.ming || "") : "#" + id;
                      }).join("、") || "（无）"}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="wx-sys-meta">该家族不在对手名册。</p>
              )}
            </article>
          ) : (
            <EmptyState text="请选择一侧家族查看详情。" />
          )}
        </div>
      </div>

      <div className="wx-sys-toolbar">
        <WxButton onClick={() => ctx.close()}>关闭</WxButton>
      </div>
    </section>
  );
}

export default DuishouWindowView;
