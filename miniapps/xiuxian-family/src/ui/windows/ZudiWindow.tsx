/**
 * 神秘祖地窗（zudi.panel）。
 *
 * 交互面（对应原文 WZudi1.showWZudi1 / WZudi2）：
 * - 顶部：今日状态（未出发 / 已出发）、合格人数、黑曜宝玉现有量；
 * - 名单：出发前展示「本次会前往的族人」（findSuitArr 口径：jinjie>=34 全收，超 30 随机 30）；
 * - 出发：一次完成「置 state=1 + 定名单 + 产玉」（原文是 WZudi1 → WZudi2 两步，本地合并，已登记差异）；
 * - 底部：四型大阵的下一级所需宝玉与「还差多少」，便于把宝玉直接用于大阵升级。
 *
 * P3：统一组件 / 头像 / 空态 / toast / 音效 / 内滚；名单带成员头像（对应 WZudi2 的 showPren），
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
import { playSfx } from "../audio/index.js";
import {
  Avatar, Chip, EmptyState, ListItem, Notice, ScrollRegion, Section,
  StatGrid, Tag, WxButton,
} from "../components/index.js";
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

  const statusText = st.state === 0 ? "尚未出发" : "已派族人前往（" + st.arr.length + " 人）";

  return (
    <section aria-label="神秘祖地" data-testid="zudi-panel" className="wx-bat-window">
      <StatGrid
        columns={3}
        items={[
          { label: "今日状态", value: <span data-testid="zudi-state">{statusText}</span> },
          { label: "达门槛族人", value: <span data-testid="zudi-qualified">{qualified} 人</span>, hint: "境界 " + ZUDI_REALM_GATE + " 层及以上" },
          { label: "现有黑曜宝玉", value: <span data-testid="zudi-jade">{formatNumber(jade)}</span> },
        ]}
      />
      <p className="wx-bat-lead">神秘祖地：族人结伴前往，携回黑曜宝玉；宝玉专门用于升级大阵。每日可前往一次（真实自然日重置）。</p>

      {msg ? (
        <Notice tone={bad ? "error" : "success"} testId="zudi-msg">{msg}</Notice>
      ) : null}

      {st.state === 0 ? (
        <>
          <Section
            title="本次将前往"
            extra={preview.length > 0 ? preview.length + " 人 / 上限 " + ZUDI_MAX_MEMBERS : undefined}
            collapsible={preview.length > 0}
            defaultOpen={preview.length > 0 && preview.length <= 6}
            summary={preview.length > 0 ? "境界 " + ZUDI_REALM_GATE + " 层及以上的在世族人 " + preview.length + " 人（超 " + ZUDI_MAX_MEMBERS + " 人时随机取）。点开看随行名单。" : undefined}
            testId="zudi-preview-section"
          >
            {preview.length === 0 ? (
              <EmptyState text={"无人可往（需境界 " + ZUDI_REALM_GATE + " 层及以上的在世族人）。"} />
            ) : (
              <ScrollRegion className="wx-bat-pick-list" testId="zudi-preview">
                {preview.map((id) => (
                  <Chip key={id} selected disabled>
                    <Avatar role={avatarOf(data, id)} size={28} />
                    <span>{nameOf(data, id)}</span>
                  </Chip>
                ))}
              </ScrollRegion>
            )}
          </Section>
          <div className="wx-bat-actions">
            <WxButton
              variant="primary"
              testId="zudi-explore"
              onClick={doExplore}
              disabled={!!blocked}
              disabledReason={blocked ?? undefined}
            >
              出发探索
            </WxButton>
            <span className="wx-bat-lead">产出为 3×人数 ~ 5×人数 区间的黑曜宝玉（人数取本次名单）。</span>
          </div>
        </>
      ) : (
        <Section
          title="本次已前往"
          extra={st.arr.length + " 人"}
          collapsible
          defaultOpen={false}
          summary={"已派 " + st.arr.length + " 人前往；跨过今日（真实自然日）后可再次前往。点开看名单。"}
          testId="zudi-dispatched-section"
        >
          <ScrollRegion className="wx-bat-pick-list" testId="zudi-dispatched">
            {st.arr.map((id) => (
              <Chip key={String(id)} selected disabled>
                <Avatar role={avatarOf(data, Number(id))} size={28} />
                <span>{nameOf(data, Number(id))}</span>
              </Chip>
            ))}
          </ScrollRegion>
        </Section>
      )}

      <Section title="大阵升级所需宝玉" collapsible={false}>
        <p className="wx-bat-lead">宝玉足够时，可在「修炼 · 大阵」里直接升级；下列为四型各自的下一级需求。</p>
        <div className="wx-bat-stack-sm">
          {dazhen.types.map((t) => {
            const need = dazhenNextNeed(deps.config, data, t.type);
            const gap = Math.max(0, need.need - jade);
            return (
              <ListItem
                key={t.type}
                testId={"zudi-dazhen-" + t.type}
                title={t.name}
                subtitle={"当前 " + t.lv + " 级（+" + formatNumber(t.add) + "%）"}
                value={need.need > 0 ? <Tag tone={gap > 0 ? "muted" : "gold"}>{gap > 0 ? "还差 " + formatNumber(gap) : "宝玉已够"}</Tag> : <Tag tone="muted">已达最高等级</Tag>}
                meta={need.need > 0 ? "下一级需宝玉 " + formatNumber(need.need) : undefined}
              />
            );
          })}
        </div>
      </Section>
    </section>
  );
}

export const ZudiWindow = ZudiWindowView;
export default ZudiWindowView;
