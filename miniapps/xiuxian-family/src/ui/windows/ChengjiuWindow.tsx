/**
 * 成就窗（chengjiu.panel）：四类型分区 + 条目（名称/描述/奖励/达标时间/状态）+ 领取 + 本地播报。
 *
 * 原文依据：WChengJiuxx.load（分组与 id 逆序）/ initChengjiu（只有已达标条目可见、
 * 组标题＝type_name＋已解锁/总数、空态）/ WChengJiuxx1.getAward（领取走 addConst，成功播 award 音）。
 * WChengJiuxx2 是「新达成广播窗」（单条 name/des/时间 + 「查看」进主窗）。
 *
 * 本地扩展：四类分组常驻（0 解锁也显示），每类已解锁行后跟一条「下一档」未解锁目标
 * （带进度条、无领取按钮）；0 解锁时保留空态提示。
 *
 * 本地播报口径：
 * 1) 领取时 toast + award 音效；
 * 2) 窗顶「新达成 N 条」播报条：点「播报最新」用 toast 朗读一条；点「查看」定位到该条目。
 * 另导出 announceChengjiu(newIds, deps) 供宿主在 checkChengjiu 产出新 id 后调用（同一条播报口径）。
 *
 * 约束：render 纯 Node renderToString 可渲染，无 useEffect／墙钟／DOM 访问；
 * 全部按钮都真实写入存档（经 ctx.mutate），不可用时按钮禁用并给出原因；保留既有 data-testid。
 */
import { useState, type ReactElement } from "react";
import {
  CHENGJIU_TABLE,
  chengjiuAwardLabel,
  chengjiuCounters,
  chengjiuGroups,
  chengjiuPendingCount,
  claimChengjiu,
  type ChengjiuDeps,
  type ChengjiuGroup,
  type ChengjiuItem,
} from "../../core/chengjiu.js";
import { parseNeed } from "../../core/configRuntime.js";
import type { SaveData } from "../../core/types.js";
import { playSfx } from "../audio/index.js";
import { EmptyState, Notice, Progress, ScrollRegion, Section, StatGrid, Tag, WxButton, type StatItem } from "../components/index.js";
import { toast } from "../feedback/index.js";

// 窗口上下文：契约 §3 形状照抄（各线不从 shell 导入类型）。
export interface ChengjiuCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/** 时间戳 → 「YYYY-MM-DD HH:mm」；缺省 0 显示「—」（SSR 无墙钟依赖，只格式化存档里的值）。 */
function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * 播报文案（纯函数）：等价 WChengJiuxx2.initInfo 的单条展示
 * （YMSprite2 name / YMSprite3 des / YMSprite4 「于{时间}达成」xxOneCStrgt(118)）。
 */
export function chengjiuBroadcastText(item: Pick<ChengjiuItem, "name" | "des" | "time">): string {
  return "成就达成：「" + item.name + "」" + (item.des ? " · " + item.des : "") + "（于" + formatTime(item.time) + "达成）";
}

/** 从各分组里按 id 找条目（播报用；找不到返回 null）。 */
export function findChengjiuItem(
  groups: ReturnType<typeof chengjiuGroups>,
  id: number,
): ChengjiuItem | null {
  for (const g of groups) {
    for (const item of g.items) if (item.id === id) return item;
  }
  return null;
}

/**
 * 新达成播报：给宿主在 checkChengjiu 返回非空 id 列表后调用（WChengJiuxx2 的本地等价）。
 * 只 toast + event 音效，不写存档、不阻塞；找不到的 id 静默跳过。
 * @returns 实际播报的条数
 */
export interface BroadcastIo {
  toast: (message: string, kind?: "info" | "success" | "error") => void;
  playSfx: (name: "event" | "award" | "error") => void;
}

/** 默认播报出口：H 线的 toast + 音频单例（测试可注入 fake 断言调用）。 */
export const defaultBroadcastIo: BroadcastIo = {
  toast: (message, kind) => toast(message, kind),
  playSfx: (name) => playSfx(name),
};

