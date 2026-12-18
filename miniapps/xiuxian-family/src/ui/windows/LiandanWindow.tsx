/** 炼丹窗（liandan.pool）：丹方选配与结算、十品丹师名录、入门与晋升入口。 */
import { useState } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { checkConst } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";
import { Card, DescList, EmptyState, ListItem, Notice, Section, StatGrid, StickyFooter, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import {
  MAX_PILL_SLOTS, alchemistTier, autoPickPills, beginLiandan, liandanCandidates, liandanRolePool, liandanSummary,
  liandanUpCandidates, pillEffectKey, promoteLiandan, settleLiandan, tierNeedText, togglePill,
  type PillInfo,
} from "../../core/liandan.js";

export interface WindowCtxLike {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/** 本窗所有操作都不掷随机（结算只聚合），rng 仅为统一 deps 签名。 */
function makeDeps() {
  return { config: defaultGameConfig, rng: createSeededRandom(20261213) };
}

function memberName(xing: unknown, ming: unknown): string {
  const s = (typeof xing === "string" ? xing : "") + (typeof ming === "string" ? ming : "");
  return s || "无名族人";
}

export function LiandanWindow({ ctx }: { ctx: WindowCtxLike }) {
  const { data } = ctx;
  const deps = makeDeps();
  const cfg = deps.config;
  const summary = liandanSummary(data, cfg);
  const state = summary.state;
  const [msg, setMsg] = useState("");
  const [isError, setIsError] = useState(false);
  const say = (text: string, bad = false) => {
    setMsg(text);
    setIsError(bad);
    toast(text, bad ? "error" : "success");
    playSfx(bad ? "error" : "levelup");
  };

  const doToggle = (pillId: number) => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = togglePill(data, cfg, pillId);
      text = res.text;
      ok = res.ok;
    });
    say(text, !ok);
  };

  const doSettle = () => {
    let text = "";
    ctx.mutate(() => {
      text = settleLiandan(data, deps).text;
    });
    say(text);
  };

  const doOptimal = () => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = autoPickPills(data, deps);
      text = res.text;
      ok = res.ok;
    });
    say(text, !ok);
  };

  const doBegin = (roleId: number) => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = beginLiandan(data, deps, roleId);
      text = res.text;
      ok = res.ok;
    });
    say(text, !ok);
  };

  const doPromote = (roleId: number, paid: boolean) => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = promoteLiandan(data, deps, roleId, { paid });
      text = res.text;
      ok = res.ok;
    });
    say(text, !ok);
  };

  const slotPills: Array<PillInfo | undefined> = Array.from({ length: MAX_PILL_SLOTS }, (_, i) => {
    const id = state.pos[i];
    return id === undefined ? undefined : summary.pills.find((p) => p.id === id);
  });
  const entrants = liandanCandidates(data);
  const upCandidates = liandanUpCandidates(data, cfg);
  const canOptimal = summary.pills.some((p) => pillEffectKey(p.type) !== null && p.add > 0 && p.cost <= state.danli);

  return (
    <div className="wx-stack" data-testid="liandan-window" aria-label="炼丹">
      <StatGrid
        columns={4}
        items={[
          { label: "丹力", value: String(state.danli) },
          { label: "丹方", value: summary.cost.count + "/" + MAX_PILL_SLOTS },
          { label: "丹力占用", value: String(summary.cost.cost) },
          { label: "在世丹师", value: liandanRolePool(data).length + " 人" },
        ]}
      />

      {msg ? <Notice tone={isError ? "error" : "success"}>{msg}</Notice> : null}

      <Section title="丹道入门" collapsible defaultOpen={false} summary={entrants.length === 0 ? "暂无可入丹道之人" : "可入门 " + entrants.length + " 人（点开选择）"}>
        {entrants.length === 0 ? (
          <EmptyState title="暂无可入丹道之人" description="需已觉醒印记、未入品、未在胎中。" />
        ) : (
          <div className="wx-eco-candidates">
            {entrants.map((r) => (
              <WxButton key={r.id} size="sm" variant="secondary" onClick={() => doBegin(r.id)}>{memberName(r.xing, r.ming)} 入门</WxButton>
            ))}
          </div>
        )}
      </Section>

      <Section title="丹道晋升" collapsible defaultOpen={false} summary={upCandidates.length === 0 ? "暂无满足境界条件的丹师可晋升" : "可晋升 " + upCandidates.length + " 人（点开选择）"}>
        {upCandidates.length === 0 ? (
          <EmptyState title="暂无满足境界条件的丹师可晋升" />
        ) : (
          <div className="wx-stack-sm">
            {upCandidates.map((r) => {
              const tier = alchemistTier(cfg, Number(r.liandan) || 0);
              const next = alchemistTier(cfg, (Number(r.liandan) || 0) + 1);
              const paidTier = alchemistTier(cfg, (Number(r.liandan) || 0) + 2);
              const paidNeed = tier?.need ?? null;
              const canPay = paidNeed !== null && paidTier !== undefined && checkConst(data, paidNeed);
              return (
                <div key={r.id} className="wx-eco-row">
                  <span className="wx-eco-row-main">
                    {memberName(r.xing, r.ming)}（{tier ? tier.name : "未入品"} → {next ? next.name : "已至顶"}）
                  </span>
                  <span className="wx-eco-row-actions">
                    <WxButton size="sm" variant="secondary" onClick={() => doPromote(r.id, false)}>免费晋一品</WxButton>
                    {paidNeed && paidTier ? (
                      <WxButton
                        size="sm"
                        disabled={!canPay}
                        disabledReason={!canPay ? "资源不足：" + tierNeedText(tier!) : undefined}
                        onClick={() => doPromote(r.id, true)}
                      >
                        奉 {tierNeedText(tier!)} 连晋两品（{paidTier.name}）
                      </WxButton>
                    ) : null}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <div className="wx-eco-cols">
        <Card title="丹方" tone="paper" extra="点选 / 再点撤下">
          {summary.pills.length === 0 ? (
            <EmptyState title="丹方表为空" description="暂无可选丹方。" />
          ) : (
            <div className="wx-eco-rows">
              {summary.pills.map((p) => {
                const chosen = state.pos.includes(p.id);
                return (
                  <ListItem
                    key={p.id}
                    selected={chosen}
                    title={p.grade + " 品「" + p.name + "」"}
                    subtitle={p.des}
                    meta={"丹力 " + p.cost}
                    onClick={() => doToggle(p.id)}
                  />
                );
              })}
            </div>
          )}
        </Card>

        <Card title="丹道槽位" tone="sunken" extra={summary.cost.count + "/" + MAX_PILL_SLOTS + " · 余 " + summary.slotsLeft}>
          <div className="wx-stack-sm">
            {slotPills.map((p, i) => (
              <div key={i} className="wx-eco-slot">
                <span className="wx-eco-slot-label">槽 {i + 1}</span>
                {p ? (
                  <>
                    <span>{p.grade} 品「{p.name}」（丹力 {p.cost}）</span>
                    <WxButton size="sm" variant="ghost" onClick={() => doToggle(p.id)}>撤下</WxButton>
                  </>
                ) : <span className="wx-muted">空</span>}
              </div>
            ))}
          </div>
          <div className="wx-stack-sm">
            <div className="wx-eco-section-label">已结算加成</div>
            <DescList
              dense
              items={[
                { label: "修炼", value: "+" + state.xlAdd + "%" },
                { label: "气血", value: "+" + state.hpAdd + "%" },
                { label: "攻击", value: "+" + state.attAdd + "%" },
                { label: "防御", value: "+" + state.defAdd + "%" },
                { label: "速度", value: "+" + state.spAdd + "%" },
              ]}
            />
            <p className="wx-muted">选好丹方后点「结算丹方」写入；修炼加成变化会重算全族在修月修。</p>
          </div>
        </Card>
      </div>

      <Section title="丹师名录（十品）" collapsible={false}>
        <div className="wx-eco-tags">
          {summary.tiers.map(({ tier, count }) => (
            <span key={tier.id} className="wx-eco-tag">
              {tier.name}：{count} 人 · 丹力 {tier.danli} · 出售成功 {tier.rate}%
            </span>
          ))}
        </div>
      </Section>

      <StickyFooter>
        <WxButton
          variant="secondary"
          testId="liandan-optimal"
          disabled={!canOptimal}
          disabledReason={!canOptimal ? "当前丹力不足以选入任何丹方" : undefined}
          onClick={doOptimal}
        >
          一键最优配置
        </WxButton>
        <WxButton variant="primary" onClick={doSettle}>结算丹方</WxButton>
      </StickyFooter>
    </div>
  );
}
