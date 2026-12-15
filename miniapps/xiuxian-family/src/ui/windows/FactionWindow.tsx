/**
 * 家族志向窗口（第 4 批 R20 · M4 流派分化）。
 *
 * 玩家在这里只做一件事：看清两条路线的加成与当前数值预览，然后二选一、确认定志。
 * 规则与倍率全在 core/factionRules.ts 与 core/faction.ts；本文件只负责呈现、确认与反馈。
 *
 * 反馈口径：
 * - 定志不可逆：点「定下此志」先过 confirmAction（danger），确认框里把加成、风味与
 *   「不可更改」写明；取消不写盘。第 30 年之后补选会追加「补立不追溯」一句。
 * - 写盘只走 core 的 factionChoose（同时重算全族 expDay 与产业月收），成功后 toast + levelup 音。
 * - 定志后窗口变为「已定志」样式：志名金印、定志年份、两条路线一明一暗（已定 / 未选），按钮消失。
 * - 诚实披露（设计评审嫁接）：当前家底（月收 / 月耗）、大劫灵石账单随月收同涨、月耗随境界上涨；
 *   百年传承落款定卷后再补选不改写落款。
 */
import { useState, type ReactElement } from "react";
import { defaultGameConfig, type GameConfig } from "../../core/configRuntime.js";
import {
  CRISIS_ARRAY_MIN_GOLD, CRISIS_ARRAY_MONTHS, CRISIS_AVOID_MIN_GOLD, CRISIS_AVOID_MONTHS,
} from "../../core/crisis.js";
import {
  FACTION_OPEN_YEAR, factionChoose, factionView, type FactionId, type FactionRouteView, type FactionView,
} from "../../core/faction.js";
import type { WindowContext } from "../shell/types.js";
import { Card, LockedState, Notice, Tag, WxButton, formatNumber } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { confirmAction, toast } from "../feedback/index.js";

/** 在 ctx.mutate 里跑一个 core 写入口并刷新；返回它的结果。 */
function inMutate<T>(ctx: WindowContext, fn: () => T): T {
  let out: T | undefined;
  ctx.mutate(() => {
    out = fn();
    ctx.refresh();
  });
  return out as T;
}

/** 大劫两笔按月收计价的灵石账单（与 crisis.ts 的 crisisRiteCost('array') / crisisAvoidCost 同式）。 */
function crisisBills(income: number): { array: number; avoid: number } {
  return {
    array: Math.max(CRISIS_ARRAY_MIN_GOLD, CRISIS_ARRAY_MONTHS * income),
    avoid: Math.max(CRISIS_AVOID_MIN_GOLD, CRISIS_AVOID_MONTHS * income),
  };
}

