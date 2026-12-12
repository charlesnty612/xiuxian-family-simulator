/**
 * 排名窗（paiming.panel）：五个 tab（境界/天资/四维/灵根/印记）+ 名次列表。
 *
 * 原文依据：Wranking.load 的 YMLayout 子节点点击 = 切 tab（btnListStateMove + infoIndex +
 * refreshInfo）；Wranking.refreshInfo 的榜名取 xxStrHelpgt(203)[infoIndex]；
 * Wranking.bindTips 的每行字段（名次/姓名/年龄/辈分/主数值）与姓名点击
 * （xxOpenWsj(WChengyuan, id, !0)，本地对应 roster.memberDetail，payload { roleId }）。
 * 排序、筛选、上限与「升序截最低 100 → 本地从高到低取前 100」的展示口径差异见 core/paiming.ts 文件头。
 *
 * 约束：render 纯 Node renderToString 不抛错——无 useEffect、无墙钟、无 DOM 访问；
 * 全部按钮都有真实结果（切 tab / 开成员详情 / 关闭），空态有文案。
 */
import { useState } from "react";
import type { CSSProperties, ReactElement } from "react";
import {
  PAIMING_NOTE,
  PAIMING_TABS,
  PAIMING_TAB_LIMIT,
  rankMembers,
  rankSummary,
  type PaimingDeps,
  type PaimingRankRow,
  type PaimingTabKey,
} from "../../core/paiming.js";
import type { SaveData } from "../../core/types.js";

/** 窗口上下文：契约 §3 形状照抄（各线不从 shell 导入类型）。 */
export interface PaimingCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/** 点姓名的落点：原作 xxOpenWsj(WChengyuan, id, !0) 对应本地成员详情。 */
export function openMemberDetail(ctx: Pick<PaimingCtx, "open">, roleId: number): void {
  ctx.open("roster.memberDetail", { roleId });
}

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 760 };
const meta: CSSProperties = { color: "#6a6250", fontSize: 13, margin: "6px 0" };
const note: CSSProperties = { color: "#7a4a12", background: "#fdf6e3", border: "1px solid #e3d3a8", borderRadius: 6, padding: "6px 10px" };
const tabBar: CSSProperties = { display: "flex", gap: 6, flexWrap: "wrap", margin: "10px 0" };
const tabBase: CSSProperties = { padding: "6px 12px", fontSize: 14, borderRadius: 6, border: "1px solid #b8a678", background: "#fffdf6", cursor: "pointer", fontFamily: "inherit" };
const tabActive: CSSProperties = { ...tabBase, background: "#6b4f1d", borderColor: "#6b4f1d", color: "#fffdf6" };
const table: CSSProperties = { borderCollapse: "collapse", width: "100%" };
const cell: CSSProperties = { borderTop: "1px solid #e3dcef", padding: "3px 6px", textAlign: "left" };
const nameBtn: CSSProperties = { border: "none", background: "none", padding: 0, color: "#2a5aa8", cursor: "pointer", font: "inherit", textDecoration: "underline" };
const gradeColor: Record<number, string> = { 1: "#342d2b", 2: "#33AA23", 3: "#1364CC", 4: "#B613CC", 5: "#D68F11", 6: "#C32727" };

/** 每榜排序口径（与 core/paiming.ts 的比较器一一对应）。 */
const TAB_RULE: Record<PaimingTabKey, string> = {
  realm: "境界高者在前；同境界比修为，修为相同按成员编号升序。",
  tianz: "天资高者在前；同值按成员编号升序。",
  power: "战力＝攻击、生命、防御、速度各自乘大阵加成并向下取整后求和，高者在前。",
  body: "灵根档位高者在前（按灵根表 id）；同档按成员编号升序。",
  stamp: "印记档位高者在前（按印记表 id）；同档按成员编号升序。",
};

/** 每榜空态文案（原文无空态句，本地自撰）。 */
const TAB_EMPTY: Record<PaimingTabKey, string> = {
  realm: "本族暂无人踏入境界（境界为 0 的成员不上榜）。",
  tianz: "本族暂无可上榜的天资记录（天资为 0 的成员不上榜）。",
  power: "本族暂无在世成员，四维榜为空。",
  body: "本族暂无人测出灵根（灵根为 0 的成员不上榜）。",
  stamp: "本族暂无人觉醒印记（印记为 0 的成员不上榜）。",
};

const TAB_COLUMN: Record<PaimingTabKey, string> = {
  realm: "境界（品阶配色）",
  tianz: "天资",
  power: "战力",
  body: "灵根（品阶配色）",
  stamp: "印记（品阶配色）",
};

export function PaimingWindowView({ ctx, deps }: { ctx: PaimingCtx; deps: PaimingDeps }): ReactElement {
  const data = ctx.data;
  const [tab, setTab] = useState<PaimingTabKey>("realm");
  const ranks = rankMembers(data, deps);
  const summary = rankSummary(data, deps);
  const rows = ranks[tab];

  return (
    <section aria-label="排名" data-testid="paiming-panel" style={box}>
      <h2>排名</h2>
      <p>
        家族成员五榜：境界、天资、四维（战力）、灵根、印记。每榜最多 {PAIMING_TAB_LIMIT} 名，点姓名可查看该成员详情。
      </p>
      <p role="note" style={note}>{PAIMING_NOTE}</p>

      <div role="tablist" aria-label="排名榜单" style={tabBar}>
        {PAIMING_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            data-testid="paiming-tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            style={tab === t.key ? tabActive : tabBase}
          >
            {t.label}（{summary.byTab[t.key]}）
          </button>
        ))}
      </div>

      <p style={meta}>{TAB_RULE[tab]} 族内成员 {summary.total} 人，本榜 {rows.length} 人。</p>

      {rows.length === 0 ? (
        <p data-testid="paiming-empty">{TAB_EMPTY[tab]}</p>
      ) : (
        <table style={table}>
          <thead>
            <tr>
              <th style={cell}>名次</th>
              <th style={cell}>姓名</th>
              <th style={cell}>年龄</th>
              <th style={cell}>辈分</th>
              <th style={cell}>{TAB_COLUMN[tab]}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row: PaimingRankRow) => (
              <tr key={row.id} data-testid="paiming-row">
                <td style={cell}>{row.rank}</td>
                <td style={cell}>
                  <button
                    type="button"
                    data-testid="paiming-open-member"
                    onClick={() => openMemberDetail(ctx, row.id)}
                    title={"查看 " + row.name + " 的成员详情"}
                    style={nameBtn}
                  >
                    {row.name}
                  </button>
                </td>
                <td style={cell}>{row.age}</td>
                <td style={cell}>{row.tabId > 0 ? "第 " + row.tabId + " 辈" : "—"}</td>
                <td style={cell}>
                  <span
                    style={row.grade ? { color: gradeColor[row.grade], fontWeight: 600 } : undefined}
                    title={row.grade ? "品阶 " + row.grade : undefined}
                  >
                    {row.valueText}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <p style={meta}>
        原文境界榜、天资榜按升序只保留最低 100 名（名次 1 为最低）；本机为避免榜单只显示族中最弱的人，
        改为从高到低取前 100 名，名次 1 为最高。筛选条件、同值决胜（成员编号升序）与 100 名上限与原文一致。
      </p>
      <p style={meta}>
        主数值列的品阶沿用原作的六档配色（1 最深～6 最亮），光标悬停可看到品阶数字。
      </p>
      <p style={{ marginTop: 8 }}>
        <button type="button" onClick={() => ctx.close()}>关闭</button>
      </p>
    </section>
  );
}

export default PaimingWindowView;
