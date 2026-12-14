/**
 * 排名窗（paiming.panel）：五个 tab（境界/天资/四维/灵根/印记）+ 名次列表 + 主数值说明窗。
 *
 * 原文依据：Wranking.load 的 YMLayout 子节点点击 = 切 tab（btnListStateMove + infoIndex +
 * refreshInfo）；Wranking.refreshInfo 的榜名取 xxStrHelpgt(203)[infoIndex]；
 * Wranking.bindTips 的每行字段（名次/姓名/年龄/辈分/主数值）与姓名点击
 * （xxOpenWsj(WChengyuan, id, !0)，本地对应 roster.memberDetail，payload { roleId }）。
 * 排序、筛选、上限与「升序截最低 100 → 本地从高到低取前 100」的展示口径差异见 core/paiming.ts 文件头。
 *
 * P3 补表现层缺口（P3-接口与边界 §6.2 第 1 项，原文确有入口）：
 * - 天资列：Wranking.bindTips 的 1==infoIndex 分支把主数值节点设成按钮，点击
 *   `xxOpenWsj(WChengyuan3, {id, node})`；WChengyuan3.init 取 roleInfo1.flairId 再
 *   `xxNumStrst("node_4/YMLabel1", 119, u.exp)`（119 = 「基础修为+%d/月」）。→ 本窗「说明」窗取同一口径。
 * - 灵根列：`xxOpenWsj(WKuFangTips1, {node, info: i.body}, 2)`；WKuFangTips1 的 e==2 分支渲染
 *   lz_body 行的 grade+name、lv（103 = 「%d级灵根」）、des、add（104 = 「修炼效率  +%d%」）。
 * - 印记列：`xxOpenWsj(WKuFangTips2, {node, id, e})`；WKuFangTips2.init 渲染 lz_stamp 行的
 *   grade+name 与 add（104）。
 * - 生成表缺项（登记）：无 lz_tianz 表（天资只经 lz_flair 档位影响修为），lz_stamp 无 des 字段，
 *   故这两处补一句标注「本地」的操作说明，其余字段仍逐字取生成表。
 *
 * 约束：render 纯 Node renderToString 不抛错——无 useEffect、无墙钟、无 DOM 访问；
 * 全部按钮都有真实结果（切 tab / 开说明窗 / 开成员详情 / 关闭），空态有文案；保留既有 data-testid。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import {
  PAIMING_TABS,
  PAIMING_TAB_LIMIT,
  numText,
  rankMembers,
  rankSummary,
  type PaimingDeps,
  type PaimingRankRow,
  type PaimingTabKey,
} from "../../core/paiming.js";
import type { SaveData } from "../../core/types.js";
import { iconForTop } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import { EmptyState, Icon, ScrollRegion, WxButton } from "../components/index.js";

/** 窗口上下文：契约 §3 形状照抄（各线不从 shell 导入类型）。 */
export interface PaimingCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/** 排名页玩家说明（显示层文案；core 的 PAIMING_NOTE 带「本机单机」，不再直接渲染）。 */
export const PAIMING_NOTE_TEXT = "排名只统计本族在世成员（不含胚胎），不并入对手家族，也不是全服排名。";

/** 点姓名的落点：原作 xxOpenWsj(WChengyuan, id, !0) 对应本地成员详情。 */
export function openMemberDetail(ctx: Pick<PaimingCtx, "open">, roleId: number): void {
  ctx.open("roster.memberDetail", { roleId });
}

/** 有原作说明入口的三个榜（天资 → WChengyuan3、灵根 → WKuFangTips1、印记 → WKuFangTips2）。 */
export type PaimingInfoKind = "tianz" | "body" | "stamp";

export const PAIMING_INFO_KINDS: readonly PaimingInfoKind[] = ["tianz", "body", "stamp"];

export interface PaimingInfo {
  kind: PaimingInfoKind;
  roleId: number;
  value: number;
  name: string;
}

export function paimingInfoSupported(tab: PaimingTabKey): tab is PaimingInfoKind {
  return (PAIMING_INFO_KINDS as readonly string[]).includes(tab);
}

/**
 * 说明窗开闭的纯状态（供窗口与单测共用）：
 * 传 next=null 关闭；点同一行同一榜再次触发则关闭（等价「点一下收起」）；换行/换榜则替换。
 */
export function togglePaimingInfo(current: PaimingInfo | null, next: PaimingInfo | null): PaimingInfo | null {
  if (!next) return null;
  if (current && current.kind === next.kind && current.roleId === next.roleId) return null;
  return next;
}

export interface PaimingInfoLine {
  text: string;
  /** 原文＝直接来自生成表 / 原作字符串；本地＝表里没有该字段时的本地操作说明。 */
  source: "原文" | "本地";
}

