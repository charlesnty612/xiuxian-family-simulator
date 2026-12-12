import { useState } from "react";
import type { ReactElement } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import {
  BAOWU_TYPES, addBaoRole, autoAssignBaowu, baowuGainPreview, baoTypeLabel,
  equippedBaowuOf, equippedIdOf, listBaowuStock, removeBaoRole, roleLianqiPercent, sellBaowu,
} from "../../core/baowu.js";
import { resourceLabel } from "../../core/resourceLabels.js";
import { findFamilyNoBaby } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";

/** 契约 §3 窗口上下文（照抄进本文件，不从 shell 导入）。 */
export interface BaowuWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

interface Hint {
  text: string;
  error: boolean;
}

const SORT_OPTIONS: Array<{ code: number; label: string }> = [
  { code: 1, label: "天资从高到低" },
  { code: 2, label: "境界从高到低" },
  { code: 3, label: "年龄从小到大" },
  { code: 4, label: "四维总和从高到低" },
];

function roleNameOf(data: SaveData, id: number): string {
  const r = data.roleInfo1.objs[String(id)];
  if (!r) return "#" + id;
  return (r.xing + r.ming) || ("#" + id);
}

/**
 * 宝物窗（装备组）：宝库列表 + 选中成员装备/卸装 + 一键分配 + 出售。
 * 所有写盘包在 ctx.mutate；操作结果统一走 hint 文案（成功/失败都有明确提示）。
 * 纯 Node 下 renderToString 不抛错：无 useEffect、无墙钟、无 DOM API。
 */
