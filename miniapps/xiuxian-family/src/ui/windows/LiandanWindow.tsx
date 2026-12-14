/** 炼丹窗（liandan.pool）：丹方选配与结算、十品丹师名录、入门与晋升入口。 */
import { useState } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { checkConst } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";
import { iconForOpen } from "../assets/index.js";
import { EmptyState, Icon, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import {
  MAX_PILL_SLOTS, alchemistTier, beginLiandan, liandanCandidates, liandanRolePool, liandanSummary,
  liandanUpCandidates, promoteLiandan, settleLiandan, tierNeedText, togglePill,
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

  return (
    <div className="wx-eco-scroll" data-testid="liandan-window" style={{ padding: 12, maxWidth: 760 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <Icon art={iconForOpen(100004)} size={28} alt="炼丹" />
        <strong>炼丹</strong>
        <span>丹力 {state.danli}</span>
        <span>已用 {summary.cost.cost}</span>
        <span>丹方 {summary.cost.count}/{MAX_PILL_SLOTS}</span>
        <span>在世丹师 {liandanRolePool(data).length} 人（累计入门 {state.danNum}）</span>
        <WxButton variant="primary" onClick={doSettle}>结算丹方</WxButton>
        <WxButton onClick={() => ctx.close()}>关闭</WxButton>
      </div>
      {msg ? <p role="alert" aria-live="polite" className={"wx-eco-hint" + (isError ? " wx-eco-hint-error" : "")}>{msg}</p> : null}

      <div style={{ display: "flex", gap: 16, marginTop: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 300px", maxHeight: 320, overflowY: "auto", border: "1px solid #ddd", padding: 6 }}>
          <div style={{ fontWeight: "bold", marginBottom: 4 }}>丹方（点选 / 再点撤下）</div>
          {summary.pills.length === 0 ? <EmptyState text="丹方表为空，无法选丹。" /> : summary.pills.map((p) => {
            const chosen = state.pos.includes(p.id);
            return (
              <button
                key={p.id}
                onClick={() => doToggle(p.id)}
                style={{ display: "block", width: "100%", minHeight: 44, textAlign: "left", marginBottom: 2, fontWeight: chosen ? "bold" : "normal" }}
                title={p.des}
              >
                {chosen ? "✔ " : ""}{p.grade} 品「{p.name}」· 丹力 {p.cost} · {p.des}
              </button>
            );
          })}
        </div>

        <div style={{ flex: "1 1 280px" }}>
          <div style={{ fontWeight: "bold" }}>丹道槽位（{summary.cost.count}/{MAX_PILL_SLOTS}，余 {summary.slotsLeft}）</div>
          {slotPills.map((p, i) => (
            <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 2 }}>
              <span style={{ width: 54 }}>槽 {i + 1}</span>
              {p ? (
                <>
                  <span>{p.grade} 品「{p.name}」（丹力 {p.cost}）</span>
                  <WxButton onClick={() => doToggle(p.id)}>撤下</WxButton>
                </>
              ) : <span style={{ color: "#888" }}>空</span>}
            </div>
          ))}
          <div style={{ marginTop: 8 }}>
            <div style={{ fontWeight: "bold" }}>已结算加成</div>
            <div>修炼 +{state.xlAdd}% · 气血 +{state.hpAdd}% · 攻击 +{state.attAdd}% · 防御 +{state.defAdd}% · 速度 +{state.spAdd}%</div>
            <div style={{ color: "#555", fontSize: 12 }}>选好丹方后点「结算丹方」写入；修炼加成变化会重算全族在修月修。</div>
          </div>
        </div>
      </div>

      <div style={{ marginTop: 12 }}>
        <div style={{ fontWeight: "bold" }}>丹师名录（十品）</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {summary.tiers.map(({ tier, count }) => (
            <span key={tier.id} style={{ border: "1px solid #ddd", padding: "2px 6px", fontSize: 12 }}>
              {tier.name}：{count} 人 · 丹力 {tier.danli} · 出售成功 {tier.rate}%
            </span>
          ))}
        </div>
      </div>

      <div style={{ marginTop: 12 }}>
        <div style={{ fontWeight: "bold" }}>丹道入门</div>
        {entrants.length === 0 ? <EmptyState text="暂无可入丹道之人（需已觉醒印记、未入品、未在胎中）。" /> : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {entrants.map((r) => (
              <span key={r.id}>
                <WxButton onClick={() => doBegin(r.id)}>{memberName(r.xing, r.ming)} 入门</WxButton>
              </span>
            ))}
          </div>
        )}
      </div>

      <div style={{ marginTop: 12 }}>
        <div style={{ fontWeight: "bold" }}>丹道晋升</div>
        {upCandidates.length === 0 ? <EmptyState text="暂无满足境界条件的丹师可晋升。" /> : (
          <div>
            {upCandidates.map((r) => {
              const tier = alchemistTier(cfg, Number(r.liandan) || 0);
              const next = alchemistTier(cfg, (Number(r.liandan) || 0) + 1);
              const paidTier = alchemistTier(cfg, (Number(r.liandan) || 0) + 2);
              const paidNeed = tier?.need ?? null;
              const canPay = paidNeed !== null && paidTier !== undefined && checkConst(data, paidNeed);
              return (
                <div key={r.id} style={{ marginBottom: 4 }}>
                  <span>{memberName(r.xing, r.ming)}（{tier ? tier.name : "未入品"} → {next ? next.name : "已至顶"}）</span>{" "}
                  <WxButton onClick={() => doPromote(r.id, false)}>免费晋一品</WxButton>{" "}
                  {paidNeed && paidTier ? (
                    <WxButton disabled={!canPay} disabledReason={!canPay ? "资源不足：" + tierNeedText(tier!) : undefined} onClick={() => doPromote(r.id, true)}>
                      奉 {tierNeedText(tier!)} 连晋两品（{paidTier.name}）
                    </WxButton>
                  ) : null}
                  {paidNeed && paidTier && !canPay ? <span style={{ color: "#b00020", fontSize: 12 }}> 资源不足</span> : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