export interface PaimingInfoText {
  title: string;
  grade: number;
  lines: PaimingInfoLine[];
}

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function strOf(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/**
 * 说明窗文案（纯函数）：逐字段取生成表。
 * - body：lz_body 行（同名/品阶/等级/des/加成，对应 WKuFangTips1 的 2 号模式）；
 * - stamp：lz_stamp 行（品阶/加成，对应 WKuFangTips2）；
 * - tianz：lz_flair 行（roleInfo1.flairId，exp → 基础修为，对应 WChengyuan3 的 119 号串）。
 */
export function paimingInfoText(data: SaveData, deps: PaimingDeps, info: PaimingInfo): PaimingInfoText {
  if (info.kind === "body") {
    const row = deps.config.row("lz_body", info.value);
    if (!row) {
      return {
        title: "灵根说明",
        grade: 1,
        lines: [{ text: "这枚灵根（档位 " + info.value + "）暂无词条资料，无法展示品阶与加成。", source: "本地" }],
      };
    }
    return {
      title: "灵根说明：" + strOf(row.name),
      grade: numOf(row.grade),
      lines: [
        { text: strOf(row.name) + "（" + numOf(row.grade) + " 品 · " + numOf(row.lv) + " 级灵根）", source: "原文" },
        { text: strOf(row.des), source: "原文" },
        { text: "修炼效率 +" + numOf(row.add) + "%", source: "原文" },
      ],
    };
  }

  if (info.kind === "stamp") {
    const row = deps.config.row("lz_stamp", info.value);
    if (!row) {
      return {
        title: "印记说明",
        grade: 1,
        lines: [{ text: "这枚印记（档位 " + info.value + "）暂无词条资料。", source: "本地" }],
      };
    }
    return {
      title: "印记说明：" + strOf(row.name),
      grade: numOf(row.grade),
      lines: [
        { text: strOf(row.name) + "（" + numOf(row.grade) + " 品）", source: "原文" },
        { text: "修炼效率 +" + numOf(row.add) + "%", source: "原文" },
        {
          text: "印记在出生时按概率觉醒，决定四维与修为缘分；具体缘分可在成员详情查看。",
          source: "本地",
        },
      ],
    };
  }

  const r1 = data.roleInfo1.objs[String(info.roleId)];
  const flairId = numOf(r1?.flairId);
  const flair = flairId > 0 ? deps.config.row("lz_flair", flairId) : undefined;
  const lines: PaimingInfoLine[] = [{ text: "天资 " + numText(info.value) + "（" + info.name + "）", source: "原文" }];
  if (flair) {
    lines.push({
      text: "天资档 " + flairId + "：区间 " + numOf(flair.flair1) + "–" + numOf(flair.flair2),
      source: "原文",
    });
    lines.push({ text: "基础修为 +" + numOf(flair.exp) + "/月", source: "原文" });
    if (numOf(flair.realm_id1) > 0) {
      lines.push({
        text: "子女境界落在 " + numOf(flair.realm_id1) + "–" + numOf(flair.realm_id2) + " 境",
        source: "原文",
      });
    }
  } else {
    lines.push({ text: "该成员天资低于最低天资档。", source: "本地" });
  }
  lines.push({
    text: "天资越高，每月基础修为越高（由成员当前天资档决定）。",
    source: "本地",
  });
  return { title: "天资说明：" + info.name, grade: 1, lines };
}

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

/** 禁用的说明入口原因（境界/四维榜原文没有说明窗）。 */
const TAB_NO_INFO_REASON = "该榜没有可查看的说明（仅天资/灵根/印记榜可查看）";

/**
 * 初始 tab 与初始说明窗（payload {tab, info:{kind,roleId,value,name}}）。
 * 供取证/引导直接定位到某个榜与某条说明；无 payload 一律从境界榜、无说明窗开始。
 */
export function paimingInitialState(payload: unknown): { tab: PaimingTabKey; info: PaimingInfo | null } {
  const p = (payload && typeof payload === "object" ? payload : {}) as {
    tab?: unknown;
    info?: { kind?: unknown; roleId?: unknown; value?: unknown; name?: unknown };
  };
  const tab = PAIMING_TABS.some((t) => t.key === p.tab) ? (p.tab as PaimingTabKey) : "realm";
  const raw = p.info;
  if (!raw || typeof raw !== "object") return { tab, info: null };
  const kind = raw.kind;
  if (!paimingInfoSupported(tab) || (kind !== "tianz" && kind !== "body" && kind !== "stamp") || kind !== tab) {
    return { tab, info: null };
  }
  const roleId = Math.trunc(Number(raw.roleId));
  if (!Number.isFinite(roleId) || roleId <= 0) return { tab, info: null };
  return {
    tab,
    info: {
      kind,
      roleId,
      value: Math.trunc(Number(raw.value)) || 0,
      name: typeof raw.name === "string" ? raw.name : "",
    },
  };
}

export function PaimingWindowView({ ctx, deps }: { ctx: PaimingCtx; deps: PaimingDeps }): ReactElement {
  const data = ctx.data;
  const initial = paimingInitialState(ctx.payload);
  const [tab, setTab] = useState<PaimingTabKey>(initial.tab);
  const [info, setInfo] = useState<PaimingInfo | null>(initial.info);
  const ranks = rankMembers(data, deps);
  const summary = rankSummary(data, deps);
  const rows = ranks[tab];
  const infoText = info ? paimingInfoText(data, deps, info) : null;

  const pickTab = (next: PaimingTabKey): void => {
    playSfx("click");
    setTab(next);
    setInfo(null); // 换榜收起说明窗（原作文本节点随 tab 重建）
  };

  const openInfo = (row: PaimingRankRow): void => {
    if (!paimingInfoSupported(tab)) return;
    playSfx("click");
    setInfo((cur) => togglePaimingInfo(cur, { kind: tab, roleId: row.id, value: row.value, name: row.name }));
  };

  const closeInfo = (): void => {
    setInfo(null);
  };

  return (
    <section aria-label="排名" data-testid="paiming-panel" className="wx-sys-window">
      <h2 className="wx-sys-title">
        <Icon art={iconForTop("paiming")} size={26} className="wx-sys-title-icon" />
        排名
      </h2>
      <p>
        家族成员五榜：境界、天资、四维（战力）、灵根、印记。每榜最多 {PAIMING_TAB_LIMIT} 名，点姓名可查看该成员详情。
      </p>
      <p role="note" className="wx-sys-hint">{PAIMING_NOTE_TEXT}</p>

      <div role="tablist" aria-label="排名榜单" className="wx-sys-tabs">
        {PAIMING_TABS.map((t) => (
          <WxButton
            key={t.key}
            variant={tab === t.key ? "primary" : "normal"}
            className="wx-sys-tab"
            testId="paiming-tab"
            ariaLabel={t.label + "榜（" + summary.byTab[t.key] + " 人）"}
            onClick={() => pickTab(t.key)}
          >
            {t.label}（{summary.byTab[t.key]}）
          </WxButton>
        ))}
      </div>

      <p className="wx-sys-meta">
        {TAB_RULE[tab]} 族内成员 {summary.total} 人，本榜 {rows.length} 人。
      </p>

      {rows.length === 0 ? (
        <div data-testid="paiming-empty">
          <EmptyState text={TAB_EMPTY[tab]} />
        </div>
      ) : (
        <ScrollRegion className="wx-sys-scroll" testId="paiming-scroll">
          <table className="wx-sys-table">
            <thead>
              <tr>
                <th>名次</th>
                <th>姓名</th>
                <th>年龄</th>
                <th>辈分</th>
                <th>{TAB_COLUMN[tab]}</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row: PaimingRankRow) => (
                <tr key={row.id} data-testid="paiming-row">
                  <td>{row.rank}</td>
                  <td>
                    <button
                      type="button"
                      className="wx-sys-link"
                      data-testid="paiming-open-member"
                      onClick={() => openMemberDetail(ctx, row.id)}
                      title={"查看 " + row.name + " 的成员详情"}
                    >
                      {row.name}
                    </button>
                  </td>
                  <td>{row.age}</td>
                  <td>{row.tabId > 0 ? "第 " + row.tabId + " 辈" : "—"}</td>
                  <td>
                    <span className="wx-sys-grade" data-grade={row.grade ?? 0} title={row.grade ? "品阶 " + row.grade : undefined}>
                      {row.valueText}
                    </span>
                  </td>
                  <td>
                    <WxButton
                      className="wx-sys-inline-btn"
                      testId="paiming-info-open"
                      disabled={!paimingInfoSupported(tab)}
                      disabledReason={TAB_NO_INFO_REASON}
                      onClick={() => openInfo(row)}
                    >
                      说明
                    </WxButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}

      {infoText ? (
        <div className="wx-sys-modal" role="dialog" aria-label={infoText.title} data-testid="paiming-info">
          <div className="wx-sys-modal-body">
            <h3 className="wx-sys-modal-title">{infoText.title}</h3>
            <ul className="wx-sys-note-list">
              {infoText.lines.map((line, i) => (
                <li key={i} data-source={line.source}>
                  <span>{line.text}</span>
                </li>
              ))}
            </ul>
            <p className="wx-sys-modal-actions">
              <WxButton variant="primary" testId="paiming-info-close" onClick={closeInfo}>知道了</WxButton>
            </p>
          </div>
        </div>
      ) : null}

      <p className="wx-sys-meta">
        榜单只显示族内前 100 名，名次 1 为最高；同值时按成员编号先后排序。
      </p>
      <p className="wx-sys-meta">
        主数值列用六档品阶配色（1 最深～6 最亮），光标悬停可看到品阶数字。
      </p>
      <div className="wx-sys-toolbar">
        <WxButton onClick={() => { closeInfo(); ctx.close(); }}>关闭</WxButton>
      </div>
    </section>
  );
}

export default PaimingWindowView;
