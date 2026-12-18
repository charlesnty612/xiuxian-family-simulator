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
  ACTION_LABEL, autoDefenders, autoNegotiateDuishou, battleEnemiesOf, clanDetail, doAction,
  duishouOverview, frontierClanId, settleDuishouBattle,
  type DuishouActionKey, type DuishouDeps,
} from "../../core/duishou.js";
import type { SaveData } from "../../core/types.js";
import { beastArt } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import {
  Card, DescList, EmptyState, ListItem, Notice, Section, StatGrid,
  Tabs, Tag, WxButton,
} from "../components/index.js";
import { toast, celebrate } from "../feedback/index.js";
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
  const lockedRanges = overview.ranges.filter((r) => !r.unlocked);
  const detail = clanId > 0 ? clanDetail(data, deps, clanId) : null;
  const frontierCount = rangeView?.clans.filter((c) => c.frontier).length ?? 0;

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

  const runAuto = (): void => {
    playSfx("click");
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const result = autoNegotiateDuishou(data, deps);
      text = result.text;
      ok = result.ok;
      ctx.refresh();
    });
    const next = frontierClanId(data, deps, range);
    if (next !== null) setClanId(next);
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
        const won = finish.win;
        ctx.mutate(() => {
          const settled = settleDuishouBattle(data, deps, clanId, mode, finish.win, defenders);
          text = settled.text;
          ctx.refresh();
        });
        setHint({ text, isError: !won });
        toast(text, won ? "success" : "error");
        playSfx(won ? "battle_win" : "battle_lose");
        // V2 §3.4：打赢且模式为剿灭（mode 2）或收服（mode 1）都是全族高光，播金光印章。
        if (won) {
          celebrate(
            (mode === 1 ? "收服 " : "剿灭 ") + detail.clan.name,
            mode === 1 ? "对手家族归附，声势大涨" : "对手家族覆灭，声势大涨",
          );
        }
      },
    });
  };

  const defenderNames = detail
    ? detail.defenders.map((id) => {
        const r = data.roleInfo1.objs[String(id)];
        return r ? (r.xing || "") + (r.ming || "") : "#" + id;
      })
    : [];

  return (
    <section aria-label="对手家族" data-testid="duishou-panel" className="wx-bat-window">
      <StatGrid
        columns={3}
        items={[
          { label: "已了结", value: overview.settled + " / " + overview.total + " 家" },
          { label: "声望门槛", value: overview.duisNum + " 家" },
          { label: "当前可交涉", value: frontierCount + " 家" },
        ]}
      />

      {(() => {
        const hasFrontier = overview.ranges.some((r) => r.unlocked && r.clans.some((c) => c.frontier));
        const hasDefenders = autoDefenders(data, deps, 6).length > 0;
        const disabledReason = !hasFrontier
          ? "当前没有可交涉的家族"
          : (!hasDefenders ? "族中无可出战之人" : undefined);
        return (
          <div className="wx-bat-actions">
            <WxButton
              variant="primary"
              testId="duishou-auto"
              disabled={disabledReason !== undefined}
              disabledReason={disabledReason}
              onClick={runAuto}
            >
              一键交涉
            </WxButton>
            <span className="wx-bat-lead">
              {"自动迎战所有当前可交涉且打得过的家族，打不过即停；不结算败局，胜利可解锁新地域。"}
            </span>
          </div>
        );
      })()}

      {/* 地域分页：6 页每页一个锚点（data-testid="duishou-range"）；容器不挂该 testId。 */}
      <Tabs
        ariaLabel="对手家族地域分页"
        value={String(range)}
        onChange={(key) => pickRange(Number(key))}
        items={overview.ranges.map((r) => ({
          key: String(r.range),
          label: r.unlocked ? r.label : r.label + "（锁）",
          disabled: !r.unlocked,
          testId: "duishou-range",
        }))}
      />

      {/* Tabs 禁用态只把原因写进 title，触屏看不到：未解锁地域的可读原因在此列出。 */}
      {lockedRanges.length > 0 ? (
        <Section
          title="未解锁地域"
          extra={lockedRanges.length + " 个"}
          collapsible
          defaultOpen={false}
          summary={lockedRanges.map((r) => r.label).join("、") + " 尚未解锁；点开看各自还需了结多少家。"}
          testId="duishou-range-lock"
        >
          <ul className="wx-bat-range-lock-list">
            {lockedRanges.map((r) => (
              <li key={r.range}>
                {r.label}：{r.reason ?? "尚未解锁"}（已了结 {r.have} / 需 {r.need}）
              </li>
            ))}
          </ul>
        </Section>
      ) : null}
      {hint.text ? (
        <Notice tone={hint.isError ? "error" : "success"} testId="duishou-hint">{hint.text}</Notice>
      ) : null}

      <div className="wx-bat-split">
        <Section title={"第 " + (rangeView?.range ?? range) + " 页 · " + (rangeView?.label ?? "地域")} extra={(rangeView?.clans.length ?? 0) + " 家"} collapsible={false}>
          {rangeView && rangeView.clans.length > 0 ? (
            <div className="wx-bat-clan-list" data-testid="duishou-clan-scroll">
              {rangeView.clans.map((c) => (
                <ListItem
                  key={c.id}
                  avatar={duishouClanArt(c.id)}
                  testId="duishou-clan-row"
                  selected={c.id === clanId}
                  title={c.name}
                  subtitle={"品阶 " + c.grade + " · 等级 " + c.lv}
                  meta={<Tag tone={c.frontier ? "gold" : c.listed ? "ink" : "muted"}>{c.stateText}</Tag>}
                  value={c.frontier ? <Tag tone="jade">当前可交涉</Tag> : undefined}
                  onClick={() => pickClan(c.id)}
                />
              ))}
            </div>
          ) : (
            <EmptyState text="本页暂无可交涉家族。" />
          )}
        </Section>

        <div className="wx-bat-stack-sm">
          {detail ? (
            <>
            <Card testId="duishou-detail" title={detail.clan.name}>
              <DescList
                dense
                items={[
                  { label: "守护", value: detail.guard || "无" },
                  {
                    label: "品阶",
                    value: detail.clan.grade + (detail.tierName ? "（称号 " + detail.tierName + (detail.tierStar ? "·" + detail.tierStar + "星" : "") + "）" : ""),
                  },
                  { label: "模式", value: detail.clan.modeText, hint: detail.clan.mode === 1 ? "收服后占其峰" : "剿灭后岁入归我" },
                  { label: "占据峰", value: detail.peakName || "无" },
                  { label: "岁入", value: detail.output + " 灵石/月" },
                  { label: "存活成员", value: detail.aliveMembers + " / " + detail.members.length },
                  { label: "交涉胜算", value: "约 " + detail.clan.successRate + "%", hint: "花 10 神源可翻倍" },
                ]}
              />
            </Card>

            <Section title="成员" collapsible defaultOpen={false}>
              {detail.members.length === 0 ? (
                <p className="wx-bat-lead">其族中已无可战之人。</p>
              ) : (
                <div className="wx-bat-clan-list" data-testid="duishou-member-scroll">
                  {detail.members.map((m) => (
                    <ListItem
                      key={m.id}
                      title={m.name}
                      subtitle={m.age + " 岁 · " + (m.realmGrade > 0 ? m.realmGrade + "品 " : "") + (m.realmName || "境界未知") + " · 四维 " + m.att + "/" + m.hp + "/" + m.def + "/" + m.speed}
                      meta={m.zhuyan ? <Tag tone="jade">驻颜</Tag> : null}
                      value={m.dead ? <Tag tone="muted">已阵亡</Tag> : undefined}
                      disabled={m.dead}
                    />
                  ))}
                </div>
              )}
            </Section>

            <Section title="四行动" collapsible defaultOpen={false}>
              <div className="wx-bat-stack-sm">
                {detail.actions.map((a) => (
                  <div key={a.key} className="wx-bat-action-block">
                    <div className="wx-bat-row-head">
                      <WxButton
                        variant="secondary"
                        disabled={!a.enabled}
                        disabledReason={a.reason ?? undefined}
                        testId={"duishou-action-" + a.key}
                        onClick={() => runAction(a.key, false)}
                      >
                        {ACTION_LABEL[a.key]}（胜算约 {a.rate}%）
                      </WxButton>
                      <WxButton
                        variant="secondary"
                        disabled={!a.enabled || !a.cost.affordable}
                        disabledReason={a.reason ?? (!a.cost.affordable ? "神源不足" : undefined)}
                        testId={"duishou-action-double-" + a.key}
                        onClick={() => runAction(a.key, true)}
                      >
                        {ACTION_LABEL[a.key]}·加倍（{a.cost.amount} {a.cost.label}，胜算约 {a.doubleRate}%）
                      </WxButton>
                    </div>
                    <p className="wx-bat-lead">收益预期：{a.preview} · 本计：{a.stateText}</p>
                  </div>
                ))}
              </div>
            </Section>

            <Section title="征讨" collapsible={false}>
              {detail.battle ? (
                <div className="wx-bat-stack-sm">
                  <div className="wx-bat-actions">
                    <WxButton
                      variant="danger"
                      disabled={!detail.battle.enabled}
                      disabledReason={detail.battle.reason ?? undefined}
                      testId="duishou-battle"
                      onClick={startBattle}
                    >
                      {detail.battle.label}{detail.clan.name}
                    </WxButton>
                    <span className="wx-bat-lead">{detail.battle.note}</span>
                  </div>
                  {detail.battle.enabled ? (
                    <p className="wx-bat-lead">
                      {"出战 6 人：" + (defenderNames.join("、") || "（无）")}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="wx-bat-lead">该家族不在对手名册。</p>
              )}
            </Section>
            </>
          ) : (
            <EmptyState text="请选择一侧家族查看详情。" />
          )}
        </div>
      </div>
    </section>
  );
}

export default DuishouWindowView;
