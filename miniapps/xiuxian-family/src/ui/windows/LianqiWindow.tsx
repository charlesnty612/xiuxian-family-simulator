/** 炼器窗（baowu.lianqi）：十品人数、炼器师品阶/系数、免费与付费晋升、已装备神兵宝甲四维补差预览。 */
import type { SaveData } from "../../core/types.js";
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

export function LianqiWindow({ ctx }: { ctx: WindowCtxLike }) {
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
    ctx.mutate(() => { promoteLianqi(data, deps, roleId, { paid }); });
  };

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 720 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <strong>炼器</strong>
        <span>家族系数 {familyValue}%（装备注入按成员本人品阶结算）</span>
        <span>在世炼器师 {masters.length} 人 · 待入门 {rookies.length} 人</span>
        <button onClick={() => ctx.close()}>关闭</button>
      </div>

      <table style={{ marginTop: 10, fontSize: 13, borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left", paddingRight: 10 }}>品阶</th>
            <th style={{ textAlign: "right", paddingRight: 10 }}>系数</th>
            <th style={{ textAlign: "right", paddingRight: 10 }}>人数</th>
            <th style={{ textAlign: "left" }}>付费精进</th>
          </tr>
        </thead>
        <tbody>
          {tiers.map((t) => (
            <tr key={t.id} style={{ fontWeight: t.value === familyValue ? "bold" : "normal" }}>
              <td style={{ paddingRight: 10 }}>{t.name}</td>
              <td style={{ textAlign: "right", paddingRight: 10 }}>{t.value}%</td>
              <td style={{ textAlign: "right", paddingRight: 10 }}>{t.count}</td>
              <td>{t.need.length > 0 ? t.need[0].label + " " + t.need[0].amount : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {masters.length === 0 ? (
        <p>族中尚无炼器师：需在「初入炼器」事件中让带印记的族人入门。</p>
      ) : (
        <div style={{ marginTop: 12 }}>
          <div style={{ marginBottom: 6 }}>炼器师（按品阶降序）：</div>
          <div style={{ maxHeight: 420, overflowY: "auto", paddingRight: 4 }}>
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
              return (
                <div key={m.id} style={{ borderTop: "1px solid #ddd", padding: "6px 0" }}>
                  <div>
                    <strong>{roleName(m)}</strong>
                    {" · "}{realmName(realm)}
                    {" · "}{str(lianqiTierRow(deps, tier)?.name) || (tier + "品炼器师")}
                    {" · 系数 "}{lianqiTierValue(deps, tier)}%
                  </div>
                  <div style={{ fontSize: 13, color: "#555" }}>
                    已装备神兵/宝甲：
                    {freePreview && freePreview.items.length > 0
                      ? freePreview.items.map((i) => i.name).join("、")
                      : "无（type1/type2 槽位为空）"}
                  </div>
                  {canUp ? (
                    <div style={{ marginTop: 4 }}>
                      <div style={{ fontSize: 13 }}>
                        升入{str(nextRow?.name) || ((tier + 1) + "品")}后四维补差：{freePreview ? statText(freePreview.stats) : "—"}
                      </div>
                      <button onClick={() => promote(m.id, false)}>免费晋升</button>
                      {paidNeed.length > 0 && paidHasTier ? (
                        <span style={{ marginLeft: 6 }}>
                          <button
                            disabled={!afford}
                            title={afford ? "" : "资源不足：" + paidNeed[0].label + " " + paidNeed[0].amount}
                            onClick={() => promote(m.id, true)}
                          >
                            付 {paidNeed[0].label} {paidNeed[0].amount} 再升一阶
                          </button>
                          {!afford ? (
                            <span style={{ marginLeft: 6, color: "#a00" }}>
                              资源不足（需 {paidNeed[0].label} {paidNeed[0].amount}）
                            </span>
                          ) : null}
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <div style={{ marginTop: 4, fontSize: 13, color: "#777" }}>
                      {nextRow ? "境界未达下一阶要求（需 " + realmName(deps.config.row("lz_realm", num(nextRow.realm_id))) + "）" : "已达最高品阶"}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {rookies.length > 0 ? (
        <div style={{ marginTop: 10, fontSize: 13 }}>
          待入门（有印记、尚未炼器）：{rookies.slice(0, 8).map(roleName).join("、")}
          {rookies.length > 8 ? " 等 " + rookies.length + " 人" : ""}
        </div>
      ) : null}
    </div>
  );
}
