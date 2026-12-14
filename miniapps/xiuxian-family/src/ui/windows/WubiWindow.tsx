/**
 * 武比窗（对外组，id wubi.panel）。
 *
 * 原文依据（WWubi1.refreshRoleInfo / refreshRankInfo / endEven）：
 * - 上半：当前对阵（≤3 组，每对「守擂(敌方) / 出战(我方)」1v1），按钮开战 / 解除配对；
 * - 下半：族榜（按积分降序）与称号段位表（族中持有段位高亮）。
 * - 开战 `xxOpenWsj(WZhandou,{enemy:[o[0]],role:[o[1]],type:3,fun})`：**玩家不选人**，固定守擂/出战，
 *   type=3 即敌方也吃丹药、不吃符箓。
 * - 历史赛季：**原作没有** —— `wubiInfo` 只有 `rank/role/wubirole` 三个字段（XXSJMotherm 默认值），
 *   `endEven` 只就地重排 rank；无赛季字段、无归档入口（见回传 §6.2 表，登记不补）。
 *
 * 所有写盘包在 ctx.mutate；开战走 openZhandou(battle.zhandou)，结果在 onFinish 闭包里落盘。
 * P3：按钮文案与战斗窗契约一致（发起前播 click），保留既有 data-testid；
 * 纯 Node 下 renderToString 不抛错：无 useEffect、无墙钟、无 DOM API。
 */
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
import { iconForOpen } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import { EmptyState, Icon, ScrollRegion, Tag, WxButton } from "../components/index.js";
import { toast } from "../feedback/index.js";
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