export function BaowuWindowView(props: { ctx: BaowuWindowCtx; deps: { config: GameConfig; rng: unknown } }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const st = deps as never;
  const stock = listBaowuStock(data, st);
  const members = findFamilyNoBaby(data);
  const [pickedRoleId, setPickedRoleId] = useState<number>(members[0]?.id ?? 0);
  const [sortCode, setSortCode] = useState<number>(Number(data.sortType.baowufpSort) || 1);
  const [hint, setHint] = useState<Hint>({ text: "", error: false });

  const activeId = members.some((m) => m.id === pickedRoleId) ? pickedRoleId : (members[0]?.id ?? 0);
  const activeMember = activeId > 0 ? data.roleInfo1.objs[String(activeId)] : undefined;
  const coef = activeId > 0 ? roleLianqiPercent(data, st, activeId) : 100;
  const equipped = activeId > 0 ? equippedBaowuOf(data, st, activeId) : [];
  const inUse = stock.reduce((n, s) => n + s.equipped.length, 0);

  const applyHint = (result: { ok: boolean; text: string }): void => {
    setHint({ text: result.text, error: !result.ok });
  };

  const doEquip = (baoId: number): void => {
    if (!(activeId > 0)) { setHint({ text: "请先选择一个成员。", error: true }); return; }
    ctx.mutate(() => {
      applyHint(addBaoRole(data, st, baoId, activeId));
      ctx.refresh();
    });
  };
  const doUnequip = (baoId: number): void => {
    ctx.mutate(() => {
      applyHint(removeBaoRole(data, st, baoId, activeId));
      ctx.refresh();
    });
  };
  const doSell = (baoId: number, count: number): void => {
    ctx.mutate(() => {
      applyHint(sellBaowu(data, st, baoId, count));
      ctx.refresh();
    });
  };
  const doAutoAssign = (): void => {
    ctx.mutate(() => {
      applyHint(autoAssignBaowu(data, st, sortCode));
      ctx.refresh();
    });
  };

  return (
    <section aria-label="宝物" data-testid="baowu-window">
      <h2>宝物</h2>
      <p>
        宝库 {stock.length} 种、在装 {inUse} 件；存活成员 {members.length} 人。
        神兵（1）与宝甲（2）按成员炼器系数放大四维，灵兽（3）与神火（4）直接加。
      </p>

      {hint.text ? (
        <p role="alert" aria-live="polite" style={{ color: hint.error ? "#b00020" : "#1b5e20", border: "1px solid #d8c", borderRadius: 6, padding: "6px 10px" }}>
          {hint.text}
        </p>
      ) : null}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label>
          分配顺序：{" "}
          <select value={sortCode} onChange={(e) => setSortCode(Number(e.target.value))}>
            {SORT_OPTIONS.map((o) => (<option key={o.code} value={o.code}>{o.label}</option>))}
          </select>
        </label>
        <button type="button" onClick={doAutoAssign} disabled={stock.length === 0 || members.length === 0}>
          一键分配
        </button>
        <button type="button" onClick={() => ctx.close()}>关闭</button>
      </div>

      <h3>选择成员</h3>
      {members.length === 0 ? (
        <p>族中暂无存活成员，宝物只能先存入宝库。</p>
      ) : (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select
            aria-label="装备目标成员"
            value={activeId}
            onChange={(e) => setPickedRoleId(Number(e.target.value))}
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {roleNameOf(data, m.id)}（{m.jinjie} 境 · 天资 {m.tianz}）
              </option>
            ))}
          </select>
          <span>炼器系数 {coef}%（仅神兵/宝甲生效）</span>
        </div>
      )}

      <h3>宝库</h3>
      {stock.length === 0 ? (
        <p>宝库空空如也；事件中获得的宝物会先入宝库，再从这里装备或出售。</p>
      ) : (
        stock.map((item) => {
          // roleId<=0 时按基准系数 100 展示原始差异；选中成员后显示乘系数后的实际值。
          const preview = baowuGainPreview(data, st, item.baoId, activeId);
          const shown = preview.filter((p) => p.value !== 0);
          const occupied = activeId > 0 ? equippedIdOf(data, activeId, item.type) > 0 : false;
          return (
            <article key={item.baoId} style={{ border: "1px solid #cbb", borderRadius: 8, padding: 10, marginTop: 8 }}>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
                <strong>{item.name}</strong>
                <span>{item.typeLabel} · {item.step} 阶 {item.pin} 品</span>
                <span>库存 {item.num} 件 · 在装 {item.equipped.length} · 可分配 {item.spare}</span>
                <span>
                  {item.awardType > 0 ? "出售每件得 " + resourceLabel(item.awardType) + "×" + item.awardAmount : "不可出售"}
                </span>
              </div>
              <p style={{ margin: "4px 0" }}>
                {(activeId > 0 ? "对 " + roleNameOf(data, activeId) + "：" : "基准（未选成员）：")
                  + (shown.length > 0 ? shown.map((p) => p.label + " +" + p.value).join("、") : "无属性加成")}
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => doEquip(item.baoId)}
                  disabled={activeId <= 0 || item.spare <= 0}
                  title={activeId <= 0 ? "请先选择成员" : item.spare <= 0 ? "库存已全部装备" : undefined}
                >
                  装备给{activeId > 0 ? roleNameOf(data, activeId) : "成员"}
                </button>
                <button type="button" onClick={() => doSell(item.baoId, 1)} disabled={item.num <= 0}>
                  出售 1 件
                </button>
                <button type="button" onClick={() => doSell(item.baoId, item.num)} disabled={item.num <= 0}>
                  出售全部（{item.num} 件）
                </button>
              </div>
              {occupied ? <p style={{ color: "#9a5b3c", margin: "4px 0 0" }}>该成员的{baoTypeLabel(item.type)}槽已被占用；如要换装请先在下方卸装。</p> : null}
            </article>
          );
        })
      )}

      <h3>已装备（{activeMember ? roleNameOf(data, activeId) : "未选成员"}）</h3>
      {activeId <= 0 ? (
        <p>选择成员后在此查看并卸装。</p>
      ) : (
        <div>
          {BAOWU_TYPES.map((type) => {
            const got = equipped.find((e) => e.type === type);
            return (
              <div key={type} style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
                <span style={{ width: 60 }}>{baoTypeLabel(type)}：</span>
                <span>{got ? got.name : "空"}</span>
                {got ? (
                  <button type="button" onClick={() => doUnequip(got.baoId)}>卸装</button>
                ) : null}
              </div>
            );
          })}
          {equipped.length === 0 ? <p>该成员尚未装备任何宝物。</p> : null}
        </div>
      )}
    </section>
  );
}

export default BaowuWindowView;
