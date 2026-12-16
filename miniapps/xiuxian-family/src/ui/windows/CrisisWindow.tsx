/**
 * 百年大劫窗口（第 4 批 R19 · M4 终局张力）。
 *
 * 玩家在这里只做三件事：看劫势与成功率、办四项准备、决定「应劫 / 散财避劫 / 先放着」。
 * 规则与数值全在 core/crisis.ts；本文件只负责呈现、确认与反馈，不自己算成功率。
 *
 * 反馈口径：
 * - 成功 / 失败的高光放在窗口内的结果卡，不抢全局金光印章（App 的存档差分会在同一刻
 *   为跨大境界者播印章、给同刻破境者推破境签，两者叠在一起不打架）；
 * - 每个不可逆动作（操办 / 焚修 / 应劫 / 避劫）都先过 confirmAction，再在 ctx.mutate 里写盘，
 *   确认框里先把代价写明（尤其焚修：把三位老祖的名字和境界变化摆在眼前）；
 * - 写盘一律走 core 的三个写入口，失败（资源不足 / 已了结 / 劫云已过境）不落盘，只给 error toast。
 */
import { useState, type ReactElement } from "react";
import { defaultGameConfig, type GameConfig } from "../../core/configRuntime.js";
import {
  CRISIS_CLOSE_YEAR, CRISIS_FAIL_IMPETUS, CRISIS_OPEN_YEAR, CRISIS_PREP_ODDS, CRISIS_SUCCESS_IMPETUS, CRISIS_TIERS,
  crisisAvoid, crisisChooseRite, crisisFace, crisisView,
  type CrisisCost, type CrisisRiteId, type CrisisTier, type CrisisView,
} from "../../core/crisis.js";
import { resourceLabel } from "../../core/resourceLabels.js";
import { getRole1, SHENYUAN_SUBSTITUTE_RATE } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";
import type { WindowContext } from "../shell/types.js";
import {
  Card, CostLabel, DescList, LockedState, Notice, Progress, StatGrid, StickyFooter, Tag, WxButton, formatNumber,
} from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { confirmAction, toast } from "../feedback/index.js";

/** 三档劫势的年份区间（展示用；判定在 core 的 crisisTierOf）。 */
const TIER_YEARS: Readonly<Record<CrisisTier, string>> = { 1: "70–79 年", 2: "80–89 年", 3: "90–99 年" };
const TIER_ORDER: readonly CrisisTier[] = [1, 2, 3];

function haveOf(data: SaveData, type: number): number | undefined {
  // 灵石/仙晶不足时可用神源替代，费用红字按「可用总量」判断，避免按钮可点却仍标红「还差」。
  if (type === 1) return data.base.gold + data.base.shenyuan * SHENYUAN_SUBSTITUTE_RATE[1];
  if (type === 2) return data.base.diamond + data.base.shenyuan * SHENYUAN_SUBSTITUTE_RATE[2];
  if (type === 3) return data.base.tuiyan;
  if (type === 4) return data.base.shenyuan;
  return undefined;
}

function costText(cost: readonly CrisisCost[]): string {
  return cost.map((c) => resourceLabel(c.type) + " " + formatNumber(c.amount)).join("、");
}

function signed(n: number): string {
  return n > 0 ? "+" + n : n < 0 ? "−" + Math.abs(n) : "0";
}

function memberName(data: SaveData, id: number): string {
  const r = getRole1(data, id);
  return (r ? String(r.xing ?? "") + String(r.ming ?? "") : "") || "#" + id;
}

/** 境界名（读 lz_realm.name；缺行回落「第 N 境」）。玩家认的是「道基七层」，不是编号。 */
function realmNameOf(config: GameConfig, jinjie: number): string {
  const row = config.row("lz_realm", jinjie) as { name?: unknown } | undefined;
  return typeof row?.name === "string" && row.name !== "" ? row.name : "第 " + jinjie + " 境";
}

/** 在 ctx.mutate 里跑一个 core 写入口并刷新；返回它的结果。 */
function inMutate<T>(ctx: WindowContext, fn: () => T): T {
  let out: T | undefined;
  ctx.mutate(() => {
    out = fn();
    ctx.refresh();
  });
  return out as T;
}

function CostList({ cost, data }: { cost: readonly CrisisCost[]; data: SaveData }): ReactElement {
  return (
    <span className="wx-crisis-costs">
      {cost.map((c) => (
        <CostLabel key={c.type} label={resourceLabel(c.type)} amount={c.amount} have={haveOf(data, c.type)} />
      ))}
    </span>
  );
}