function MemberCard(props: { label: string; member: WubiMemberView }): ReactElement {
  const { label, member } = props;
  return (
    <div className="wx-sys-duel-card" data-side={label}>
      <div className="wx-sys-duel-head">
        <strong>{member.name}</strong>
        <Tag tone="gold">{label}</Tag>
        {!member.alive ? <Tag tone="muted">已故</Tag> : null}
      </div>
      <div className="wx-sys-meta">境界：{member.realmName}（{member.jinjie} 境） · {member.age} 岁 · 天资 {member.tianz}</div>
      <div className="wx-sys-meta">四维：攻 {member.att} · 命 {member.hp} · 防 {member.def} · 速 {member.speed}</div>
      <div className="wx-sys-meta">
        积分 {member.wbjf} · 称号 {member.titleName || "无"} · 族榜 {member.rank > 0 ? "第 " + member.rank + " 名" : "未上榜"}
      </div>
      {!member.rowMissing && !member.alive ? (
        <div className="wx-sys-warn">该成员已故，但仍可完成这场已排定的武比。</div>
      ) : null}
      {member.rowMissing ? <div className="wx-sys-warn">该成员数据缺失，无法出战。</div> : null}
    </div>
  );
}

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
    playSfx("click");
    let msg = "";
    ctx.mutate(() => {
      const res = cancelWubiPair(data, pair);
      msg = res.text;
    });
    setHint({ text: msg, error: !msg.startsWith("已解除") });
    toast(msg, msg.startsWith("已解除") ? "success" : "error");
    playSfx(msg.startsWith("已解除") ? "cancel" : "error");
    ctx.refresh();
  };

  const startBattle = (pair: WubiPair): void => {
    const built = wubiBattlePlan(data, deps, pair);
    if (!built.ok) {
      setHint({ text: built.reason, error: true });
      playSfx("error");
      return;
    }
    playSfx("click");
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
        toast(text, ok ? "success" : "error");
        playSfx(ok ? "battle_win" : "battle_lose");
        ctx.refresh();
      },
    });
  };

  return (
    <section aria-label="武比" data-testid="wubi-panel" className="wx-sys-window">
      <h2 className="wx-sys-title">
        <Icon art={iconForOpen(100015)} size={26} className="wx-sys-title-icon" />
        武比
      </h2>
      <p className="wx-sys-meta">
        族人两两相较，胜者更快累积武比积分并换来称号（称号按积分段给四维百分比与修为加成）。
        每次配对固定「守擂者」与「出战者」两人，一对一；双方同食丹药，不吃符箓。
      </p>
      {unlocked ? (
        <p className="wx-sys-meta">已解锁：每年 6 月 1 日、12 月 1 日补充配对，最多同时存在 {WUBI_MAX_PAIRS} 组。</p>
      ) : (
        <p className="wx-sys-warn" role="note">
          武比尚未解锁：{unlockHint}。配对与族榜可以先看，解锁后才能发起对战。
        </p>
      )}

      {hint.text ? (
        <p className={hint.error ? "wx-sys-warn" : "wx-sys-ok"} role="alert" data-testid="wubi-hint">{hint.text}</p>
      ) : null}

      <h3 className="wx-sys-subtitle">当前对阵（{pairs.length} / {WUBI_MAX_PAIRS}）</h3>
      {pairs.length === 0 ? (
        <EmptyState
          text={"本届暂无对阵。" + WUBI_PAIR_SCHEDULE_TEXT + "；不足 " + WUBI_MAX_PAIRS + " 组时会自动补齐。" + (unlocked ? "" : "（" + unlockHint + "）")}
        />
      ) : (
        <ScrollRegion className="wx-sys-scroll" testId="wubi-pair-scroll">
          {pairs.map((v) => (
            <article key={v.index} className="wx-sys-duel" data-testid="wubi-pair">
              <div className="wx-sys-row-head">
                <strong>第 {v.index + 1} 组</strong>
                <Tag>出战：{v.fighter.name}</Tag>
                <Tag tone="gold">守擂：{v.opponent.name}</Tag>
                <Tag tone="jade">胜 +{WUBI_WIN_POINTS} / 负 +{WUBI_LOSE_POINTS} 积分</Tag>
              </div>
              <div className="wx-sys-duel-grid">
                <MemberCard label="守擂（敌方）" member={v.opponent} />
                <MemberCard label="出战（我方）" member={v.fighter} />
              </div>
              <div className="wx-sys-row-actions">
                <WxButton
                  variant="primary"
                  testId="wubi-start-battle"
                  disabled={!v.canFight}
                  disabledReason={v.canFight ? undefined : v.disabledReason}
                  onClick={() => startBattle(v.pair)}
                >
                  开始武比
                </WxButton>
                <WxButton testId="wubi-cancel-pair" onClick={() => doCancel(v.pair)}>解除配对</WxButton>
                {!v.canFight ? <span className="wx-sys-warn">无法开战：{v.disabledReason}</span> : null}
              </div>
            </article>
          ))}
        </ScrollRegion>
      )}

      {pairs.length > 0 && pairs.length < WUBI_MAX_PAIRS ? (
        <p className="wx-sys-meta">还可再排 {WUBI_MAX_PAIRS - pairs.length} 组；{WUBI_PAIR_SCHEDULE_TEXT}。</p>
      ) : null}

      <h3 className="wx-sys-subtitle">族榜</h3>
      {rank.length === 0 ? (
        <EmptyState text="族榜尚无记录；完成一场武比后，参赛双方会按积分上榜。" />
      ) : (
        <ScrollRegion className="wx-sys-scroll" testId="wubi-rank-scroll">
          <table className="wx-sys-table">
            <thead>
              <tr>
                <th>名次</th>
                <th>姓名</th>
                <th>年龄</th>
                <th>积分</th>
                <th>称号</th>
              </tr>
            </thead>
            <tbody>
              {rank.map((r) => (
                <tr key={r.roleId} data-testid="wubi-rank-row">
                  <td>{r.position}</td>
                  <td>{r.name}{r.alive ? "" : "（已故）"}</td>
                  <td>{r.age}</td>
                  <td>{r.wbjf}</td>
                  <td>
                    {r.titleName ? <Tag tone="gold">{r.titleName}（{r.titleGrade} 品）</Tag> : "无称号"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}

      <h3 className="wx-sys-subtitle">称号段位</h3>
      <p className="wx-sys-meta">积分落在哪一段就取得哪一段称号；族中当前持有的段位高亮显示。</p>
      <ScrollRegion className="wx-sys-scroll" testId="wubi-title-scroll">
        <table className="wx-sys-table">
          <thead>
            <tr>
              <th>称号</th>
              <th>积分区间</th>
              <th>四维加成</th>
              <th>修为加成</th>
            </tr>
          </thead>
          <tbody>
            {titles.map((t) => (
              <tr
                key={t.id}
                data-testid={t.held ? "wubi-title-held" : "wubi-title-row"}
                className={t.held ? "wx-sys-row-focus" : undefined}
              >
                <td>{t.name}{t.held ? "（族中持有）" : ""}</td>
                <td>{t.points1} - {t.points2 >= 9999999 ? "以上" : t.points2}</td>
                <td>
                  {t.attadd === t.hpadd && t.hpadd === t.defadd && t.defadd === t.speedadd
                    ? "+" + t.attadd + "%"
                    : "攻 +" + t.attadd + "% · 命 +" + t.hpadd + "% · 防 +" + t.defadd + "% · 速 +" + t.speedadd + "%"}
                </td>
                <td>+{t.expadd}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>

      <div className="wx-sys-toolbar">
        <span className="wx-sys-meta">配对节奏：{WUBI_PAIR_SCHEDULE_TEXT}。</span>
        <WxButton onClick={() => ctx.close()}>关闭</WxButton>
      </div>
    </section>
  );
}

export default WubiWindowView;
