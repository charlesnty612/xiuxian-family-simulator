import { useSyncExternalStore } from "react";
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { DescList, EmptyState, Section, Tag, type DescItem } from "../components/index.js";
import { buildChronicle, type ChroniclePerson } from "../shell/chronicle.js";
import { GoalPanel } from "./GoalPanel.js";
import { listFeed, subscribeFeed } from "../shell/feedStore.js";
import type { WindowContext } from "../shell/types.js";

/**
 * 家族编年史（family.chronicle，V2.1 §4）：「家族」域下的只读子页签。
 *
 * 只汇总已有数据：建族与规模、各成员生平里的突破 / 收服 / 剿灭节点、图腾与评价现状，
 * 外加本次会话主屏动态流。不新增存档字段、不写任何数值。
 */

const CHRONICLE_DEPS = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

function personMeta(p: ChroniclePerson): string {
  const generation = p.generation > 0 ? "第 " + p.generation + " 代" : "第 — 代";
  const age = p.alive ? p.age + " 岁" : "享年 " + p.age + " 岁";
  return generation + " · " + p.realm + " · " + age;
}

export function ChronicleWindow({ ctx }: { ctx: WindowContext }): ReactElement {
  // GameSession 原地修改 ctx.data，不做按引用 useMemo，保证「看面板时保持时间流动」时实时刷新。
  const view = buildChronicle(ctx.data, CHRONICLE_DEPS);
  const feed = useSyncExternalStore(subscribeFeed, listFeed, listFeed);

  const milestoneItems: DescItem[] = view.milestones.map((m) => ({ label: m.label, value: m.value }));

  return (
    <section aria-label="家族编年史" className="wx-stack" data-testid="chronicle-window">
      <Section title="立族" defaultOpen>
        <p className="wx-chronicle-founder" data-testid="chronicle-founder">
          始祖 <strong>{view.founderName}</strong> 开基立族，迄今第 {view.year} 年、传 {view.generations} 代。
        </p>
        <DescList dense items={milestoneItems} />
      </Section>

      <Section title="家族目标" defaultOpen>
        <GoalPanel data={ctx.data} />
      </Section>

      <Section title="历代达到过的境界" defaultOpen>
        {view.realms.length === 0 ? (
          <EmptyState title="尚无境界记录" description="族人突破后会在此留下印记。" />
        ) : (
          <ul className="wx-chronicle-list" data-testid="chronicle-realms">
            {view.realms.map((realm) => (
              <li key={realm.realmId}>
                <span className="wx-chronicle-item-main">{realm.name}</span>
                <span className="wx-chronicle-item-by">{realm.by.join("、")}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section
        title="族人名录"
        collapsible
        defaultOpen={false}
        summary={"共 " + view.people.length + " 人（在世 " + view.alive + " · 已故 " + view.dead + "）"}
        testId="chronicle-roster-section"
      >
        {view.people.length === 0 ? (
          <EmptyState title="尚无族人名录" description="族人出生后会在此留下名姓。" />
        ) : (
          <ul className="wx-chronicle-list" data-testid="chronicle-roster">
            {view.people.map((p) => {
              const meta = personMeta(p);
              const ariaLabel = p.name + "（" + (p.alive ? "在世" : "已故") + "），" + meta + "；点开看详情";
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className="wx-chronicle-person"
                    data-testid={"chronicle-person-" + p.id}
                    aria-label={ariaLabel}
                    onClick={() => ctx.open("roster.memberDetail", { roleId: p.id })}
                  >
                    <span className="wx-chronicle-person-main">
                      <span>{p.name}</span>
                      <Tag tone={p.alive ? "jade" : "muted"}>{p.alive ? "在世" : "已故"}</Tag>
                    </span>
                    <span className="wx-chronicle-person-meta">{meta}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="对外征伐" defaultOpen={false}>
        {view.conquests.length === 0 ? (
          <p className="wx-muted">尚未与对手家族分出胜负。</p>
        ) : (
          <ul className="wx-chronicle-list" data-testid="chronicle-conquests">
            {view.conquests.map((c, i) => (
              <li key={i}>
                <Tag tone={c.kind === "剿灭" ? "danger" : "jade"}>{c.kind}</Tag>
                <span className="wx-chronicle-item-main">{c.clan}</span>
                <span className="wx-chronicle-item-by">{c.by}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="本次会话动态" defaultOpen={false} summary={feed.length > 0 ? "共 " + feed.length + " 条" : undefined}>
        {feed.length === 0 ? (
          <p className="wx-muted">主屏动态流暂无记录。</p>
        ) : (
          <ul className="wx-chronicle-list" data-testid="chronicle-feed">
            {feed.map((item) => (
              <li key={item.id}>
                <span className="wx-chronicle-item-date">
                  {item.year + "年" + item.month + "月" + item.day + "日"}
                </span>
                <span className="wx-chronicle-item-main">{item.text}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </section>
  );
}

export default ChronicleWindow;
