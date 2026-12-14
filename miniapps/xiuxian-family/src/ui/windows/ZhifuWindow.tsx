/** 制符窗（zhifu.pool）：符箓选配与结算、十品分布、入门/晋升入口。 */
import { useState } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { iconForOpen } from "../assets/index.js";
import { EmptyState, Icon, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import {
  ZHIFU_SLOT_MAX, canPayZhifuUp, ensureZhifu, grantZhifu, settleTally, tallyOrdered, tallyRow,
  toggleTally, upZhifu, zhifuCandidates, zhifuRoleGroups, zhifuTier, zhifuTiers, zhifuUpCandidates,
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
  const slots: Array<{ id: number; name: string } | undefined> = Array.from({ length: ZHIFU_SLOT_MAX }, (_, i) => {
    const id = state.pos[i];
    if (id === undefined) return undefined;
    const row = tallyRow(deps, id);
    return row ? { id: numRow(row.id), name: row.name } : undefined;
  });

  function numRow(v: unknown): number {
    return typeof v === "number" && Number.isFinite(v) ? v : 0;
  }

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
    <div className="wx-eco-scroll" data-testid="zhifu-window" style={{ padding: 12, maxWidth: 760 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <Icon art={iconForOpen(100006)} size={28} alt="制符" />
        <strong>制符</strong>
        <span>符力 {state.fuli}</span>
        <span>已用 {ordered.filter((r) => state.pos.includes(numRow(r.id))).reduce((s, r) => s + numRow(r.need_fuli), 0)}</span>
        <span>符箓 {state.pos.length}/{ZHIFU_SLOT_MAX}</span>
        <span>累计入门 {state.fuNum}</span>
        <WxButton variant="primary" onClick={doSettle}>结算符箓</WxButton>
        <WxButton onClick={() => ctx.close()}>关闭</WxButton>
      </div>
      {!unlocked ? <p style={{ color: "#b26a00", margin: "6px 0" }}>制符尚未解锁：需先开启功能 100006（图腾/月数达标后自动解锁）。窗口可查看，入门与晋升仍可操作。</p> : null}
      {msg ? <p role="alert" aria-live="polite" className={"wx-eco-hint" + (isError ? " wx-eco-hint-error" : "")}>{msg}</p> : null}

      <div style={{ display: "flex", gap: 16, marginTop: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 300px", maxHeight: 320, overflowY: "auto", border: "1px solid #ddd", padding: 6 }}>
          <div style={{ fontWeight: "bold", marginBottom: 4 }}>符箓（点选 / 再点撤下）</div>
          {ordered.length === 0 ? <EmptyState text="符箓表为空，无法选符。" /> : ordered.map((r) => {
            const id = numRow(r.id);
            const chosen = state.pos.includes(id);
            return (
              <button
                key={id}
                onClick={() => doToggle(id)}
                style={{ display: "block", width: "100%", minHeight: 44, textAlign: "left", marginBottom: 2, fontWeight: chosen ? "bold" : "normal" }}
                title={r.des}
              >
                {chosen ? "✔ " : ""}{r.name} · 符力 {numRow(r.need_fuli)} · 削弱 {numRow(r.add)}% · {r.des}
              </button>
            );
          })}
        </div>

        <div style={{ flex: "1 1 280px" }}>
          <div style={{ fontWeight: "bold" }}>符阵（六槽）{state.pos.length}/{ZHIFU_SLOT_MAX}</div>
          {slots.map((s, i) => (
            <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 2 }}>
              <span style={{ width: 54 }}>槽 {i + 1}</span>
              {s ? (
                <>
                  <span>{s.name}</span>
                  <WxButton onClick={() => doToggle(s.id)}>撤下</WxButton>
                </>
              ) : <span style={{ color: "#888" }}>空</span>}
            </div>
          ))}
          <div style={{ marginTop: 8 }}>
            <div style={{ fontWeight: "bold" }}>对敌削弱（已结算）</div>
            <div>生命 -{state.hpDes}% · 攻击 -{state.attDes}% · 防御 -{state.defDes}% · 速度 -{state.spDes}%</div>
            <div style={{ color: "#555", fontSize: 12 }}>选好符箓后点「结算符箓」写入；削弱在战斗时对敌生效。</div>
          </div>
        </div>
      </div>

      <div style={{ marginTop: 12 }}>
        <div style={{ fontWeight: "bold" }}>符师分布（十品）</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {tiers.map((t) => {
            const n = (groups.get(numRow(t.id)) ?? []).length;
            return (
              <span key={numRow(t.id)} style={{ border: "1px solid #ddd", padding: "2px 6px", fontSize: 12 }}>
                {t.name}：{n} 人 · 符力 {numRow(t.fuli)} · 出售成功 {numRow(t.rate)}%
              </span>
            );
          })}
        </div>
      </div>

      <div style={{ marginTop: 12 }}>
        <div style={{ fontWeight: "bold" }}>符道入门</div>
        {entrants.length === 0 ? <EmptyState text="暂无可入符道之人（需已觉醒印记、未入品、未在胎中）。" /> : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {entrants.map((r) => (
              <span key={r.id}><WxButton onClick={() => doBegin(r.id)}>{nameOf(r)} 入门</WxButton></span>
            ))}
          </div>
        )}
      </div>

      <div style={{ marginTop: 12 }}>
        <div style={{ fontWeight: "bold" }}>符道晋升</div>
        {uppers.length === 0 ? <EmptyState text="暂无满足境界条件的符师可晋升。" /> : (
          <div>
            {uppers.map((r) => {
              const level = numRow(r.zhifu);
              const cur = zhifuTier(deps, level);
              const next = zhifuTier(deps, level + 1);
              const canPay = canPayZhifuUp(data, deps, level);
              return (
                <div key={r.id} style={{ marginBottom: 4 }}>
                  <span>{nameOf(r)}（{cur ? cur.name : level + " 品符箓师"} → {next ? next.name : "已至顶"}）</span>{" "}
                  <WxButton onClick={() => doUp(r.id, false)}>免费晋升</WxButton>{" "}
                  <WxButton onClick={() => doUp(r.id, true)} disabled={!canPay} disabledReason={!canPay ? "资源不足，无法付费晋升" : undefined}>{canPay ? "付费晋升" : "付费晋升（资源不足）"}</WxButton>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function nameOf(r: { xing: unknown; ming: unknown }): string {
  const s = (typeof r.xing === "string" ? r.xing : "") + (typeof r.ming === "string" ? r.ming : "");
  return s || "无名族人";
}
