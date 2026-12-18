/** 制符窗（zhifu.pool）：符箓选配与结算、十品分布、入门/晋升入口。 */
import { useState } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { Card, DescList, EmptyState, ListItem, Notice, Section, StatGrid, StickyFooter, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import {
  TALLY_EFFECT_KEY, ZHIFU_SLOT_MAX, autoPickTally, canPayZhifuUp, ensureZhifu, grantZhifu, settleTally, tallyCost,
  tallyOrdered, tallyRow, toggleTally, upZhifu, zhifuCandidates, zhifuRoleGroups, zhifuTier, zhifuTiers, zhifuUpCandidates,
} from "../../core/zhifu.js";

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

function numRow(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function nameOf(r: { xing: unknown; ming: unknown }): string {
  const s = (typeof r.xing === "string" ? r.xing : "") + (typeof r.ming === "string" ? r.ming : "");
  return s || "无名族人";
}

export function ZhifuWindow({ ctx }: { ctx: WindowCtxLike }) {
  const { data } = ctx;
  const deps = makeDeps();
  const state = ensureZhifu(data);
  const [msg, setMsg] = useState("");
  const [isError, setIsError] = useState(false);
  const say = (text: string, bad = false) => {
    setMsg(text);
    setIsError(bad);
    toast(text, bad ? "error" : "success");
    playSfx(bad ? "error" : "levelup");
  };

  const unlocked = ((data.base.openIcon ?? []) as unknown[]).some((v) => Number(v) === 100006);
  const ordered = tallyOrdered(data, deps);
  const tiers = zhifuTiers(deps);
  const groups = zhifuRoleGroups(data);
  const entrants = zhifuCandidates(data);
  const uppers = zhifuUpCandidates(data, deps);
  const canOptimal = ordered.some((r) => TALLY_EFFECT_KEY[numRow(r.type)] !== undefined && numRow(r.add) > 0 && numRow(r.need_fuli) <= state.fuli);
  const slots: Array<{ id: number; name: string } | undefined> = Array.from({ length: ZHIFU_SLOT_MAX }, (_, i) => {
    const id = state.pos[i];
    if (id === undefined) return undefined;
    const row = tallyRow(deps, id);
    return row ? { id: numRow(row.id), name: row.name } : undefined;
  });

  const doToggle = (tallyId: number) => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = toggleTally(data, deps, tallyId);
      ok = res.ok;
      text = res.ok ? "符箓已调整。" : (res.reason ?? "无法调整符箓。");
    });
    say(text, !ok);
  };

  const doSettle = () => {
    let text = "";
    ctx.mutate(() => {
      const r = settleTally(data, deps);
      text = "已结算 " + r.count + " 道符箓（符力 " + r.cost + "）：对敌削弱 生命 -" + r.hpDes + "%、攻击 -" + r.attDes + "%、防御 -" + r.defDes + "%、速度 -" + r.spDes + "%。";
    });
    say(text);
  };

  const doOptimal = () => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = autoPickTally(data, deps);
      text = res.text;
      ok = res.ok;
    });
    say(text, !ok);
  };

  const doBegin = (roleId: number) => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = grantZhifu(data, deps, roleId);
      ok = res.ok;
      text = res.ok ? "已入符道。" : (res.reason ?? "无法入符道。");
    });
    say(text, !ok);
  };

  const doUp = (roleId: number, paid: boolean) => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = upZhifu(data, deps, roleId, { paid });
      ok = res.ok;
      text = res.ok ? "符道精进成功。" : (res.reason ?? "无法精进。");
    });
    say(text, !ok);
  };

  return (
    <div className="wx-stack" data-testid="zhifu-window" aria-label="制符">
      <StatGrid
        columns={4}
        items={[
          { label: "符力", value: String(state.fuli) },
          { label: "符箓", value: state.pos.length + "/" + ZHIFU_SLOT_MAX },
          { label: "符力占用", value: String(tallyCost(data, deps)) },
          { label: "累计入门", value: String(state.fuNum) },
        ]}
      />

      {!unlocked ? <Notice tone="warn">制符尚未解锁：需先开启功能 100006（图腾/月数达标后自动解锁）。窗口可查看，入门与晋升仍可操作。</Notice> : null}
      {msg ? <Notice tone={isError ? "error" : "success"}>{msg}</Notice> : null}

      <Section title="符道入门" collapsible defaultOpen={false} summary={entrants.length === 0 ? "暂无可入符道之人" : "可入门 " + entrants.length + " 人（点开选择）"}>
        {entrants.length === 0 ? (
          <EmptyState title="暂无可入符道之人" description="需已觉醒印记、未入品、未在胎中。" />
        ) : (
          <div className="wx-eco-candidates">
            {entrants.map((r) => (
              <WxButton key={r.id} size="sm" variant="secondary" onClick={() => doBegin(r.id)}>{nameOf(r)} 入门</WxButton>
            ))}
          </div>
        )}
      </Section>

      <Section title="符道晋升" collapsible defaultOpen={false} summary={uppers.length === 0 ? "暂无满足境界条件的符师可晋升" : "可晋升 " + uppers.length + " 人（点开选择）"}>
        {uppers.length === 0 ? (
          <EmptyState title="暂无满足境界条件的符师可晋升" />
        ) : (
          <div className="wx-stack-sm">
            {uppers.map((r) => {
              const level = numRow(r.zhifu);
              const cur = zhifuTier(deps, level);
              const next = zhifuTier(deps, level + 1);
              const canPay = canPayZhifuUp(data, deps, level);
              return (
                <div key={r.id} className="wx-eco-row">
                  <span className="wx-eco-row-main">
                    {nameOf(r)}（{cur ? cur.name : level + " 品符箓师"} → {next ? next.name : "已至顶"}）
                  </span>
                  <span className="wx-eco-row-actions">
                    <WxButton size="sm" variant="secondary" onClick={() => doUp(r.id, false)}>免费晋升</WxButton>
                    <WxButton
                      size="sm"
                      disabled={!canPay}
                      disabledReason={!canPay ? "资源不足，无法付费晋升" : undefined}
                      onClick={() => doUp(r.id, true)}
                    >
                      付费晋升
                    </WxButton>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Section>

      <div className="wx-eco-cols">
        <Card title="符箓" tone="paper" extra="点选 / 再点撤下">
          {ordered.length === 0 ? (
            <EmptyState title="符箓表为空" description="暂无可选符箓。" />
          ) : (
            <div className="wx-eco-rows">
              {ordered.map((r) => {
                const id = numRow(r.id);
                const chosen = state.pos.includes(id);
                return (
                  <ListItem
                    key={id}
                    selected={chosen}
                    title={r.name}
                    subtitle={r.des}
                    meta={"符力 " + numRow(r.need_fuli) + " · 削弱 " + numRow(r.add) + "%"}
                    onClick={() => doToggle(id)}
                  />
                );
              })}
            </div>
          )}
        </Card>

        <Card title="符阵（六槽）" tone="sunken" extra={state.pos.length + "/" + ZHIFU_SLOT_MAX}>
          <div className="wx-stack-sm">
            {slots.map((s, i) => (
              <div key={i} className="wx-eco-slot">
                <span className="wx-eco-slot-label">槽 {i + 1}</span>
                {s ? (
                  <>
                    <span>{s.name}</span>
                    <WxButton size="sm" variant="ghost" onClick={() => doToggle(s.id)}>撤下</WxButton>
                  </>
                ) : <span className="wx-muted">空</span>}
              </div>
            ))}
          </div>
          <div className="wx-stack-sm">
            <div className="wx-eco-section-label">对敌削弱（已结算）</div>
            <DescList
              dense
              items={[
                { label: "生命", value: "-" + state.hpDes + "%" },
                { label: "攻击", value: "-" + state.attDes + "%" },
                { label: "防御", value: "-" + state.defDes + "%" },
                { label: "速度", value: "-" + state.spDes + "%" },
              ]}
            />
            <p className="wx-muted">选好符箓后点「结算符箓」写入；削弱在战斗时对敌生效。</p>
          </div>
        </Card>
      </div>

      <Section title="符师分布（十品）" collapsible={false}>
        <div className="wx-eco-tags">
          {tiers.map((t) => {
            const n = (groups.get(numRow(t.id)) ?? []).length;
            return (
              <span key={numRow(t.id)} className="wx-eco-tag">
                {t.name}：{n} 人 · 符力 {numRow(t.fuli)} · 出售成功 {numRow(t.rate)}%
              </span>
            );
          })}
        </div>
      </Section>

      <StickyFooter>
        <WxButton
          variant="secondary"
          testId="zhifu-optimal"
          disabled={!canOptimal}
          disabledReason={!canOptimal ? "当前符力不足以运转任何符箓" : undefined}
          onClick={doOptimal}
        >
          一键最优配置
        </WxButton>
        <WxButton variant="primary" onClick={doSettle}>结算符箓</WxButton>
      </StickyFooter>
    </div>
  );
}
