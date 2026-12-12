/**
 * 成就窗（chengjiu.panel）：四类型分区 + 条目（名称/描述/奖励/达标时间/状态）+ 领取。
 *
 * 原文依据：WChengJiuxx.load（分组与 id 逆序）/ initChengjiu（只有已达标条目可见、
 * 组标题＝type_name＋已解锁/总数、空态）/ WChengJiuxx1.getAward（领取走 addConst）。
 * WChengJiuxx2 的「新成就广播窗」本地不另开窗：新达成（zhibo 队列）在列表内标「新」，
 * 并在顶部给一行汇总提示（回传台账登记）。
 *
 * 约束：render 纯 Node renderToString 可渲染，无 useEffect／墙钟／DOM 访问；
 * 全部按钮都真实写入存档（经 ctx.mutate），不可用时按钮禁用并给出原因。
 */
import { useState, type CSSProperties, type ReactElement } from "react";
import {
  chengjiuAwardLabel,
  chengjiuCounters,
  chengjiuGroups,
  chengjiuPendingCount,
  claimChengjiu,
  type ChengjiuDeps,
  type ChengjiuItem,
} from "../../core/chengjiu.js";
import type { SaveData } from "../../core/types.js";

// 窗口上下文：契约 §3 形状照抄（各线不从 shell 导入类型）。
export interface ChengjiuCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 720 };
const warn: CSSProperties = { color: "#a33" };
const okStyle: CSSProperties = { color: "#276" };
const list: CSSProperties = { listStyle: "none", padding: 0, margin: 0 };
const row: CSSProperties = { borderTop: "1px solid #ddd", padding: "8px 0" };
const meta: CSSProperties = { color: "#666", fontSize: 13 };
const itemBox: CSSProperties = { marginTop: 10 };

/** 时间戳 → 「YYYY-MM-DD HH:mm」；缺省 0 显示「—」（SSR 无墙钟依赖，只格式化存档里的值）。 */
function formatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const d = new Date(ms);
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function ChengjiuWindow({ ctx, deps }: { ctx: ChengjiuCtx; deps: ChengjiuDeps }): ReactElement {
  const data = ctx.data;
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const groups = chengjiuGroups(data, deps);
  const counters = chengjiuCounters(data);
  const pending = chengjiuPendingCount(data);
  const total = groups.reduce((s, g) => s + g.total, 0);
  const unlocked = groups.reduce((s, g) => s + g.unlocked, 0);
  const shown = groups.filter((g) => g.unlocked > 0);

  const onClaim = (item: ChengjiuItem): void => {
    let result: { ok: boolean; text: string } = { ok: false, text: "" };
    ctx.mutate(() => {
      result = claimChengjiu(data, deps, item.id);
    });
    setMsg(result);
  };

  return (
    <section aria-label="成就" style={box}>
      <h2>成就</h2>
      <p style={meta}>
        已解锁 {unlocked} / {total} · 新达成 {pending} 条 · 当前进度：福利领取 {counters.welfare} 次 · 家族{" "}
        {counters.day} 天 · 族人 {counters.members} 人 · 传承 {counters.years} 年
      </p>
      {pending > 0 ? (
        <p style={okStyle}>标「新」的是刚达成、还没领取的成就，领取后会从新达成列表里移除。</p>
      ) : null}

      {shown.length === 0 ? (
        <p>尚无成就达成。族人增多、家族开枝散叶、累计领取福利，都会陆续解锁四类成就。</p>
      ) : (
        shown.map((group) => (
          <div key={group.type} style={itemBox}>
            <h3>
              {group.typeName}（{group.unlocked}/{group.total}）
            </h3>
            <ul style={list}>
              {group.items.map((item) => (
                <li key={item.id} style={row}>
                  <div>
                    {item.pending ? <strong style={okStyle}>[新] </strong> : null}
                    <strong>{item.name}</strong>
                    {item.claimed ? <span style={meta}>（已领取）</span> : null}
                  </div>
                  <div style={meta}>
                    {item.des} · 奖励：{chengjiuAwardLabel(item)} · 达标时间：{formatTime(item.time)}
                  </div>
                  <div>
                    {item.claimed ? (
                      <button disabled title="该成就奖励已领取">已领取</button>
                    ) : (
                      <button onClick={() => onClaim(item)}>领取</button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}

      {msg ? <p style={msg.ok ? okStyle : warn}>{msg.text}</p> : null}
      <p>
        <button onClick={() => ctx.close()}>关闭</button>
      </p>
    </section>
  );
}

export default ChengjiuWindow;
