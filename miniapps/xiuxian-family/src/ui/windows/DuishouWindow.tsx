/**
 * 对手家族窗口（duishou.panel）。
 *
 * 交互面（对应原文 WDuishou 系列窗口）：
 * - 分页：按地域 range 分页，页 n 需 base.duisNum >= 前置家族行数累计（未解锁给「还需了结 N 家」）；
 * - 列表：state 序 [0,2,1]；每页只露首行未了结家族（原文 n.active），其余未了结家族标注待前序了结；
 * - 详情：名称/品阶/等级/守护/模式/占据峰/上缴、成员（名字/年龄/境界/四维/特性/部位/驻颜）；
 * - 四行动：显示胜算、消耗（10 神源翻倍）、预期收益；不满足条件时按钮禁用并给原因；
 * - 收服 / 剿灭：按 clan.mode 决定（mode1 收服占峰、mode2 剿灭岁入），点开战斗窗，
 *   onFinish 里才落盘（战斗窗不写业务存档）。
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

  const runAction = (key: DuishouActionKey, shenyuan: boolean): void => {
    if (!clanId) return;
    ctx.mutate(() => {
      const result = doAction(data, deps, clanId, key, { shenyuan });
      setHint({ text: result.text, isError: !result.ok });
      ctx.refresh();
    });
  };

  const startBattle = (): void => {
    if (!detail || !detail.battle || !detail.battle.enabled) return;
    const enemies = battleEnemiesOf(data, deps, clanId);
    const defenders = autoDefenders(data, deps, 6);
    if (enemies.length === 0 || defenders.length === 0) {
      setHint({ text: "敌我双方不足，暂无法开战。", isError: true });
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
        ctx.mutate(() => {
          const settled = settleDuishouBattle(data, deps, clanId, mode, finish.win, defenders);
          setHint({ text: settled.text, isError: !finish.win });
          ctx.refresh();
        });
      },
    });
  };

  return (
    <section aria-label="对手家族">
      <h2>对手家族（已了结 {overview.settled} / {overview.total} 家）</h2>
      <p>当前声望门槛：已了结 {overview.duisNum} 家。各页按地域解锁，页内先了结前序家族方可继续交涉。</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {overview.ranges.map((r) => (
          <button
            key={r.range}
            disabled={!r.unlocked}
            title={r.reason ?? undefined}
            onClick={() => pickRange(r.range)}
            style={{ fontWeight: r.range === range ? "bold" : "normal" }}
          >
            {r.label}
            {r.unlocked ? "" : "（锁）"}
          </button>
        ))}
        <button onClick={() => ctx.close()}>关闭</button>
      </div>
      {rangeView && !rangeView.unlocked ? (
        <p role="status" style={{ color: "#8a4b00" }}>
          {rangeView.label}：{rangeView.reason}（已了结 {rangeView.have} / 需 {rangeView.need}）
        </p>
      ) : null}
      {hint.text ? (
        <p role="alert" aria-live="polite" style={{ color: hint.isError ? "#b00020" : "#1b5e20", border: "1px solid #d8c", borderRadius: 6, padding: "6px 10px" }}>
          {hint.text}
        </p>
      ) : null}

      {rangeView ? (
        <ol style={{ marginTop: 8 }}>
          {rangeView.clans.map((c) => (
            <li key={c.id}>
              <button
                onClick={() => setClanId(c.id)}
                style={{ fontWeight: c.id === clanId ? "bold" : "normal", opacity: c.listed ? 1 : 0.55 }}
              >
                {c.name}（品阶 {c.grade}·等级 {c.lv}）
              </button>
              <span> {c.stateText}</span>
              {c.frontier ? <span style={{ color: "#1b5e20" }}> · 当前可交涉</span> : null}
              {!c.listed ? <span style={{ color: "#666" }}> · 待前序家族了结</span> : null}
            </li>
          ))}
        </ol>
      ) : null}

      {detail ? (
        <article style={{ border: "1px solid #cbb", borderRadius: 8, padding: 10, marginTop: 10 }}>
          <h3 style={{ marginTop: 0 }}>
            {detail.clan.name}（品阶 {detail.clan.grade}·等级 {detail.clan.lv}·{detail.clan.modeText}）
          </h3>
          <ul>
            <li>守护：{detail.guard || "无"}</li>
            <li>品阶：{detail.clan.grade}{detail.tierName ? "（称号 " + detail.tierName + (detail.tierStar ? "·" + detail.tierStar + "星" : "") + "）" : ""}</li>
            <li>模式：{detail.clan.modeText}（{detail.clan.mode === 1 ? "收服后占其峰" : "剿灭后岁入归我"}）</li>
            <li>占据峰：{detail.peakName || "无"}</li>
            <li>岁入：{numText(detail.output)} 灵石/月</li>
            <li>状态：{detail.clan.stateText} · 存活成员 {detail.aliveMembers} / {detail.members.length}</li>
            <li>交涉胜算：约 {detail.clan.successRate}%（花 10 神源可翻倍）</li>
          </ul>

          <h4>成员</h4>
          {detail.members.length === 0 ? (
            <p>其族中已无可战之人。</p>
          ) : (
            <ol>
              {detail.members.map((m) => (
                <li key={m.id} style={{ opacity: m.dead ? 0.5 : 1 }}>
                  {m.name}（{m.age} 岁·{m.realmGrade > 0 ? m.realmGrade + "品 " : ""}{m.realmName || "境界未知"}）
                  四维 {m.att}/{m.hp}/{m.def}/{m.speed}
                  {m.rangeText ? "（区间 " + m.rangeText + "）" : ""}
                  {m.traits ? "· 特性 " + m.traits : ""}
                  {m.zhuyan ? "· 驻颜" : ""}
                  {m.dead ? "· 已阵亡" : ""}
                </li>
              ))}
            </ol>
          )}

          <h4>四行动</h4>
          {detail.actions.map((a) => (
            <div key={a.key} style={{ marginTop: 6 }}>
              <button disabled={!a.enabled} title={a.reason ?? undefined} onClick={() => runAction(a.key, false)}>
                {ACTION_LABEL[a.key]}（胜算约 {a.rate}%）
              </button>{" "}
              <button disabled={!a.enabled || !a.cost.affordable} title={a.reason ?? (!a.cost.affordable ? "神源不足" : undefined)} onClick={() => runAction(a.key, true)}>
                {ACTION_LABEL[a.key]}·加倍（{a.cost.amount} {a.cost.label}，胜算约 {a.doubleRate}%）
              </button>{" "}
              <span>收益预期：{a.preview}</span>
              <span> · 本计：{a.stateText}</span>
              {!a.enabled && a.reason ? <span style={{ color: "#b00020" }}> · 不可行：{a.reason}</span> : null}
              {a.enabled && !a.cost.affordable ? <span style={{ color: "#8a4b00" }}> · 神源不足（普通档仍可行）</span> : null}
            </div>
          ))}

          <h4>征讨</h4>
          {detail.battle ? (
            <div>
              <button disabled={!detail.battle.enabled} title={detail.battle.reason ?? undefined} onClick={startBattle}>
                {detail.battle.label}{detail.clan.name}
              </button>{" "}
              <span>{detail.battle.note}</span>
              {!detail.battle.enabled && detail.battle.reason ? (
                <span style={{ color: "#b00020" }}> · 不可行：{detail.battle.reason}</span>
              ) : null}
              {detail.battle.enabled ? (
                <p style={{ margin: "4px 0" }}>
                  出战 6 人：{detail.defenders.map((id) => {
                    const r = data.roleInfo1.objs[String(id)];
                    return r ? (r.xing || "") + (r.ming || "") : "#" + id;
                  }).join("、") || "（无）"}
                </p>
              ) : null}
            </div>
          ) : (
            <p>该家族不在对手名册。</p>
          )}
        </article>
      ) : (
        <p>请选择一侧家族查看详情。</p>
      )}
    </section>
  );
}

export default DuishouWindowView;
