/**
 * 神秘祖地窗（zudi.panel）。
 *
 * 交互面（对应原文 WZudi1.showWZudi1 / WZudi2）：
 * - 顶部：今日状态（未出发 / 已出发）、合格人数、黑曜宝玉现有量；
 * - 名单：出发前展示「本次会前往的族人」（findSuitArr 口径：jinjie>=34 全收，超 30 随机 30）；
 * - 出发：一次完成「置 state=1 + 定名单 + 产玉」（原文是 WZudi1 → WZudi2 两步，本地合并，已登记差异）；
 * - 底部：四型大阵的下一级所需宝玉与「还差多少」，便于把宝玉直接用于大阵升级。
 *
 * 组件只用 core/zudi.ts 与 core/facility.ts 的纯函数取数，不碰 DOM、不读存储，
 * 可在纯 Node 下 renderToString 不抛错。
 */
import type { CSSProperties, ReactElement } from "react";
import { useState } from "react";
import { dazhenView, formatNumber } from "../../core/facility.js";
import type { FacilityDeps } from "../../core/facility.js";
import type { SettlementDeps } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";
import {
  ZUDI_MAX_MEMBERS, ZUDI_REALM_GATE, dazhenNextNeed, ensureZudiState,
  exploreBlockReason, exploreZudi, previewSuitIds, qualifiedCount,
} from "../../core/zudi.js";
import { getRole1 } from "../../core/settlement.js";

export interface ZudiWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", fontSize: 13 };
const panel: CSSProperties = { border: "1px solid #d8cdb2", borderRadius: 8, padding: "8px 10px", marginTop: 8 };
const muted: CSSProperties = { color: "#7a6a45" };
const okStyle: CSSProperties = { color: "#2f6b2f" };
const warn: CSSProperties = { color: "#9a3b2e" };
const rowStyle: CSSProperties = { borderTop: "1px solid #e2d8c0", padding: "5px 0" };

function nameOf(data: SaveData, id: number): string {
  const r = getRole1(data, id);
  if (!r) return "#" + id;
  return (String(r.xing ?? "") + String(r.ming ?? "")) || "#" + id;
}

/**
 * 祖地窗（对外组，id zudi.panel）：
 * 每日一次由 zudiInfo.state 守卫；跨自然日在 timeSettlement.eveDayCz 重置。
 */
export function ZudiWindowView(props: { ctx: ZudiWindowCtx; deps: SettlementDeps & FacilityDeps }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);

  const st = ensureZudiState(data);
  const qualified = qualifiedCount(data);
  const preview = previewSuitIds(data, deps);
  const blocked = exploreBlockReason(data, deps);
  const jade = Number(data.dazhenInfo?.num ?? 0);
  const dazhen = dazhenView(data, deps);

  const doExplore = (): void => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = exploreZudi(data, deps);
      text = res.text;
      ok = res.ok;
    });
    setMsg(text);
    setBad(!ok);
    ctx.refresh();
  };

  return (
    <section style={box} aria-label="神秘祖地" data-testid="zudi-panel">
      <h2>神秘祖地</h2>
      <p style={muted}>
        {"族人结伴前往祖地，携回黑曜宝玉；宝玉专门用于升级大阵。每日可前往一次（真实自然日重置）。"}
      </p>
      <div style={panel}>
        <div data-testid="zudi-state">
          {"今日状态："}
          {st.state === 0 ? "尚未出发" : "已派族人前往（" + st.arr.length + " 人）"}
        </div>
        <div data-testid="zudi-qualified">
          {"达门槛族人（境界 " + ZUDI_REALM_GATE + " 层及以上）：" + qualified + " 人；单次最多 " + ZUDI_MAX_MEMBERS + " 人。"}
        </div>
        <div data-testid="zudi-jade">{"现有黑曜宝玉：" + formatNumber(jade)}</div>
      </div>

      {msg ? (
        <p role="alert" aria-live="polite" style={bad ? warn : okStyle} data-testid="zudi-msg">{msg}</p>
      ) : null}

      {st.state === 0 ? (
        <div style={panel}>
          <div style={{ marginBottom: 4 }}>
            {"本次将前往："}
            {preview.length > 0
              ? preview.map((id) => nameOf(data, id)).join("、")
              : "无人可往"}
          </div>
          <button type="button" data-testid="zudi-explore" onClick={doExplore} disabled={!!blocked} title={blocked ?? undefined}>
            {"出发探索"}
          </button>
          {blocked ? <span style={warn}>{" " + blocked}</span> : null}
          <p style={muted}>
            {"产出为 " + "3×人数 ~ 5×人数" + " 区间的黑曜宝玉（人数取本次名单，表 " + "lz_smzd_award" + "）。"}
          </p>
        </div>
      ) : (
        <div style={panel}>
          <div>{"已派出的族人：" + st.arr.map((id) => nameOf(data, Number(id))).join("、")}</div>
          <p style={muted}>{"跨过今日（真实自然日）后可再次前往。"}</p>
        </div>
      )}

      <h3>大阵升级所需宝玉</h3>
      <p style={muted}>宝玉足够时，可在「修炼 · 大阵」里直接升级；下表列出四型各自的下一级需求。</p>
      <div>
        {dazhen.types.map((t) => {
          const need = dazhenNextNeed(deps.config, data, t.type);
          const gap = Math.max(0, need.need - jade);
          return (
            <div key={t.type} style={rowStyle} data-testid={"zudi-dazhen-" + t.type}>
              <strong>{t.name}</strong>
              <span style={muted}>
                {" · 当前 " + t.lv + " 级（+" + formatNumber(t.add) + "%）"}
                {need.need > 0
                  ? " · 下一级需宝玉 " + formatNumber(need.need) + (gap > 0 ? "（还差 " + formatNumber(gap) + "）" : "（已够）")
                  : " · 已达最高等级"}
              </span>
            </div>
          );
        })}
      </div>

      <p style={{ marginTop: 10 }}>
        <button type="button" onClick={() => ctx.close()}>关闭</button>
      </p>
    </section>
  );
}

export const ZudiWindow = ZudiWindowView;
export default ZudiWindowView;