function RouteCard(props: {
  rv: FactionRouteView;
  view: FactionView;
  busy: boolean;
  onChoose: (id: FactionId) => void;
}): ReactElement {
  const { rv, view, busy, onChoose } = props;
  const def = rv.def;
  const decided = view.chosen !== null;
  const can = !busy && view.canChoose;
  const billNow = crisisBills(rv.incomeNow);
  const billAfter = crisisBills(rv.incomeAfter);
  return (
    <div
      className={"wx-faction-route" + (rv.chosen ? " wx-faction-route-chosen" : "") + (decided && !rv.chosen ? " wx-faction-route-dim" : "")}
      data-testid={"faction-route-" + def.id}
      data-chosen={rv.chosen ? "true" : "false"}
    >
      <div className="wx-faction-route-head">
        <span className="wx-faction-route-name">{def.name}</span>
        {rv.chosen ? <Tag tone="success">已定志</Tag> : decided ? <Tag tone="muted">未选</Tag> : null}
      </div>
      <span className="wx-faction-route-tagline">{def.tagline}</span>
      <p className="wx-faction-route-desc">{def.desc}</p>
      <ul className="wx-faction-bonuses" data-testid={"faction-bonuses-" + def.id}>
        {rv.bonuses.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
      <div className="wx-faction-preview" data-testid={"faction-preview-" + def.id}>
        {def.incomePct !== 0 ? (
          <span>
            产业月收：{formatNumber(rv.incomeNow)}/月 → <strong>约 {formatNumber(rv.incomeAfter)}/月</strong>
          </span>
        ) : null}
        {def.expPct !== 0 ? (
          <span>
            全族月修合计：约 {formatNumber(rv.expDayNow)} → <strong>约 {formatNumber(rv.expDayAfter)}</strong>
          </span>
        ) : null}
        {def.statsPct !== 0 ? (
          <span>
            四维：攻击 / 生命 / 防御 / 速度同乘 <strong>×{(100 + def.statsPct) / 100}</strong>
          </span>
        ) : null}
        {def.incomePct !== 0 ? (
          <span data-testid={"faction-crisis-bills-" + def.id}>
            大劫账单：护山大阵 {formatNumber(billNow.array)} → 约 {formatNumber(billAfter.array)} 灵石 · 散财避劫{" "}
            {formatNumber(billNow.avoid)} → 约 {formatNumber(billAfter.avoid)} 灵石
          </span>
        ) : null}
      </div>
      <p className="wx-faction-caveat" data-testid={"faction-caveat-" + def.id}>
        {def.caveat}
      </p>
      {!decided ? (
        <WxButton
          variant="secondary"
          disabled={!can}
          disabledReason={view.reason}
          testId={"faction-choose-" + def.id}
          onClick={() => onChoose(def.id)}
        >
          定下此志
        </WxButton>
      ) : null}
    </div>
  );
}

export interface FactionWindowProps {
  ctx: WindowContext;
  config?: GameConfig;
}

export function FactionWindow({ ctx, config = defaultGameConfig }: FactionWindowProps): ReactElement {
  const data = ctx.data;
  const view = factionView(data, config);
  const [busy, setBusy] = useState(false);

  const doChoose = async (id: FactionId): Promise<void> => {
    if (busy || view.chosen || !view.canChoose) return;
    const rv = view.routes.find((r) => r.def.id === id);
    if (!rv) return;
    setBusy(true);
    try {
      const late = view.year > FACTION_OPEN_YEAR;
      const yes = await confirmAction({
        title: "定下「" + rv.def.name + "」之志？",
        body: rv.bonuses.join("、") + "。" + rv.def.desc + "志向一经定下，不可更改。"
          + (late ? "第 " + view.year + " 年补立，乘数自此刻生效，不追溯。" : ""),
        danger: true,
        confirmLabel: "定志",
        cancelLabel: "再想想",
      });
      if (!yes) {
        playSfx("cancel");
        return;
      }
      const res = inMutate(ctx, () => factionChoose(data, id, config));
      toast(res.text, res.ok ? "success" : "error");
      playSfx(res.ok ? "levelup" : "error");
    } finally {
      setBusy(false);
    }
  };

  if (!view.open) {
    return (
      <section aria-label="家族志向" data-testid="faction-window" className="wx-stack wx-faction">
        <LockedState
          title="机缘未至"
          reason="家族根基未稳，尚无余力谈志向。"
          condition={"第 " + FACTION_OPEN_YEAR + " 年起，底栏「家族」里出现「志向」页签"}
        />
      </section>
    );
  }

  if (view.reason === "族中无人") {
    return (
      <section aria-label="家族志向" data-testid="faction-window" className="wx-stack wx-faction">
        <LockedState title="族中无人" reason="族中已无在世族人，无志可定。" condition="待族中有人后再来定志" />
      </section>
    );
  }

  const chosenRoute = view.chosen;
  const chosenView = view.routes.find((r) => r.chosen);

  return (
    <section aria-label="家族志向" data-testid="faction-window" className="wx-stack wx-faction">
      {chosenRoute ? (
        <Card testId="faction-chosen" className="wx-faction-chosen">
          <div className="wx-faction-seal" data-testid="faction-chosen-name">{chosenRoute.name}</div>
          <p className="wx-faction-chosen-tagline">{chosenRoute.tagline}</p>
          <p className="wx-faction-chosen-meta" data-testid="faction-chosen-meta">
            第 {view.chosenYear} 年定志 · 一经定下，不可更改
          </p>
          <ul className="wx-faction-bonuses wx-faction-chosen-bonuses" data-testid="faction-chosen-bonuses">
            {chosenView!.bonuses.map((b) => (
              <li key={b}>已生效：{b}</li>
            ))}
          </ul>
          <p className="wx-faction-chosen-econ" data-testid="faction-chosen-econ">
            当前：产业月收 {formatNumber(view.monthlyIncome)} 灵石/月 · 全族月耗约 {formatNumber(view.monthlyUpkeep)} 灵石/月
            · 全族月修合计 约 {formatNumber(chosenView!.expDayNow)}
          </p>
        </Card>
      ) : (
        <Card title="定下家族志向" testId="faction-intro">
          <p className="wx-faction-lead">
            家族行至第 {view.year} 年，人丁初盛。此时为家族定一条往后数十载的活法——二选一，一经定下，不可更改。
          </p>
          <p className="wx-faction-econ" data-testid="faction-econ">
            当前家底：产业月收 {formatNumber(view.monthlyIncome)} 灵石/月 · 全族月耗约 {formatNumber(view.monthlyUpkeep)} 灵石/月。
            境界越高月耗越重，灵石见底会断供停修。
          </p>
          {view.legacyYear > 0 ? (
            <p className="wx-faction-late" data-testid="faction-late-note">
              百年传承落款已在第 {view.legacyYear} 年定卷（当时未立志）；此刻定志只作用于此后经营，不改写百年落款。
            </p>
          ) : null}
          <p className="wx-faction-note">未定志之前，家族照寻常路子往前走；何时定、定哪条，都由你决断。</p>
        </Card>
      )}

      <div className="wx-faction-routes" data-testid="faction-routes">
        {view.routes.map((rv) => (
          <RouteCard key={rv.def.id} rv={rv} view={view} busy={busy} onChoose={(id) => void doChoose(id)} />
        ))}
      </div>

      {chosenRoute ? (
        <Notice tone="info" testId="faction-chosen-note">
          家族志向已定，加成即时生效：修为按新速度积累，月收与四维按倍率结算；结局落款也会记下这一笔。
        </Notice>
      ) : (
        <Notice tone="warn" testId="faction-warn">
          志向一经定下不可更改：两条路线互斥，选定后另一条的加成永不生效。
        </Notice>
      )}
    </section>
  );
}

export default FactionWindow;