/** 焚修护道的代价：把将跌境的三个人、跌后的最高境界与境界加成变化摆在眼前（不花资源）。 */
function BurnCost(props: { view: CrisisView; data: SaveData; config: GameConfig }): ReactElement {
  const { view, data, config } = props;
  const { targets, maxAfter, realmAfter } = view.burn;
  if (targets.length === 0) return <span className="wx-crisis-costs wx-crisis-burn-cost">族中无人修为可焚</span>;
  const names = targets.map((t) => memberName(data, t.id)).join("、");
  const drop = realmAfter - view.oddsRealm;
  return (
    <span className="wx-crisis-costs wx-crisis-burn-cost">
      代价：{names} 各跌一境、修为清零（最高境界 {realmNameOf(config, view.maxJinjie)} → {realmNameOf(config, maxAfter)}
      {drop !== 0 ? "，境界加成 " + signed(view.oddsRealm) + "% → " + signed(realmAfter) + "%" : ""}）
    </span>
  );
}

function RitesCard(props: {
  view: CrisisView;
  data: SaveData;
  config: GameConfig;
  busy: boolean;
  onRite: (riteId: CrisisRiteId) => void;
}): ReactElement {
  const { view, data, config, busy, onRite } = props;
  const settled = view.stage !== 0;
  return (
    <Card title="筹备" extra={<Tag tone="muted">每项 +{CRISIS_PREP_ODDS}% 成功率</Tag>} testId="crisis-rites">
      <div className="wx-crisis-rites">
        {view.rites.map((r) => {
          const can = !busy && !settled && !view.passed && !r.done && r.affordable;
          const burn = r.id === "burn";
          return (
            <div key={r.id} className="wx-crisis-rite" data-testid={"crisis-rite-" + r.id} data-done={r.done ? "true" : "false"}>
              <div className="wx-crisis-rite-main">
                <span className="wx-crisis-rite-name">
                  {r.name}
                  {r.done ? <Tag tone="success">已办</Tag> : null}
                </span>
                <span className="wx-crisis-rite-desc">{r.desc}</span>
                {r.done ? null : burn ? <BurnCost view={view} data={data} config={config} /> : <CostList cost={r.cost} data={data} />}
              </div>
              <WxButton
                size="sm"
                variant="secondary"
                disabled={!can}
                disabledReason={r.reason}
                testId={"crisis-rite-btn-" + r.id}
                onClick={() => onRite(r.id)}
              >
                {burn ? "焚修" : "操办"}
              </WxButton>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function ResultCard({ view, data }: { view: CrisisView; data: SaveData }): ReactElement {
  const tone = view.stage === 1 ? "good" : view.stage === 2 ? "bad" : "muted";
  const title = view.stage === 1 ? "渡劫成功" : view.stage === 2 ? "渡劫失败" : "散财避劫";
  return (
    <Card testId="crisis-result" className={"wx-crisis-result wx-crisis-result-" + tone}>
      <div className="wx-crisis-seal" data-testid="crisis-result-title">{title}</div>
      {view.stage === 1 ? (
        <>
          <p className="wx-crisis-result-main" data-testid="crisis-result-main">
            全族 {view.raised} 人各进 {view.gain} 境
          </p>
          <p className="wx-crisis-result-sub">
            第 {view.stageYear} 年 · 掷骰 {view.roll} ≤ 成功率 {view.settledOdds}% · 声势 +{CRISIS_SUCCESS_IMPETUS * view.gain}
          </p>
        </>
      ) : null}
      {view.stage === 2 ? (
        <>
          <p className="wx-crisis-result-main" data-testid="crisis-result-main">
            {view.fallen.length} 位护法各跌一境
          </p>
          <div className="wx-crisis-fallen" data-testid="crisis-fallen">
            {view.fallen.map((id) => (
              <Tag key={id} tone="danger">{memberName(data, id)}</Tag>
            ))}
          </div>
          <p className="wx-crisis-result-sub">
            第 {view.stageYear} 年 · 掷骰 {view.roll} &gt; 成功率 {view.settledOdds}% · 声势 −{CRISIS_FAIL_IMPETUS}
          </p>
        </>
      ) : null}
      {view.stage === 3 ? (
        <>
          <p className="wx-crisis-result-main" data-testid="crisis-result-main">全族无恙，也没有天恩</p>
          <p className="wx-crisis-result-sub">第 {view.stageYear} 年散财避劫 · 大劫已了结</p>
        </>
      ) : null}
      {view.burned.length > 0 ? (
        <p className="wx-crisis-result-sub" data-testid="crisis-burned">
          焚修护道：{view.burned.map((id) => memberName(data, id)).join("、")} 各跌一境
        </p>
      ) : null}
    </Card>
  );
}

export interface CrisisWindowProps {
  ctx: WindowContext;
  config?: GameConfig;
}

export function CrisisWindow({ ctx, config = defaultGameConfig }: CrisisWindowProps): ReactElement {
  const data = ctx.data;
  const view = crisisView(data);
  const [busy, setBusy] = useState(false);

  const doRite = async (riteId: CrisisRiteId): Promise<void> => {
    const rite = view.rites.find((r) => r.id === riteId);
    if (!rite || rite.done || busy) return;
    setBusy(true);
    try {
      const burn = riteId === "burn";
      const names = view.burn.targets.map((t) => memberName(data, t.id)).join("、");
      const drop = view.burn.realmAfter - view.oddsRealm;
      const yes = await confirmAction(burn ? {
        title: "焚修护道？",
        body: names + " 修为最高，将各跌一境、当前修为清零，不可恢复。渡劫成功率 +" + CRISIS_PREP_ODDS + "%"
          + (drop !== 0
            ? "，但最高境界随之降低（境界加成 " + signed(view.oddsRealm) + "% → " + signed(view.burn.realmAfter) + "%）"
            : "")
          + "。",
        danger: true,
        confirmLabel: "焚修",
        cancelLabel: "再想想",
      } : {
        title: "操办「" + rite.name + "」？",
        body: "花费 " + costText(rite.cost) + "，渡劫成功率 +" + CRISIS_PREP_ODDS + "%。花费不可退。",
        confirmLabel: "操办",
        cancelLabel: "取消",
      });
      if (!yes) {
        playSfx("cancel");
        return;
      }
      const res = inMutate(ctx, () => crisisChooseRite(data, riteId, config));
      toast(res.text, res.ok ? "success" : "error");
      playSfx(res.ok ? "build" : "error");
    } finally {
      setBusy(false);
    }
  };

  const doFace = async (): Promise<void> => {
    if (!view.canFace || busy) return;
    setBusy(true);
    try {
      const yes = await confirmAction({
        title: "现在应劫？",
        body: "成功率 " + view.odds + "%：成功则全族 " + view.alive + " 人各进 " + view.tier.gain + " 境、声势 +"
          + view.successImpetus + "；失败则修为最高的 " + view.failCount + " 人各跌一境、声势 −" + view.failImpetus
          + "。应劫只有一次，不可重来。",
        danger: true,
        confirmLabel: "应劫",
        cancelLabel: "再想想",
      });
      if (!yes) {
        playSfx("cancel");
        return;
      }
      const res = inMutate(ctx, () => crisisFace(data, config));
      toast(res.text, res.ok && res.success ? "success" : "error");
      playSfx(res.ok && res.success ? "levelup" : res.ok ? "battle_lose" : "error");
    } finally {
      setBusy(false);
    }
  };

  const doAvoid = async (): Promise<void> => {
    if (!view.canAvoid || busy) return;
    setBusy(true);
    try {
      const yes = await confirmAction({
        title: "散财避劫？",
        body: "花费 " + costText(view.avoidCost) + "。不掷骰、无天恩、无折损；大劫就此了结，不可重来。",
        confirmLabel: "散财避劫",
        cancelLabel: "取消",
      });
      if (!yes) {
        playSfx("cancel");
        return;
      }
      const res = inMutate(ctx, () => crisisAvoid(data));
      toast(res.text, res.ok ? "info" : "error");
      playSfx(res.ok ? "confirm" : "error");
    } finally {
      setBusy(false);
    }
  };

  if (!view.open) {
    return (
      <section aria-label="百年大劫" data-testid="crisis-window" className="wx-stack wx-crisis">
        <LockedState
          title="大劫未至"
          reason="百年大劫尚未显化，无从筹备。"
          condition={"第 " + CRISIS_OPEN_YEAR + " 年起，底栏「家族」里出现「大劫」页签"}
        />
      </section>
    );
  }

  const settled = view.stage !== 0;
  const active = !settled && !view.passed;
  const doneRites = view.rites.filter((r) => r.done).length;
  const oddsTone = view.odds >= 60 ? "gold" : view.odds >= 35 ? "warn" : "danger";
  const tierTone = view.tier.tier === 3 ? "danger" : view.tier.tier === 2 ? "warn" : "gold";

  return (
    <section aria-label="百年大劫" data-testid="crisis-window" className="wx-stack wx-crisis">
      {settled ? <ResultCard view={view} data={data} /> : null}

      {view.passed && !settled ? (
        <Card title="劫云已过境" testId="crisis-passed">
          <p className="wx-crisis-lead">第 {CRISIS_CLOSE_YEAR} 年百年大劫降临，家族未敢应劫。</p>
          <p className="wx-crisis-note">大劫已载入结局落款；此前筹备所费不退。</p>
        </Card>
      ) : null}

      {active ? (
        <Card title="劫势" extra={<Tag tone={tierTone}>{view.tier.name}</Tag>} testId="crisis-tier">
          <p className="wx-crisis-lead">第 {view.year} 年 · {view.tier.desc}</p>
          <ol className="wx-crisis-tiers" aria-label="劫势三档">
            {TIER_ORDER.map((t) => {
              const info = CRISIS_TIERS[t];
              const now = t === view.tier.tier;
              return (
                <li
                  key={t}
                  className={now ? "wx-crisis-tier wx-crisis-tier-now" : "wx-crisis-tier"}
                  data-tier={t}
                  data-now={now ? "true" : undefined}
                >
                  <span className="wx-crisis-tier-name">{info.name}</span>
                  <span className="wx-crisis-tier-years">{TIER_YEARS[t]}</span>
                  <span className="wx-crisis-tier-gain">
                    {info.penalty === 0 ? "成功率不降" : "成功率 −" + info.penalty + "%"} · 各进 {info.gain} 境
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="wx-crisis-note">
            距百年之期还有 {view.yearsLeft} 年——第 {CRISIS_CLOSE_YEAR} 年劫云过境，届时再无应劫之机。越晚渡劫越险，天恩越厚。
          </p>
        </Card>
      ) : null}

      {active ? (
        <>
          <StatGrid
            columns={3}
            testId="crisis-stats"
            items={[
              { label: "渡劫成功率", value: view.odds + "%", tone: oddsTone === "gold" ? "gold" : oddsTone === "warn" ? "warn" : "danger" },
              { label: "最高境界", value: realmNameOf(config, view.maxJinjie), hint: "劫势基准 " + realmNameOf(config, view.threat) },
              { label: "在世族人", value: view.alive + " 人", hint: "成功则各进 " + view.tier.gain + " 境" },
            ]}
          />
          <Card title="成功率构成" testId="crisis-odds-card">
            <Progress
              value={view.odds}
              max={100}
              tone={oddsTone}
              label="当前成功率"
              valueText={view.odds + "%"}
              testId="crisis-odds-bar"
            />
            <DescList
              dense
              testId="crisis-odds-breakdown"
              items={[
                { label: "基础", value: view.oddsBase + "%" },
                {
                  label: "境界",
                  value: signed(view.oddsRealm) + "%",
                  hint: "最高 " + realmNameOf(config, view.maxJinjie) + "，劫势基准 " + realmNameOf(config, view.threat) + "（每高 1 境 +3%）",
                },
                { label: "劫势", value: view.oddsTier === 0 ? "不降" : signed(view.oddsTier) + "%", hint: view.tier.name },
                {
                  label: "准备",
                  value: "+" + view.oddsPrep + "%",
                  hint: "已办 " + doneRites + " / " + view.rites.length + " 项",
                },
              ]}
            />
          </Card>
        </>
      ) : null}

      <RitesCard view={view} data={data} config={config} busy={busy} onRite={(id) => void doRite(id)} />

      {active ? (
        <>
          <Card title="抉择" testId="crisis-choice">
            <DescList
              items={[
                {
                  label: "应劫成功",
                  value: "全族 " + view.alive + " 人各进 " + view.tier.gain + " 境，声势 +" + view.successImpetus,
                  tone: "good",
                },
                {
                  label: "应劫失败",
                  value: "修为最高的 " + view.failCount + " 人各跌一境，声势 −" + view.failImpetus,
                  tone: "danger",
                },
                {
                  label: "散财避劫",
                  value: (
                    <>
                      花 <CostList cost={view.avoidCost} data={data} />，不掷骰、无天恩、无折损
                    </>
                  ),
                  tone: "muted",
                },
              ]}
            />
            <Notice tone="info">
              应劫只有一次。也可以先不处理——劫势每十年升一档；第 {CRISIS_CLOSE_YEAR} 年劫云过境，未应劫者只在结局留下一行「未应劫」。
            </Notice>
          </Card>
          <StickyFooter hint="应劫与避劫都不可重来。">
            <WxButton
              variant="secondary"
              disabled={busy || !view.canAvoid}
              disabledReason={view.avoidReason}
              testId="crisis-avoid"
              onClick={() => void doAvoid()}
            >
              散财避劫
            </WxButton>
            <WxButton variant="primary" disabled={busy || !view.canFace} testId="crisis-face" onClick={() => void doFace()}>
              应劫
            </WxButton>
          </StickyFooter>
        </>
      ) : null}
    </section>
  );
}

export default CrisisWindow;
