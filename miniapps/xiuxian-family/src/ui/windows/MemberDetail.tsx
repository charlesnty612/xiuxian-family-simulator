
/**
 * 成员详情（roster.memberDetail，payload { roleId }）：
 * 姓名、字辈、性别、年龄、境界、天资、灵根、印记、仙峰、功法槽、
 * 修为与月耗、修炼状态、生平列表、称谓（相对老祖/族长视角）。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { generationCharOf, formatLifeRecords, queryRelation, rosterRow } from "../../core/roster.js";
import { createSeededRandom } from "../../core/random.js";
import { resourceLabel } from "../../core/resourceLabels.js";
import { checkConst, getRole1, getShowRoleAttInfo } from "../../core/settlement.js";
import { danUpgradeCost, sublineView, upgradeDanThree } from "../../core/subline.js";
import type { RosterWindowCtx } from "./StartWizard.js";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
function sexText(sex: number): string {
  return sex === 2 ? "女" : sex === 1 ? "男" : "未知";
}
function xlText(isXl: number): string {
  if (isXl === -1) return "已满级停修";
  if (isXl === 1) return "修炼中";
  return "停修（灵石不足）";
}

/** 确定性种子：由成员/境界/三子项 id/资源等存档要点派生 FNV-1a（照 EventWindow.stableSeed，无墙钟）。升阶后 id 与资源变化，下一次点击种子自然不同。 */
function stableDanSeed(data: import("../../core/types.js").SaveData, roleId: number, jinjie: number, dan: [number, number, number]): number {
  let h = 2166136261 >>> 0;
  const mix = (n: number) => { h = Math.imul(h ^ (n | 0), 16777619) >>> 0; };
  mix(roleId); mix(jinjie); mix(dan[0]); mix(dan[1]); mix(dan[2]);
  mix(data.base.year); mix(data.base.month); mix(data.base.day);
  mix(data.base.gold); mix(data.base.diamond); mix(data.base.tuiyan); mix(data.base.shenyuan);
  mix(num(data.shijiaInfo.impetus));
  return h >>> 0;
}

