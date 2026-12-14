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
import { beastArt } from "../assets/index.js";
import { ArtImg, EmptyState, Notice, Section, StatGrid, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { confirmAction, toast } from "../feedback/index.js";

/** 契约 §3 窗口上下文（照抄进本文件，不从 shell 导入）。 */
export interface BaowuWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
  /** 引导动作收口：动作类步骤完成后通知宿主推进（不命中则 no-op）。 */
  guideAction?: (signal: { windowId: string; eventType?: number; anchors: readonly string[] }) => void;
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

/** 宝物图键（纯函数）：lz_bao 行无 img 列时回落 baoId 走 beastArt 索引（缺项由 ArtImg 兜底）。 */
export function baowuImgOf(config: GameConfig, baoId: number): string {
  const row = config.row("lz_bao", baoId) as unknown as { img?: unknown } | undefined;
  const img = row?.img;
  return typeof img === "string" && img !== "" ? img : String(baoId);
}

export function baowuArtOf(config: GameConfig, item: { baoId: number }) {
  return beastArt(baowuImgOf(config, item.baoId));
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
    toast(result.text, result.ok ? "success" : "error");
    playSfx(result.ok ? "confirm" : "error");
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
  const doSell = async (baoId: number, count: number): Promise<void> => {
    const item = stock.find((s) => s.baoId === baoId);
    const gain = item && item.awardType > 0 ? resourceLabel(item.awardType) + "×" + item.awardAmount * count : "无";
    const yes = await confirmAction({
      title: "出售「" + (item?.name ?? "宝物") + "」×" + count + "？",
      body: "将获得 " + gain + "。出售后不可撤销。",
      danger: true,
      confirmLabel: "出售",
      cancelLabel: "取消",
    });
    if (!yes) { playSfx("cancel"); return; }
    ctx.mutate(() => {
      applyHint(sellBaowu(data, st, baoId, count));
      ctx.refresh();
    });
  };
  const doAutoAssign = (): void => {
    ctx.mutate(() => {
      const res = autoAssignBaowu(data, st, sortCode);
      applyHint(res);
      // 组3 第2步是动作步：确实分配成功（ok）才通知宿主推进，失败/无可分配不动引导。
      if (res.ok) ctx.guideAction?.({ windowId: "baowu.baowu", anchors: ["baowu-auto-assign"] });
      ctx.refresh();
    });
  };

  return (
    <section aria-label="宝物" data-testid="baowu-window" className="wx-stack">
      <StatGrid
        columns={3}
        items={[
          { label: "宝库", value: stock.length + " 种" },
          { label: "在装", value: inUse + " 件" },
          { label: "存活成员", value: members.length + " 人" },
        ]}
      />

      <Notice tone="info">神兵与宝甲按成员炼器系数放大四维，灵兽与神火直接加。</Notice>

      {hint.text ? <Notice tone={hint.error ? "error" : "success"}>{hint.text}</Notice> : null}

      <div className="wx-eco-toolbar">
        <label className="wx-eco-sort">
          分配顺序
          <select value={sortCode} onChange={(e) => setSortCode(Number(e.target.value))}>
            {SORT_OPTIONS.map((o) => (<option key={o.code} value={o.code}>{o.label}</option>))}
          </select>
        </label>
        <WxButton
          variant="primary"
          guideId="baowu-auto-assign"
          onClick={doAutoAssign}
          disabled={stock.length === 0 || members.length === 0}
          disabledReason={stock.length === 0 ? "宝库空空如也，没有可分配的宝物" : members.length === 0 ? "族中暂无存活成员可分配" : undefined}
        >
          一键分配
        </WxButton>
      </div>

      <Section title="选择成员" collapsible={false}>
        {members.length === 0 ? (
          <EmptyState title="族中暂无存活成员" description="宝物只能先存入宝库。" />
        ) : (
          <div className="wx-eco-member-select">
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
            <span className="wx-muted">炼器系数 {coef}%（仅神兵/宝甲生效）</span>
          </div>
        )}
      </Section>

      <Section title="宝库" collapsible={false}>
        {stock.length === 0 ? (
          <EmptyState title="宝库空空如也" description="事件中获得的宝物会先入宝库，再从这里装备或出售。" />
        ) : (
          <div className="wx-stack-sm">
            {stock.map((item) => {
              // roleId<=0 时按基准系数 100 展示原始差异；选中成员后显示乘系数后的实际值。
              const preview = baowuGainPreview(data, st, item.baoId, activeId);
              const shown = preview.filter((p) => p.value !== 0);
              const occupied = activeId > 0 ? equippedIdOf(data, activeId, item.type) > 0 : false;
              return (
                <article key={item.baoId} className="wx-eco-card">
                  <div className="wx-eco-row">
                    <ArtImg art={baowuArtOf(deps.config, item)} alt={item.name} className="wx-eco-row-art" />
                    <div className="wx-eco-card-head-main">
                      <h3 className="wx-eco-card-title">{item.name}</h3>
                      <p className="wx-eco-card-desc">
                        {item.typeLabel} · {item.step} 阶 {item.pin} 品 · 库存 {item.num} 件 · 在装 {item.equipped.length} · 可分配 {item.spare}
                      </p>
                      <p className="wx-eco-row-sub">
                        {item.awardType > 0 ? "出售每件得 " + resourceLabel(item.awardType) + "×" + item.awardAmount : "不可出售"}
                      </p>
                    </div>
                  </div>
                  <p className="wx-muted">
                    {(activeId > 0 ? "对 " + roleNameOf(data, activeId) + "：" : "基准（未选成员）：")
                      + (shown.length > 0 ? shown.map((p) => p.label + " +" + p.value).join("、") : "无属性加成")}
                  </p>
                  <div className="wx-eco-row-actions">
                    <WxButton
                      size="sm"
                      variant="secondary"
                      onClick={() => doEquip(item.baoId)}
                      disabled={activeId <= 0 || item.spare <= 0}
                      disabledReason={activeId <= 0 ? "请先选择成员" : item.spare <= 0 ? "库存已全部装备" : undefined}
                    >
                      装备给{activeId > 0 ? roleNameOf(data, activeId) : "成员"}
                    </WxButton>
                    <WxButton variant="danger" size="sm" onClick={() => { void doSell(item.baoId, 1); }} disabled={item.num <= 0} disabledReason={item.num <= 0 ? "库存已空" : undefined}>
                      出售 1 件
                    </WxButton>
                    <WxButton variant="danger" size="sm" onClick={() => { void doSell(item.baoId, item.num); }} disabled={item.num <= 0} disabledReason={item.num <= 0 ? "库存已空" : undefined}>
                      出售全部（{item.num} 件）
                    </WxButton>
                  </div>
                  {occupied ? <Notice tone="warn">该成员的{baoTypeLabel(item.type)}槽已被占用；如要换装请先在下方卸装。</Notice> : null}
                </article>
              );
            })}
          </div>
        )}
      </Section>

      <Section title={"已装备（" + (activeMember ? roleNameOf(data, activeId) : "未选成员") + "）"} collapsible={false}>
        {activeId <= 0 ? (
          <p className="wx-muted">选择成员后在此查看并卸装。</p>
        ) : (
          <div className="wx-stack-sm">
            {BAOWU_TYPES.map((type) => {
              const got = equipped.find((e) => e.type === type);
              return (
                <div key={type} className="wx-eco-row">
                  <span className="wx-eco-row-main">{baoTypeLabel(type)}：{got ? got.name : "空"}</span>
                  {got ? <WxButton size="sm" variant="ghost" onClick={() => doUnequip(got.baoId)}>卸装</WxButton> : null}
                </div>
              );
            })}
            {equipped.length === 0 ? <p className="wx-muted">该成员尚未装备任何宝物。</p> : null}
          </div>
        )}
      </Section>
    </section>
  );
}

export default BaowuWindowView;