export function announceChengjiu(
  newIds: readonly number[],
  deps: ChengjiuDeps,
  data: SaveData,
  io: BroadcastIo = defaultBroadcastIo,
): number {
  if (newIds.length === 0) return 0;
  const groups = chengjiuGroups(data, deps);
  let n = 0;
  for (const id of newIds) {
    const item = findChengjiuItem(groups, id);
    if (!item) continue;
    io.toast(chengjiuBroadcastText(item), "success");
    n += 1;
  }
  if (n > 0) io.playSfx("event");
  return n;
}

/** 某类型「下一档」未解锁目标（窗口进度行用）。 */
export interface ChengjiuNextGoal {
  id: number;
  name: string;
  des: string;
  threshold: number;
  current: number;
  awardType: number;
  awardAmount: number;
}

type NextGoalRow = Record<string, unknown> & {
  id: number; type: number; type_name: string; name: string; des: string; num: number; award: string;
};

function finiteOrZero(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 与 core desFor 同文（不导入 core 私有函数，文案口径保持一致）。 */
function nextDesFor(type: number, threshold: number): string {
  if (type === 1) return `累计领取福利 ${threshold} 次`;
  if (type === 2) return `家族走过 ${threshold} 天`;
  if (type === 3) return `家族人数达到 ${threshold} 人`;
  return `家族传承满 ${threshold} 年`;
}

/**
 * 计算某类型「下一档」未解锁目标：表行按 (num, id) 升序（与 core rowsOfType 同序）取第一条未解锁行，
 * 进度取存档内四类计数器高水位；该类型已全部解锁返回 null，未知 type 的当前进度按 0。
 */
export function chengjiuNextGoal(
  data: SaveData,
  group: ChengjiuGroup,
  deps: ChengjiuDeps,
): ChengjiuNextGoal | null {
  const rows = deps.config.group<NextGoalRow>(CHENGJIU_TABLE, group.type, "type");
  const unlockedIds = new Set(group.items.map((i) => i.id));
  const row = [...rows]
    .sort((a, b) => finiteOrZero(a.num) - finiteOrZero(b.num) || finiteOrZero(a.id) - finiteOrZero(b.id))
    .find((r) => !unlockedIds.has(r.id));
  if (!row) return null;

  const threshold = finiteOrZero(row.num);
  const counters = chengjiuCounters(data);
  let current = 0;
  if (group.type === 1) current = counters.welfare;
  else if (group.type === 2) current = counters.day;
  else if (group.type === 3) current = counters.members;
  else if (group.type === 4) current = counters.years;

  const parts = parseNeed(row.award);
  const hasAward = parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]);
  return {
    id: row.id,
    name: String(row.name ?? ""),
    des: nextDesFor(group.type, threshold),
    threshold,
    current,
    awardType: hasAward ? parts[0] : 0,
    awardAmount: hasAward ? parts[1] : 0,
  };
}

