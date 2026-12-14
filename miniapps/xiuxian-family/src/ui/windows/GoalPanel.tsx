import type { ReactElement } from "react";
import { familyGoals } from "../../core/goals.js";
import type { SaveData } from "../../core/types.js";
import { Notice, Tag } from "../components/index.js";

/**
 * 家族目标面板（待办汇总 / 家族编年史共用，只读）：
 * - 五阶段：立族安家 → 开枝散叶 → 小有名气 → 一方望族 → 百年世家（传承结局）；
 * - 显示当前阶段、当前要求进度（cur / need）、距百年传承剩余年数；灭族后显示暂停提示。
 * 数据来自 core/goals.familyGoals（纯读派生，不写存档）。
 */
export function GoalPanel({ data }: { data: SaveData }): ReactElement {
  const goals = familyGoals(data);
  const current = goals.current;
  const headline = goals.extinct
    ? "家族已灭族，阶段目标就此终结。"
    : current
      ? "当前阶段：" + current.title + " · 已完成 " + goals.doneCount + " / " + goals.steps.length
      : "全部阶段目标达成 · 家族传承圆满。";
  return (
    <div className="wx-goal-panel" data-testid="goal-panel" data-current={current ? current.id : "none"}>
      <p className="wx-goal-headline" data-testid="goal-headline">{headline}</p>
      {goals.extinct ? (
        <Notice tone="warn" testId="goal-extinct">家族无人在世、目标暂停；可在家族结局窗重开新档。</Notice>
      ) : (
        <>
          <ol className="wx-goal-steps" data-testid="goal-steps">
            {goals.steps.map((step) => {
              const isCur = current?.id === step.id;
              return (
                <li
                  key={step.id}
                  className="wx-goal-step"
                  data-testid={"goal-step-" + step.id}
                  data-done={step.done ? "true" : "false"}
                  data-current={isCur ? "true" : "false"}
                >
                  <span className="wx-goal-step-dot" aria-hidden="true">{step.done ? "✓" : isCur ? "●" : "○"}</span>
                  <span className="wx-goal-step-main">
                    <span className="wx-goal-step-title">{step.title}</span>
                    {isCur ? <span className="wx-goal-step-desc">{step.desc}</span> : null}
                  </span>
                  <Tag tone={step.done ? "success" : isCur ? "gold" : "muted"}>
                    {step.done ? "已达成" : isCur ? "进行中" : "未开始"}
                  </Tag>
                </li>
              );
            })}
          </ol>
          {current ? (
            <ul className="wx-goal-reqs" data-testid="goal-reqs">
              {current.requirements.map((r) => (
                <li key={r.label} data-done={r.done ? "true" : "false"}>
                  <span>{r.label}</span>
                  <span className="wx-goal-req-num">{r.cur + " / " + r.need}</span>
                  {r.done ? <Tag tone="success">已达成</Tag> : null}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="wx-goal-legacy" data-testid="goal-legacy">
            {goals.legacyReached
              ? "传承结局：立族满 " + goals.legacyYear + " 年已达成（当前第 " + goals.year + " 年）。"
              : "距百年传承还剩 " + goals.yearsToLegacy + " 年（第 " + goals.year + " / " + goals.legacyYear + " 年）。"}
          </p>
        </>
      )}
    </div>
  );
}

export default GoalPanel;
