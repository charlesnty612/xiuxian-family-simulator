import { useState } from "react";
import type { ReactElement } from "react";
import type { SaveData } from "../../core/types.js";
import type { SettlementDeps } from "../../core/settlement.js";
import {
  WUBI_MAX_PAIRS, WUBI_PAIR_SCHEDULE_TEXT, WUBI_WIN_POINTS, WUBI_LOSE_POINTS,
  cancelWubiPair, finishWubiBattle, isWubiUnlocked, listWubiPairs, listWubiRank,
  listWubiTitles, wubiBattlePlan, wubiUnlockText,
  type WubiMemberView, type WubiPair,
} from "../../core/wubi.js";
import { openZhandou } from "./battleContract.js";

/** 契约 §3 窗口上下文（照抄进本文件，不从 shell 导入）。 */
export interface WubiWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

interface Hint {
  text: string;
  error: boolean;
}

const ROW_STYLE = { borderTop: "1px solid #e3dcef", padding: "3px 6px" } as const;

function MemberCard(props: { label: string; member: WubiMemberView }): ReactElement {
  const { label, member } = props;
  return (
    <div style={{ border: "1px solid #cbb", borderRadius: 8, padding: 8, minWidth: 220 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
        <strong>{member.name}</strong>
        <span style={{ color: "#6a4" }}>{label}</span>
        {!member.alive ? <span style={{ color: "#b00020" }}>已故</span> : null}
      </div>
      <div>境界：{member.realmName}（{member.jinjie} 境） · {member.age} 岁 · 天资 {member.tianz}</div>
      <div>四维：攻 {member.att} · 命 {member.hp} · 防 {member.def} · 速 {member.speed}</div>
      <div>
        积分 {member.wbjf} · 称号 {member.titleName || "无"} · 族榜 {member.rank > 0 ? "第 " + member.rank + " 名" : "未上榜"}
      </div>
      {!member.rowMissing && !member.alive ? (
        <div style={{ color: "#9a5b3c" }}>该成员已故，但仍可完成这场已排定的武比（原作不拦）。</div>
      ) : null}
      {member.rowMissing ? <div style={{ color: "#b00020" }}>该成员数据缺失，无法出战。</div> : null}
    </div>
  );
}

/**
 * 武比窗（对外组，id wubi.panel）：
 * - 上半：当前对阵（≤3 组，每对「守擂(敌方) / 出战(我方)」1v1），按钮开战 / 解除配对；
 * - 下半：族榜（按积分降序）与称号段位表（族中持有段位高亮）。
 * 所有写盘包在 ctx.mutate；开战走 openZhandou(battle.zhandou)，结果在 onFinish 闭包里落盘。
 * 纯 Node 下 renderToString 不抛错：无 useEffect、无墙钟、无 DOM API。
 */
export function WubiWindowView(props: { ctx: WubiWindowCtx; deps: SettlementDeps }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const [hint, setHint] = useState<Hint>({ text: "", error: false });

  const unlocked = isWubiUnlocked(data);
  const pairs = listWubiPairs(data, deps);
  const rank = listWubiRank(data, deps);
  const titles = listWubiTitles(data, deps);
  const unlockHint = wubiUnlockText(deps.config);

  const doCancel = (pair: WubiPair): void => {
    setHint({ text: "", error: false });
    let msg = "";
    ctx.mutate(() => {
      const res = cancelWubiPair(data, pair);
      msg = res.text;
    });
    setHint({ text: msg, error: !msg.startsWith("已解除") });
    ctx.refresh();
  };

  const startBattle = (pair: WubiPair): void => {
    const built = wubiBattlePlan(data, deps, pair);
    if (!built.ok) {
      setHint({ text: built.reason, error: true });
      return;
    }
    const plan = built.plan;
    openZhandou(ctx, {
      kind: "wubi",
      title: plan.title,
      subtitle: plan.subtitle,
      roleIds: plan.roleIds,
      enemies: plan.enemies,
      wubi: true,
      onFinish: (finish) => {
        let text = "";
        let ok = false;
        ctx.mutate(() => {
          const res = finishWubiBattle(data, deps, plan.pair, finish.win);
          text = res.text;
          ok = res.ok;
        });
        setHint({ text, error: !ok });
        ctx.refresh();
      },
    });
  };

  return (
    <section aria-label="武比" data-testid="wubi-panel">
      <h2>武比</h2>
      <p>
        族人两两相较，胜者更快累积武比积分并换来称号（称号按积分段给四维百分比与修为加成）。
        每次配对固定「守擂者」与「出战者」两人，一对一；双方同食丹药，不吃符箓。
      </p>
      {unlocked ? (
        <p>已解锁：每年 6 月 1 日、12 月 1 日补充配对，最多同时存在 {WUBI_MAX_PAIRS} 组。</p>
      ) : (
        <p role="note" style={{ color: "#9a5b3c" }}>
          武比尚未解锁：{unlockHint}。配对与族榜可以先看，解锁后才能发起对战。
        </p>
      )}

      {hint.text ? (
        <p role="alert" aria-live="polite" style={{ color: hint.error ? "#b00020" : "#1b5e20", border: "1px solid #d8c", borderRadius: 6, padding: "6px 10px" }}>
          {hint.text}
        </p>
      ) : null}

      <h3>当前对阵（{pairs.length} / {WUBI_MAX_PAIRS}）</h3>
      {pairs.length === 0 ? (
        <p>
          本届暂无对阵。{WUBI_PAIR_SCHEDULE_TEXT}；不足 {WUBI_MAX_PAIRS} 组时会自动补齐。
          {unlocked ? "" : "（" + unlockHint + "）"}
        </p>
      ) : (
        pairs.map((v) => (
          <article key={v.index} data-testid="wubi-pair" style={{ border: "1px solid #cbb", borderRadius: 10, padding: 10, marginTop: 8 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
              <strong>第 {v.index + 1} 组</strong>
              <span>出战：{v.fighter.name} · 守擂：{v.opponent.name}</span>
              <span>胜 +{WUBI_WIN_POINTS} / 负 +{WUBI_LOSE_POINTS} 积分</span>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
              <MemberCard label="守擂（敌方）" member={v.opponent} />
              <MemberCard label="出战（我方）" member={v.fighter} />
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              <button
                type="button"
                onClick={() => startBattle(v.pair)}
                disabled={!v.canFight}
                title={v.canFight ? undefined : v.disabledReason}
              >
                开始武比
              </button>
              <button type="button" onClick={() => doCancel(v.pair)}>解除配对</button>
              {!v.canFight ? <span style={{ color: "#9a5b3c" }}>无法开战：{v.disabledReason}</span> : null}
            </div>
          </article>
        ))
      )}

      {pairs.length > 0 && pairs.length < WUBI_MAX_PAIRS ? (
        <p>
          还可再排 {WUBI_MAX_PAIRS - pairs.length} 组；{WUBI_PAIR_SCHEDULE_TEXT}。
        </p>
      ) : null}

      <h3>族榜</h3>
      {rank.length === 0 ? (
        <p>族榜尚无记录；完成一场武比后，参赛双方会按积分上榜。</p>
      ) : (
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr>
              <th align="left" style={ROW_STYLE}>名次</th>
              <th align="left" style={ROW_STYLE}>姓名</th>
              <th align="left" style={ROW_STYLE}>年龄</th>
              <th align="left" style={ROW_STYLE}>积分</th>
              <th align="left" style={ROW_STYLE}>称号</th>
            </tr>
          </thead>
          <tbody>
            {rank.map((r) => (
              <tr key={r.roleId} data-testid="wubi-rank-row">
                <td style={ROW_STYLE}>{r.position}</td>
                <td style={ROW_STYLE}>{r.name}{r.alive ? "" : "（已故）"}</td>
                <td style={ROW_STYLE}>{r.age}</td>
                <td style={ROW_STYLE}>{r.wbjf}</td>
                <td style={ROW_STYLE}>
                  {r.titleName ? (
                    <span style={{ background: "#f3e9c8", border: "1px solid #d8c27a", borderRadius: 6, padding: "1px 6px" }}>
                      {r.titleName}（{r.titleGrade} 品）
                    </span>
                  ) : "无称号"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3>称号段位</h3>
      <p>积分落在哪一段就取得哪一段称号；族中当前持有的段位高亮显示。</p>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead>
          <tr>
            <th align="left" style={ROW_STYLE}>称号</th>
            <th align="left" style={ROW_STYLE}>积分区间</th>
            <th align="left" style={ROW_STYLE}>四维加成</th>
            <th align="left" style={ROW_STYLE}>修为加成</th>
          </tr>
        </thead>
        <tbody>
          {titles.map((t) => (
            <tr
              key={t.id}
              data-testid={t.held ? "wubi-title-held" : "wubi-title-row"}
              style={t.held ? { background: "#f3e9c8" } : undefined}
            >
              <td style={ROW_STYLE}>{t.name}{t.held ? "（族中持有）" : ""}</td>
              <td style={ROW_STYLE}>{t.points1} - {t.points2 >= 9999999 ? "以上" : t.points2}</td>
              <td style={ROW_STYLE}>
                {t.attadd === t.hpadd && t.hpadd === t.defadd && t.defadd === t.speedadd
                  ? "+" + t.attadd + "%"
                  : "攻 +" + t.attadd + "% · 命 +" + t.hpadd + "% · 防 +" + t.defadd + "% · 速 +" + t.speedadd + "%"}
              </td>
              <td style={ROW_STYLE}>+{t.expadd}%</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p style={{ marginTop: 10 }}>
        配对节奏：{WUBI_PAIR_SCHEDULE_TEXT}。
        <button type="button" onClick={() => ctx.close()} style={{ marginLeft: 8 }}>关闭</button>
      </p>
    </section>
  );
}

export default WubiWindowView;
