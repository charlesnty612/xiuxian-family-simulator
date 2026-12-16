/** 炼器窗（baowu.lianqi）：十品人数、炼器师品阶/系数、免费与付费晋升、已装备神兵宝甲四维补差预览。 */
import { useState } from "react";
import type { SaveData } from "../../core/types.js";
import { iconForOpen } from "../assets/index.js";
import { Card, DescList, EmptyState, Notice, Section, StatGrid, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { ConfigRow } from "../../core/configRuntime.js";
import { checkConst } from "../../core/settlement.js";
import {
  familyLianqiValue, lianqiCandidates, lianqiDeltaPreview, lianqiNeedOf, lianqiTierRow,
  lianqiTierValue, lianqiUpCandidates, listLianqiTiers, promoteLianqi,
} from "../../core/lianqi.js";

/** 照抄契约 §3 窗口形状（本线自带，不从 shell 导入类型）。 */
export interface WindowCtxLike {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const STAT_LABELS: Array<[string, string]> = [
  ["att", "攻击"], ["hp", "气血"], ["def", "防御"], ["speed", "步法"],
];

// 系数换算为确定性纯计算（不掷随机），rng 仅满足统一 deps 签名。
function makeDeps() {
  return { config: defaultGameConfig, rng: createSeededRandom(1) };
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function statText(stats: Record<string, number>): string {
  const parts: string[] = [];
  for (const [key, label] of STAT_LABELS) {
    const v = num(stats[key]);
    if (v !== 0) parts.push(label + " " + (v > 0 ? "+" : "") + v);
  }
  return parts.length > 0 ? parts.join(" · ") : "四维无变化（未装备神兵/宝甲）";
}

function realmName(row: ConfigRow | undefined): string {
  return row ? (str(row.name) || String(num(row.id))) : "未入品";
}

function roleName(r: { xing: string; ming: string; id: number }): string {
  return (str(r.xing) + str(r.ming)) || ("#" + r.id);
}

/** 炼器窗功能图标键（lz_open 100008 炼器）的纯函数映射，供渲染与测试共用。 */
export function lianqiIconKey() {
  return iconForOpen(100008).key;
}

export function LianqiWindow({ ctx }: { ctx: WindowCtxLike }) {
  const [msg, setMsg] = useState("");
  const [isError, setIsError] = useState(false);
  const say = (text: string, bad = false) => {
    setMsg(text);
    setIsError(bad);
    toast(text, bad ? "error" : "success");
    playSfx(bad ? "error" : "levelup");
  };
  const { data } = ctx;
  const deps = makeDeps();
  const tiers = listLianqiTiers(data, deps);
  const familyValue = familyLianqiValue(data, deps);
  const upIds = new Set(lianqiUpCandidates(data, deps).map((r) => r.id));
  const rookies = lianqiCandidates(data);
  const masters = Object.values(data.roleInfo1.objs)
    .filter((r) => !r.death && !r.embryonic && num(r.lianqi) > 0)
    .sort((a, b) => (num(b.lianqi) - num(a.lianqi)) || (a.id - b.id));

  const promote = (roleId: number, paid: boolean) => {
    let text = "";
    let ok = false;
    ctx.mutate(() => {
      const res = promoteLianqi(data, deps, roleId, { paid });
      text = res.text;
      ok = res.ok;
      ctx.refresh();
    });
    say(text, !ok);
  };

  return (
    <section aria-label="炼器" data-testid="lianqi-window" className="wx-stack">
      <StatGrid
        columns={3}
        items={[
          { label: "家族系数", value: familyValue + "%", hint: "装备注入按成员本人品阶结算" },
          { label: "在世炼器师", value: masters.length + " 人" },
          { label: "待入门", value: rookies.length + " 人" },
        ]}
      />

      {msg ? <Notice tone={isError ? "error" : "success"}>{msg}</Notice> : null}

      <Section title="现任炼器师" collapsible={false}>
        {masters.length === 0 ? (
          <EmptyState title="族中尚无炼器师" description="需在「初入炼器」事件中让带印记的族人入门。" />
        ) : (
          <div className="wx-stack-sm">
            {masters.map((m) => {
              const tier = num(m.lianqi);
              const nextRow = lianqiTierRow(deps, tier + 1);
              const canUp = upIds.has(m.id) && !!nextRow;
              const freePreview = canUp ? lianqiDeltaPreview(data, deps, m.id, tier, tier + 1) : null;
              const paidNeed = canUp ? lianqiNeedOf(deps, tier) : [];
              const paidTo = tier + 2;
              const paidHasTier = !!lianqiTierRow(deps, paidTo);
              const afford = paidNeed.length > 0 && checkConst(data, [paidNeed[0].type, paidNeed[0].amount]);
              const realm = deps.config.row("lz_realm", m.jinjie);
              const equippedNames = freePreview && freePreview.items.length > 0
                ? freePreview.items.map((i) => i.name).join("、")
                : "无（type1/type2 槽位为空）";
              return (
                <article key={m.id} className="wx-eco-card">
                  <div className="wx-eco-card-head-main">
                    <h3 className="wx-eco-card-title">
                      {roleName(m)} · {realmName(realm)} · {str(lianqiTierRow(deps, tier)?.name) || (tier + "品炼器师")} · 系数 {lianqiTierValue(deps, tier)}%
                    </h3>
                    <p className="wx-eco-card-desc">已装备神兵/宝甲：{equippedNames}</p>
                  </div>
                  {canUp ? (
                    <div className="wx-stack-sm">
                      <p className="wx-muted">升入{str(nextRow?.name) || ((tier + 1) + "品")}后四维补差：{freePreview ? statText(freePreview.stats) : "—"}</p>
                      <div className="wx-eco-row-actions">
                        <WxButton size="sm" variant="secondary" onClick={() => promote(m.id, false)}>免费晋升</WxButton>
                        {paidNeed.length > 0 && paidHasTier ? (
                          <WxButton
                            size="sm"
                            disabled={!afford}
                            disabledReason={!afford ? "资源不足：需 " + paidNeed[0].label + " " + paidNeed[0].amount : undefined}
                            onClick={() => promote(m.id, true)}
                          >
                            付 {paidNeed[0].label} {paidNeed[0].amount} 再升一阶
                          </WxButton>
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <p className="wx-muted">{nextRow ? "境界未达下一阶要求（需 " + realmName(deps.config.row("lz_realm", num(nextRow.realm_id))) + "）" : "已达最高品阶"}</p>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </Section>

      {rookies.length > 0 ? (
        <Section title="待入门" collapsible={false} extra={rookies.length + " 人"}>
          <p className="wx-muted">有印记、尚未炼器：{rookies.slice(0, 8).map(roleName).join("、")}{rookies.length > 8 ? " 等 " + rookies.length + " 人" : ""}</p>
        </Section>
      ) : null}

      <Card title="品级分布" tone="paper">
        <DescList
          dense
          items={tiers.map((t) => ({
            label: t.name,
            value: t.value + "% · " + t.count + " 人" + (t.need.length > 0 ? " · 付费精进 " + t.need[0].label + " " + t.need[0].amount : ""),
          }))}
        />
      </Card>

    </section>
  );
}
