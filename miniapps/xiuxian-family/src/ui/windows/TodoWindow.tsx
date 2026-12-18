import { useMemo, useState } from "react";
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { playSfx } from "../audio/index.js";
import { EmptyState, Section, Tag, WxButton } from "../components/index.js";
import { confirmAction, toast } from "../feedback/index.js";
import { computeBadges, todoItemDetails, todoItems, type BadgeCounts } from "../shell/badges.js";
import { GoalPanel } from "./GoalPanel.js";
import {
  planTodoActions,
  runAllTodoActions,
  runTodoAction,
  runTodoUpgrade,
  todoToastText,
  type TodoActionKey,
  type TodoActionResult,
  type TodoUpgradeKey,
  type TodoDeps,
} from "../shell/todoActions.js";
import { updateUiPrefs, useUiPrefs } from "../shell/uiPrefs.js";
import type { WindowContext } from "../shell/types.js";

/**
 * 待办汇总 / 一键收菜（shell.todo，V2.1 §1）。
 *
 * - 上半屏：可一键处理的待办（签到 / 成就 / 邮件附件 / 历练结算 / 产业空岗），
 *   每行一个动作；产业一键派工会重排现有岗位，单独二次确认；
 * - 下半屏：其余待办（高品宝物、三师晋升、设施、功法）——三师 / 设施 / 功法
 *   可在行内「一键升级」（可选勾选使用神源），需要细选或高品宝物仍走「前往」。
 *
 * 写操作全部委托 `shell/todoActions.ts` → `src/core/**` 已有入口，本窗口不改任何结算。
 */

function safeCounts(ctx: WindowContext, deps: TodoDeps): BadgeCounts | null {
  try {
    return computeBadges(ctx.data, deps);
  } catch {
    return null;
  }
}

const UPGRADE_KEY_SET = new Set<string>(["promote", "facility", "gongfa"]);

function isUpgradeKey(key: string): key is TodoUpgradeKey {
  return UPGRADE_KEY_SET.has(key);
}

