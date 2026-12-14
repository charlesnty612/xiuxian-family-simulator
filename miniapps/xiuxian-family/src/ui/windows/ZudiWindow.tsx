/**
 * 神秘祖地窗（zudi.panel）。
 *
 * 交互面（对应原文 WZudi1.showWZudi1 / WZudi2）：
 * - 顶部：今日状态（未出发 / 已出发）、合格人数、黑曜宝玉现有量；
 * - 名单：出发前展示「本次会前往的族人」（findSuitArr 口径：jinjie>=34 全收，超 30 随机 30）；
 * - 出发：一次完成「置 state=1 + 定名单 + 产玉」（原文是 WZudi1 → WZudi2 两步，本地合并，已登记差异）；
 * - 底部：四型大阵的下一级所需宝玉与「还差多少」，便于把宝玉直接用于大阵升级。
 *
 * P3：统一 WxButton/头像/空态/toast/音效/内滚；名单带成员头像（对应 WZudi2 的 showPren），
 * 保留既有 data-testid；业务与存档口径不变（仍走 core/zudi.ts 纯函数）。
 */
import type { ReactElement } from "react";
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
import { iconForOpen } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import { Avatar, EmptyState, Icon, ScrollRegion, Tag, WxButton } from "../components/index.js";
import { toast } from "../feedback/index.js";

export interface ZudiWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

function nameOf(data: SaveData, id: number): string {
  const r = getRole1(data, id);
  if (!r) return "#" + id;
  return (String(r.xing ?? "") + String(r.ming ?? "")) || "#" + id;
}

function avatarOf(data: SaveData, id: number): { id: number; sex: number; age: number; zhuyan: number; embryonic: number } {
  const r = getRole1(data, id);
  return {
    id,
    sex: Number(r?.sex ?? 1),
    age: Number(r?.age ?? 0),
    zhuyan: Number(r?.zhuyan ?? 0),
    embryonic: Number(r?.embryonic ?? 0),
  };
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
    playSfx("click");
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = exploreZudi(data, deps);
      text = res.text;
      ok = res.ok;
    });
    setMsg(text);
    setBad(!ok);
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "award" : "error");
    ctx.refresh();
  };

  return (
    <section aria-label="神秘祖地" data-testid="zudi-panel" className="wx-sys-window">
      <h2 className="wx-sys-title">
        <Icon art={iconForOpen(100014)} size={26} className="wx-sys-title-icon" />
        神秘祖地
      </h2>
      <p className="wx-sys-meta">
        {"族人结伴前往祖地，携回黑曜宝玉；宝玉专门用于升级大阵。每日可前往一次（真实自然日重置）。"}
      </p>

      <div className="wx-sys-panel">
        <div data-testid="zudi-state">
          {"今日状态："}
          {st.state === 0 ? "尚未出发" : "已派族人前往（" + st.arr.length + " 人）"}
        </div>
        <div className="wx-sys-meta" data-testid="zudi-qualified">
          {"达门槛族人（境界 " + ZUDI_REALM_GATE + " 层及以上）：" + qualified + " 人；单次最多 " + ZUDI_MAX_MEMBERS + " 人。"}
        </div>
        <div className="wx-sys-meta" data-testid="zudi-jade">{"现有黑曜宝玉：" + formatNumber(jade)}</div>
      </div>

      {msg ? (
        <p className={bad ? "wx-sys-warn" : "wx-sys-ok"} role="alert" data-testid="zudi-msg">{msg}</p>
      ) : null}

      {st.state === 0 ? (
        <div className="wx-sys-panel">
          <div className="wx-sys-meta">{"本次将前往："}</div>
          {preview.length === 0 ? (
            <EmptyState text={"无人可往（需境界 " + ZUDI_REALM_GATE + " 层及以上的在世族人）。"} />
          ) : (
            <ScrollRegion className="wx-sys-scroll wx-sys-scroll-short" testId="zudi-preview">
              <div className="wx-sys-pick-list">
                {preview.map((id) => (
                  <span key={id} className="wx-sys-pick wx-sys-pick-static">
                    <Avatar role={avatarOf(data, id)} size={28} />
                    <span>{nameOf(data, id)}</span>
                  </span>
                ))}
              </div>
            </ScrollRegion>
          )}
          <div className="wx-sys-row-actions">
            <WxButton
              variant="primary"
              testId="zudi-explore"
              onClick={doExplore}
              disabled={!!blocked}
              disabledReason={blocked ?? undefined}
            >
              出发探索
            </WxButton>
            {blocked ? <span className="wx-sys-warn">{blocked}</span> : null}
          </div>
          <p className="wx-sys-meta">
            {"产出为 3×人数 ~ 5×人数 区间的黑曜宝玉（人数取本次名单）。"}
          </p>
        </div>
      ) : (
        <div className="wx-sys-panel">
          <ScrollRegion className="wx-sys-scroll wx-sys-scroll-short" testId="zudi-dispatched">
            <div className="wx-sys-pick-list">
              {st.arr.map((id) => (
                <span key={String(id)} className="wx-sys-pick wx-sys-pick-static">
                  <Avatar role={avatarOf(data, Number(id))} size={28} />
                  <span>{nameOf(data, Number(id))}</span>
                </span>
              ))}
            </div>
          </ScrollRegion>
          <p className="wx-sys-meta">{"跨过今日（真实自然日）后可再次前往。"}</p>
        </div>
      )}

      <h3 className="wx-sys-subtitle">大阵升级所需宝玉</h3>
      <p className="wx-sys-meta">宝玉足够时，可在「修炼 · 大阵」里直接升级；下表列出四型各自的下一级需求。</p>
      <div className="wx-sys-rows">
        {dazhen.types.map((t) => {
          const need = dazhenNextNeed(deps.config, data, t.type);
          const gap = Math.max(0, need.need - jade);
          return (
            <div key={t.type} className="wx-sys-row" data-testid={"zudi-dazhen-" + t.type}>
              <span className="wx-sys-row-main">
                <strong>{t.name}</strong>
                <span className="wx-sys-meta">
                  {" · 当前 " + t.lv + " 级（+" + formatNumber(t.add) + "%）"}
                  {need.need > 0
                    ? " · 下一级需宝玉 " + formatNumber(need.need) + (gap > 0 ? "（还差 " + formatNumber(gap) + "）" : "（已够）")
                    : " · 已达最高等级"}
                </span>
              </span>
              {need.need > 0 ? (
                <Tag tone={gap > 0 ? "muted" : "gold"}>{gap > 0 ? "还差 " + formatNumber(gap) : "宝玉已够"}</Tag>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="wx-sys-toolbar">
        <WxButton onClick={() => ctx.close()}>关闭</WxButton>
      </div>
    </section>
  );
}

export const ZudiWindow = ZudiWindowView;
export default ZudiWindowView;
