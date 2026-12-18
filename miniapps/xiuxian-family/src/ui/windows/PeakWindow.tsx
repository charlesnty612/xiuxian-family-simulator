/**
 * 仙峰窗（cultivation.peak）：槽位分配/撤人、按评价阶与消耗升级、一键分配/取消。
 *
 * 改造口径（UI-UX 改造规范 §1）：主信息前置到 StatGrid；成员安排与升级明细分组进 Card/Section；
 * 评价阶/资源不足等禁用原因显性化；全窗唯一主操作为所选仙峰的「升级」；标题与关闭钮由外壳承载。
 * 引导锚点 xianfeng-window / xianfeng-auto 对齐 GUIDE_TARGETS（关闭锚点由外壳关闭钮补回）。
 * 业务仍只调 core/peak.ts 的纯函数。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { iconForResource, iconForTop } from "../assets/index.js";
import {
  Card, Chip, EmptyState, Icon, ListItem, Notice, Section, StatGrid, Tag, WxButton,
} from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import type { SaveData } from "../../core/types.js";
import { defaultGameConfig, parseNeed } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import { checkConst, getRole1 } from "../../core/settlement.js";
import {
  assignPeakMember, fenpeiXianfengSorted, num, onekeyCancelPeak, peakCandidates,
  peakOccupantsOf, peakRowFor, peakNextRowFor, peakRowsFor, removePeakMember, upgradePeak,
} from "../../core/peak.js";

export interface WindowCtxLike {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const RES_NAMES: Record<number, string> = { 1: "灵石", 2: "仙晶", 3: "推演点", 4: "神源", 5: "宝玉" };

function makeDeps() { return { config: defaultGameConfig, rng: createSeededRandom(1) }; }

export function PeakWindow({ ctx }: { ctx: WindowCtxLike }): ReactElement {
  const { data } = ctx;
  const deps = makeDeps();
  const [selPeak, setSelPeak] = useState<number>(0);
  const [selSlot, setSelSlot] = useState<number>(0);
  const peaks = Object.values(data.xFInfo.objs).sort((a, b) => a.id - b.id);
  /**
   * 选择态归一：升级会按行-id 口径把峰键改名（如 30201 → 30202，同一个 order 内逐级进位），
   * 若只按旧键匹配会落空并回退到列表第一座，表现为「每升一级就跳回第一座峰」。
   * 因此先把已选键映射回该峰当前（同 order 分组内已存在的）行键，再回退到列表首座。
   */
  const peakIdOfSel = (() => {
    if (!selPeak) return 0;
    const rows = peakRowsFor(deps.config, selPeak);
    if (rows.length === 0) return peaks.some((p) => p.id === selPeak) ? selPeak : 0;
    for (const r of rows) {
      const id = num(r.id);
      if (data.xFInfo.objs[String(id)]) return id;
    }
    return 0;
  })();
  const peakId = peakIdOfSel || (peaks[0]?.id ?? 0);
  const xf = peakId ? data.xFInfo.objs[String(peakId)] : undefined;
  const curRow = xf ? peakRowFor(deps.config, xf.id, xf.lv) : undefined;
  const nextRow = xf ? peakNextRowFor(deps.config, xf.id, xf.lv) : undefined;
  const cap = curRow ? num(curRow.num) : 0;
  const slot = Math.min(selSlot, Math.max(0, cap - 1));
  const occupants = xf ? peakOccupantsOf(data, xf.id) : [];
  const titleOk = nextRow ? num(data.shijiaInfo.titId) >= num(nextRow.need_lv) : false;
  const need = nextRow ? parseNeed(nextRow.need) : [];
  const canAfford = need.length >= 2 ? checkConst(data, [need[0], need[1]]) : true;
  const needLabel = need.length >= 2 ? (RES_NAMES[need[0]] ?? "资源" + need[0]) + " " + need[1] : "免费";
  const members = peakCandidates(data);
  const occupantOfSlot = xf && cap > 0 ? (xf.num[slot] || 0) : 0;
  const memberOptions = [...members];
  if (occupantOfSlot && !memberOptions.some((m) => m.id === occupantOfSlot)) {
    const occ = getRole1(data, occupantOfSlot);
    if (occ) memberOptions.unshift(occ);
  }
  const upgradeReason = !titleOk
    ? "评价阶不足：需 " + num(nextRow?.need_lv) + " 阶，当前 " + num(data.shijiaInfo.titId) + " 阶"
    : !canAfford
      ? (RES_NAMES[need[0]] ?? "资源") + "不足"
      : "";

  const stats = [
    { label: "评价阶", value: num(data.shijiaInfo.titId) + " 阶", tone: "gold" as const },
    { label: "仙峰", value: peaks.length + " 座", tone: "default" as const },
    peakId ? { label: "所选峰占用", value: occupants.length + " / " + cap + " 人", tone: "default" as const } : undefined,
  ].filter((s): s is NonNullable<typeof s> => Boolean(s));

  return (
    <section aria-label="仙峰" className="wx-stack" data-testid="peak-window" data-guide-id="xianfeng-window">
      <StatGrid columns={3} items={stats} />

      <div className="wx-row-wrap">
        <WxButton
          guideId="xianfeng-auto"
          variant="secondary"
          onClick={() => {
            ctx.mutate(() => fenpeiXianfengSorted(data, deps));
            toast("已按规则一键安排仙峰。", "success");
            playSfx("confirm");
            ctx.refresh();
          }}
        >
          一键分配
        </WxButton>
        <WxButton
          variant="ghost"
          onClick={() => {
            ctx.mutate(() => onekeyCancelPeak(data, deps));
            toast("已一键取消仙峰安排。", "info");
            playSfx("cancel");
            ctx.refresh();
          }}
        >
          一键取消
        </WxButton>
      </div>

      {peaks.length === 0 ? (
        <EmptyState title="暂无仙峰" description="家族声望提升后可占据更多仙峰。" />
      ) : (
        <div className="wx-cul-split">
          <Section title="仙峰列表" collapsible={false} className="wx-cul-list" testId="peak-list">
            {peaks.map((p) => {
              const r = peakRowFor(deps.config, p.id, p.lv);
              return (
                <ListItem
                  key={p.id}
                  avatar={iconForTop("chengjiu")}
                  // 等级取当前行的 grade：行-id 口径升级只把键改名、lv 恒为 1，用 lv 会永远显示「1级」。
                  title={String(r?.name ?? p.id) + "（" + (r ? num(r.grade) : p.lv) + "级）"}
                  value={peakOccupantsOf(data, p.id).length + "/" + (r ? num(r.num) : 0)}
                  selected={p.id === peakId}
                  onClick={() => { setSelPeak(p.id); setSelSlot(0); playSfx("click"); }}
                />
              );
            })}
          </Section>

          <div className="wx-cul-detail">
            <Card
              title={String(curRow?.name ?? peakId)}
              extra={<Tag tone="jade">修为加成 {curRow ? num(curRow.add) : 0}%</Tag>}
            >
              <div className="wx-cul-line">
                <span>容量 {cap} 人，已占 {occupants.length} 人。</span>
              </div>
              <div className="wx-cul-slot-row">
                {Array.from({ length: cap }, (_, i) => {
                  const rid = xf?.num[i] || 0;
                  const occ = rid ? getRole1(data, rid) : undefined;
                  return (
                    <Chip
                      key={i}
                      selected={i === slot}
                      onClick={() => { setSelSlot(i); playSfx("click"); }}
                    >
                      槽{i + 1}：{occ ? occ.xing + occ.ming : "空"}
                    </Chip>
                  );
                })}
              </div>
            </Card>

            <Section
              title="安排成员"
              extra={"槽" + (slot + 1)}
              collapsible
              defaultOpen={false}
              summary={"点开选人：当前槽位可派 " + memberOptions.length + " 人（需在世且已觉醒印记，一人一峰）"}
            >
              <div className="wx-cul-member-grid">
                {memberOptions.length === 0 ? (
                  <EmptyState title="暂无可选成员" description="需在世、已觉醒印记，且一人一峰。" />
                ) : (
                  memberOptions.map((m) => (
                    <ListItem
                      key={m.id}
                      avatarRole={m}
                      title={m.xing + m.ming}
                      action={occupantOfSlot === m.id ? (
                        <WxButton
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            ctx.mutate(() => { removePeakMember(data, deps, peakId, slot); });
                            toast("已撤下槽" + (slot + 1) + "。", "info");
                            playSfx("cancel");
                            ctx.refresh();
                          }}
                        >
                          撤下
                        </WxButton>
                      ) : (
                        <WxButton
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            const box: { res: ReturnType<typeof assignPeakMember> } = { res: "ok" };
                            ctx.mutate(() => { box.res = assignPeakMember(data, deps, peakId, slot, m.id); });
                            const moved = box.res === "ok";
                            const reason = box.res === "full" ? "该槽位超出当前容量。" : box.res === "no-role" ? "成员不可安排（需在世且已觉醒印记）。" : "安排未生效。";
                            toast(moved ? "已分配到槽" + (slot + 1) + "。" : reason, moved ? "success" : "error");
                            playSfx(moved ? "confirm" : "error");
                            ctx.refresh();
                          }}
                        >
                          分配
                        </WxButton>
                      )}
                    />
                  ))
                )}
              </div>
            </Section>

            <Card title="仙峰精进">
              {nextRow ? (
                <div className="wx-cul-card-rows">
                  {!titleOk ? (
                    <Notice tone="warn" testId="peak-title-lock-hint">
                      {"升级下一级需评价阶达到 " + num(nextRow.need_lv) + " 阶，当前 " + num(data.shijiaInfo.titId) + " 阶（当前等级的容量与加成不受影响，可正常安排成员）。"}
                    </Notice>
                  ) : null}
                  <div className="wx-cul-line">
                    <Icon art={iconForResource(need.length >= 2 ? need[0] : 1)} size={18} fallbackGlyph="star" />
                    <span>
                      下一级：{String(nextRow.step)} · 修为加成 {num(nextRow.add)}% · 容量 {num(nextRow.num)} · 需评价阶 {num(nextRow.need_lv)}（当前 {num(data.shijiaInfo.titId)}）· 消耗 {needLabel}
                    </span>
                  </div>
                  <div className="wx-cul-card-actions">
                    <WxButton
                      variant="primary"
                      disabled={!titleOk || !canAfford}
                      disabledReason={upgradeReason || undefined}
                      onClick={() => {
                        const box: { res: ReturnType<typeof upgradePeak> } = { res: "ok" };
                        ctx.mutate(() => { box.res = upgradePeak(data, deps, peakId); });
                        const ok = box.res === "ok";
                        const reason = box.res === "title-locked" ? "评价阶不足" : box.res === "cannot-afford" ? "资源不足" : box.res === "maxed" ? "已达最高等级" : "条件不满足";
                        toast(ok ? "仙峰已升级。" : "升级未生效（" + reason + "）。", ok ? "success" : "error");
                        playSfx(ok ? "levelup" : "error");
                        ctx.refresh();
                      }}
                    >
                      升级
                    </WxButton>
                  </div>
                </div>
              ) : (
                <p className="wx-muted">已达最高等级。</p>
              )}
            </Card>
          </div>
        </div>
      )}
    </section>
  );
}

export default PeakWindow;