function ResultsList({ results, testId }: { results: TodoActionResult[]; testId: string }): ReactElement | null {
  if (results.length === 0) return null;
  return (
    <ul className="wx-todo-results" data-testid={testId}>
      {results.map((r) => (
        <li key={r.key} data-ok={r.ok ? "true" : "false"}>
          <div className="wx-todo-result-body">
            <span className="wx-todo-result-line">
              <span className="wx-todo-result-label">{r.label}</span>
              <span className="wx-todo-result-text">{r.text}</span>
            </span>
            {r.details.length > 0 ? (
              <ul
                className="wx-todo-result-details"
                data-testid={(testId === "todo-results" ? "todo-result-details-" : testId + "-details-") + r.key}
              >
                {r.details.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function TodoWindow({ ctx }: { ctx: WindowContext }): ReactElement {
  const deps = useMemo<TodoDeps>(() => ({ config: defaultGameConfig, rng: createSeededRandom(20261213) }), []);
  const [results, setResults] = useState<TodoActionResult[]>([]);
  const [upgradeResults, setUpgradeResults] = useState<TodoActionResult[]>([]);
  const prefs = useUiPrefs();
  const useShenyuan = prefs.todoUseShenyuan;
  const [version, setVersion] = useState(0);
  void version;

  const counts = safeCounts(ctx, deps);
  const items = counts ? todoItems(counts, todoItemDetails(ctx.data, deps, counts)) : [];
  const plans = planTodoActions(ctx.data, deps);
  const planKeys = new Set(plans.map((p) => p.key));

  const apply = (fn: () => TodoActionResult[], setter: (value: TodoActionResult[]) => void = setResults): void => {
    let out: TodoActionResult[] = [];
    ctx.mutate(() => {
      out = fn();
    });
    setter(out);
    setVersion((v) => v + 1);
    // toast 展示逐项具体内容（小类名 + 奖励明细），不再只说「已收下 N 类待办」。
    const summary = todoToastText(out);
    toast(summary.text, summary.ok ? "success" : "error");
    playSfx(out.length === 0 ? "click" : summary.ok ? "award" : "error");
  };

  const runOne = (key: TodoActionKey): void => {
    apply(() => [runTodoAction(ctx.data, deps, key)]);
  };

  const runEstate = async (): Promise<void> => {
    const ok = await confirmAction({
      title: "一键最优派工",
      body: "会先清空现有派工，再按成员加成从高到低重排全部已解锁岗位。",
      confirmLabel: "重新派工",
      cancelLabel: "取消",
    });
    if (!ok) return;
    runOne("estate");
  };

  const runAll = (): void => {
    apply(() => runAllTodoActions(ctx.data, deps, false));
  };

  const runUpgrade = (key: TodoUpgradeKey): void => {
    playSfx("click");
    apply(() => [runTodoUpgrade(ctx.data, deps, key, { useShenyuan })], setUpgradeResults);
  };

  const actionable = items.filter((item) => planKeys.has(item.key as TodoActionKey));
  const manual = items.filter((item) => !planKeys.has(item.key as TodoActionKey));
  const hasUpgradeItems = manual.some((item) => isUpgradeKey(item.key));
  // 只有一个安全动作时，底部「全部领取 / 结算」与行内按钮点下去做的是同一件事，
  // 会出现截图里的重复按钮；统一保留行内具体动作，仅在 ≥2 个安全动作时提供总按钮。
  const showRunAll = plans.filter((p) => !p.destructive).length > 1;

  return (
    <section aria-label="待办汇总" className="wx-stack" data-testid="todo-window">
      <Section title="家族目标" defaultOpen>
        <GoalPanel data={ctx.data} />
      </Section>
      <Section title="一键收菜" defaultOpen>
        {plans.length === 0 ? (
          <EmptyState title="眼下没有可一键处理的事" description="签到、成就、邮件附件与历练结算都办完了。" />
        ) : (
          <div className="wx-stack-sm">
            {plans.map((plan) => (
              <div key={plan.key} className="wx-todo-row" data-testid={"todo-action-" + plan.key}>
                <span className="wx-todo-row-main">
                  <span className="wx-todo-row-label">{plan.label}</span>
                  <Tag tone={plan.destructive ? "warn" : "success"}>{plan.count + " 项"}</Tag>
                </span>
                {plan.destructive ? (
                  <WxButton
                    size="sm"
                    variant="secondary"
                    testId={"todo-run-" + plan.key}
                    onClick={() => void runEstate()}
                  >
                    {plan.actionLabel}
                  </WxButton>
                ) : (
                  <WxButton
                    size="sm"
                    variant="primary"
                    testId={"todo-run-" + plan.key}
                    onClick={() => runOne(plan.key)}
                  >
                    {plan.actionLabel}
                  </WxButton>
                )}
              </div>
            ))}
            {showRunAll ? (
              <WxButton variant="primary" testId="todo-run-all" onClick={runAll}>
                全部领取 / 结算
              </WxButton>
            ) : null}
          </div>
        )}
        <ResultsList results={results} testId="todo-results" />
      </Section>

      <Section title="其余待办" defaultOpen>
        {manual.length === 0 ? (
          <p className="wx-muted">没有需要你亲自取舍的待办。</p>
        ) : (
          <div className="wx-stack-sm">
            {hasUpgradeItems ? (
              <label className="wx-todo-shenyuan" data-testid="todo-shenyuan-option">
                <input
                  type="checkbox"
                  data-testid="todo-use-shenyuan"
                  checked={useShenyuan}
                  aria-label="可选使用神源"
                  onChange={(e) => {
                    playSfx("click");
                    updateUiPrefs({ todoUseShenyuan: e.target.checked });
                  }}
                />
                <span className="wx-todo-shenyuan-text">
                  <strong>{"可选使用神源"}</strong>
                  <small>{"勾选后，三师付费连晋、灵纹升级与灵石/仙晶不足补差才会消耗神源；不勾选只用免费与现有资源。"}</small>
                </span>
              </label>
            ) : null}
            {manual.map((item) => {
              const upgradeKey = isUpgradeKey(item.key) ? item.key : null;
              return (
                <div key={item.key} className="wx-todo-row wx-todo-row--stack" data-testid={"todo-manual-" + item.key}>
                  <span className="wx-todo-row-main">
                    <span className="wx-todo-row-label">{item.label}</span>
                    <Tag tone={item.tone === "warn" ? "warn" : item.tone === "success" ? "success" : "info"}>
                      {item.count + " 项"}
                    </Tag>
                  </span>
                  {item.details && item.details.length > 0 ? (
                    <ul className="wx-todo-row-details" data-testid={"todo-detail-" + item.key}>
                      {item.details.map((line, i) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  ) : null}
                  {upgradeKey ? (
                    <span className="wx-todo-row-actions">
                      <WxButton
                        size="sm"
                        variant="primary"
                        testId={"todo-upgrade-" + item.key}
                        onClick={() => runUpgrade(upgradeKey)}
                      >
                        一键升级
                      </WxButton>
                      <WxButton
                        size="sm"
                        variant="secondary"
                        testId={"todo-goto-" + item.key}
                        onClick={() => {
                          playSfx("click");
                          ctx.open(item.windowId);
                        }}
                      >
                        前往
                      </WxButton>
                    </span>
                  ) : (
                    <WxButton
                      size="sm"
                      variant="secondary"
                      testId={"todo-goto-" + item.key}
                      onClick={() => {
                        playSfx("click");
                        ctx.open(item.windowId);
                      }}
                    >
                      前往
                    </WxButton>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <ResultsList results={upgradeResults} testId="todo-upgrade-results" />
      </Section>

      {actionable.length === 0 && manual.length === 0 && plans.length === 0 ? (
        <p className="wx-muted" data-testid="todo-empty-hint">
          家族运转平稳，暂时没有待办。
        </p>
      ) : null}
    </section>
  );
}

export default TodoWindow;