export function MemberDetailView(props: { ctx: RosterWindowCtx }): ReactElement {
  const { ctx } = props;
  const data = ctx.data;
  const cfg = defaultGameConfig;
  const payload = (ctx.payload ?? {}) as { roleId?: unknown };
  const roleId = num(payload.roleId);
  const r1 = roleId ? getRole1(data, roleId) : undefined;
  const [showLife, setShowLife] = useState<boolean>(true);
  const [danMsg, setDanMsg] = useState<string>("");
  if (!r1) {
    return (
      <section aria-label="成员详情">
        <h2>成员详情</h2>
        <p>未找到该成员（id={roleId || "未传"}）。</p>
        <p><button type="button" onClick={() => ctx.close()}>关闭</button></p>
      </section>
    );
  }
  const r3 = data.roleInfo3.objs[String(r1.id)];
  const realm = rosterRow(cfg, "lz_realm", num(r1.jinjie));
  const nextRealm = rosterRow(cfg, "lz_realm", num(r1.jinjie) + 1);
  const body = rosterRow(cfg, "lz_body", num(r1.body));
  const stamp = num(r1.stamp) ? rosterRow(cfg, "lz_stamp", num(r1.stamp)) : undefined;
  const peakRow = num(r1.peak) ? data.xFInfo.objs[String(r1.peak)] : undefined;
  const peakCfg = peakRow ? rosterRow(cfg, "lz_peak", num(peakRow.id)) : undefined;
  const att = getShowRoleAttInfo(data, { config: cfg, rng: { next: () => 0 } }, r1.id);
  const zi = generationCharOf(data, num(r1.tabId));
  const life = formatLifeRecords(data, cfg, r1.id);
  const anchorId = num(data.shijiaInfo.jzId) || num(data.shijiaInfo.firstId);
  const relToAnchor = anchorId && anchorId !== r1.id ? queryRelation(data, cfg, anchorId, r1.id) : null;
  const expNeed = nextRealm ? num(nextRealm.exp) : 0;
  const expPct = nextRealm ? Math.floor((num(r1.exp) / Math.max(1, expNeed)) * 100) : 100;
  const rows: Array<[string, string]> = [
    ["姓名", r1.xing + r1.ming],
    ["字辈", zi ? zi : "（无字辈）"],
    ["性别", sexText(num(r1.sex))],
    ["年龄", num(r1.age) + " 岁" + (num(r1.zhuyan) === 1 ? " · 已驻颜" : "")],
    ["辈分", "第 " + num(r1.tabId) + " 代"],
    ["境界", realm ? str(realm.name) : "境界#" + num(r1.jinjie)],
    ["升境进度", expNeed > 0 ? expPct + "%（" + num(r1.exp) + " / " + expNeed + "）" : "已至顶境或未入品"],
    ["天资", String(num(r1.tianz))],
    ["灵根", body ? str(body.name) : "灵根#" + num(r1.body)],
    ["印记", stamp ? str(stamp.name) : "尚未觉醒"],
    ["仙峰", num(r1.peak) === 0 ? "未入峰" : peakCfg ? str(peakCfg.name) : "仙峰#" + num(r1.peak)],
    ["修为（月增）", String(r3 ? num(r3.expDay) : 0)],
    ["月耗灵石", String(r3 ? num(r3.lsUse) : 0)],
    ["修炼状态", r3 ? xlText(num(r3.isXl)) : "—"],
    ["四维", "攻 " + num(att.att) + " · 命 " + num(att.hp) + " · 防 " + num(att.def) + " · 速 " + num(att.speed)],
    ["暗疾", String(num(r1.anji))],
  ];
  // 仙路子线：视图与成本为纯计算（不消耗随机），用固定桩 rng 仅满足统一 deps 签名；
  // 真正升阶（MemberDetail 仙路区块按钮）另用种子源走 upgradeDanThree 复刻 upEven。
  const subDeps = { config: cfg, rng: { next: () => 0 } };
  const subItems = sublineView(data, subDeps, r1.id);
  const danCost = danUpgradeCost(data, subDeps, r1.id);
  const canAffordDan = danCost ? checkConst(data, danCost) : false;
  const danKnown = subItems.some((it) => it.table === "lz_jiedan" && it.id > 0);
  const onUpgradeDan = (): void => {
    let msg = "";
    ctx.mutate(() => {
      const seed = stableDanSeed(data, r1.id, num(r1.jinjie), [num(r3?.danX), num(r3?.danW), num(r3?.danG)]);
      const res = upgradeDanThree(data, { config: cfg, rng: createSeededRandom(seed) }, r1.id);
      msg = res.text;
    });
    if (msg) setDanMsg(msg);
    ctx.refresh();
  };
  const gongfaIds = r3 ? (r3.gongfa ?? []) : [];
  return (
    <section aria-label="成员详情">
      <h2>成员详情</h2>
      <dl style={{ display: "grid", gridTemplateColumns: "110px 1fr", rowGap: 4 }}>
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt>{k}</dt>
            <dd style={{ margin: 0 }}>{v}</dd>
          </div>
        ))}
        <dt>功法槽</dt>
        <dd style={{ margin: 0 }}>
          {!r3 ? "暂无" : (r1.gongfaPos ?? []).map((slot, i) => {
            const gid = gongfaIds[slot];
            return <span key={i} style={{ marginRight: 8 }}>槽{i + 1}：{slot >= 0 && gid ? "功法#" + gid : "空"}</span>;
          })}
        </dd>
        <dt>称谓</dt>
        <dd style={{ margin: 0 }}>
          {relToAnchor ? "相对族长：" + relToAnchor.titleOfB + (relToAnchor.titleOfAFromB ? "（族长为其「" + relToAnchor.titleOfAFromB + "」）" : "") : "无可比血缘"}
        </dd>
      </dl>
      <div>
        <h3>仙路</h3>
        <ul>
          {subItems.map((it) => (
            <li key={it.key}>{it.label}：{it.name}（品阶 {it.grade} · 加成 {it.add} · 声望 {it.impetus}）</li>
          ))}
        </ul>
        {danCost ? (
          <p>
            结丹三子项可升阶：{resourceLabel(danCost[0])} × {danCost[1]}{" "}
            <button type="button" disabled={!canAffordDan} onClick={onUpgradeDan}>升阶</button>
            {canAffordDan ? "" : "（" + resourceLabel(danCost[0]) + "不足）"}
          </p>
        ) : danKnown ? (
          <p>结丹三子项已至最高品阶。</p>
        ) : (
          <p>尚未结丹，暂无可升阶项。</p>
        )}
        {danMsg ? <p>{danMsg}</p> : null}
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
        <button type="button" onClick={() => ctx.open("roster.rename", { roleId: r1.id })}>改名</button>
        <button type="button" onClick={() => setShowLife((s) => !s)}>{showLife ? "收起生平" : "展开生平"}</button>
        <button type="button" onClick={() => ctx.close()}>关闭</button>
      </div>
      {showLife ? (
        <div>
          <h3>生平</h3>
          {life.length === 0 ? <p>尚无生平记录。</p> : (
            <ol>
              {life.map((t, i) => <li key={i}>{t}</li>)}
            </ol>
          )}
        </div>
      ) : null}
    </section>
  );
}

export default MemberDetailView;