export function ChengjiuWindow({ ctx, deps }: { ctx: ChengjiuCtx; deps: ChengjiuDeps }): ReactElement {
  const data = ctx.data;
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [focusId, setFocusId] = useState<number | null>(null);
  const groups = chengjiuGroups(data, deps);
  const counters = chengjiuCounters(data);
  const pending = chengjiuPendingCount(data);
  const total = groups.reduce((s, g) => s + g.total, 0);
  const unlocked = groups.reduce((s, g) => s + g.unlocked, 0);
  const newestPending = groups.flatMap((g) => g.items).filter((i) => i.pending).sort((a, b) => b.id - a.id)[0] ?? null;

  const onClaim = (item: ChengjiuItem): void => {
    let result: { ok: boolean; text: string } = { ok: false, text: "" };
    ctx.mutate(() => {
      result = claimChengjiu(data, deps, item.id);
    });
    setMsg(result);
    toast(result.text, result.ok ? "success" : "error");
    playSfx(result.ok ? "award" : "error");
    if (result.ok) setFocusId(item.id);
  };

  const onBroadcast = (): void => {
    if (!newestPending) return;
    toast(chengjiuBroadcastText(newestPending), "success");
    playSfx("event");
    setFocusId(newestPending.id);
  };

  const stats: StatItem[] = [
    { label: "已解锁", value: unlocked + " / " + total, tone: "gold" },
    { label: "新达成", value: pending + " 条", tone: pending > 0 ? "good" : "muted" },
    { label: "福利领取", value: counters.welfare + " 次" },
    { label: "族人 / 传承", value: counters.members + " 人 · " + counters.years + " 年" },
  ];

  return (
    <section aria-label="成就" data-testid="chengjiu-window" className="wx-sys-window wx-sys-window-fill">
      <StatGrid columns={2} items={stats} />

      {pending > 0 ? (
        <Notice tone="success" testId="chengjiu-broadcast">
          <span className="wx-sys-banner-main">
            新达成 {pending} 条成就，可领取奖励。点「播报最新」会在这里显示最新一条。
          </span>
          <span className="wx-sys-banner-actions">
            <WxButton testId="chengjiu-broadcast-play" onClick={onBroadcast} disabledReason={newestPending ? undefined : "没有可播报的条目"}>
              播报最新
            </WxButton>
            {newestPending ? (
              <WxButton testId="chengjiu-broadcast-find" onClick={() => setFocusId(newestPending.id)}>查看</WxButton>
            ) : null}
          </span>
        </Notice>
      ) : null}

      {unlocked === 0 ? (
        <EmptyState text="尚无成就达成。族人增多、家族开枝散叶、累计领取福利，都会陆续解锁四类成就；下面是各类型的下一档目标与进度。" />
      ) : null}

      <ScrollRegion className="wx-sys-scroll" testId="chengjiu-scroll">
        {groups.map((group) => {
          const next = chengjiuNextGoal(data, group, deps);
          return (
            <Section
              key={group.type}
              title={group.typeName}
              extra={group.unlocked + "/" + group.total}
              collapsible={false}
            >
              <ul className="wx-sys-list">
                {group.items.map((item) => (
                  <li
                    key={item.id}
                    className={"wx-sys-row" + (item.pending ? " wx-sys-row-new" : "") + (focusId === item.id ? " wx-sys-row-focus" : "")}
                    data-testid={"chengjiu-row-" + item.id}
                  >
                    <div className="wx-sys-row-main">
                      <div>
                        {item.pending ? <Tag tone="gold">[新]</Tag> : null}
                        <strong>{item.name}</strong>
                        {item.claimed ? <span className="wx-sys-meta">（已领取）</span> : null}
                      </div>
                      <div className="wx-sys-meta">
                        {item.des} · 奖励：{chengjiuAwardLabel(item)} · 达标时间：{formatTime(item.time)}
                      </div>
                    </div>
                    <div className="wx-sys-row-actions">
                      {item.claimed ? (
                        <WxButton disabled disabledReason="该成就奖励已领取">已领取</WxButton>
                      ) : (
                        <WxButton variant="primary" testId={"chengjiu-claim-" + item.id} onClick={() => onClaim(item)}>领取</WxButton>
                      )}
                    </div>
                  </li>
                ))}
                {next ? (
                  <li key={"next-" + next.id} className="wx-sys-row wx-sys-row-locked" data-testid={"chengjiu-next-" + next.id}>
                    <div className="wx-sys-row-main">
                      <div>
                        <Tag tone="muted">下一档</Tag><strong>{next.name}</strong>
                      </div>
                      <div className="wx-sys-meta">
                        {next.des} · 奖励：{chengjiuAwardLabel(next)}
                      </div>
                      <Progress
                        size="sm"
                        tone="gold"
                        value={next.current}
                        max={next.threshold}
                        label="进度"
                        valueText={Math.min(next.current, next.threshold) + " / " + next.threshold}
                        testId={"chengjiu-next-progress-" + next.id}
                      />
                    </div>
                  </li>
                ) : null}
              </ul>
            </Section>
          );
        })}
      </ScrollRegion>

      {msg ? (
        <Notice tone={msg.ok ? "success" : "error"} data-testid="chengjiu-msg">
          {msg.text}
        </Notice>
      ) : null}
    </section>
  );
}

export default ChengjiuWindow;
