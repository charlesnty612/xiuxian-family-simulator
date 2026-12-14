import type { ReactElement } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import { listProps, resourceName, sellProp } from "../../core/propStore.js";
import type { EconomyWindowCtx } from "./EstateWindow.js";
import { beastArt, iconForOpen } from "../assets/index.js";
import { ArtImg, EmptyState, ScrollRegion, Section, StatGrid, WxButton } from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { confirmAction, toast } from "../feedback/index.js";

/** 库房窗：奇物/尸体只能卖或祭（无直接使用路径）；出售二次确认（confirmAction）。 */
export interface KufangSellRequest {
  propId: number;
  name: string;
  count: number;
  gainText: string;
}

/** 出售确认文案（纯函数）：标题/正文由调用方传入 confirmAction，便于单测。 */
export function kufangSellConfirmText(req: KufangSellRequest): { title: string; body: string } {
  return {
    title: "出售「" + req.name + "」×" + req.count + "？",
    body: "将获得 " + req.gainText + "。出售后不可撤销；库存将减少 " + req.count + " 件。",
  };
}

/** 道具图映射（纯函数）：尸体(type2) 走 beastArt(img)，奇物(type1) 的 img 为 0 走功能图标兜底。 */
export function kufangPropArt(row: { type: number; img?: unknown }) {
  const img = row.img;
  if (row.type === 2 && typeof img === "string" && img !== "") return beastArt(img);
  if (typeof img === "string" && img !== "") return beastArt(img);
  return iconForOpen(100002);
}

export function KuFangWindowView(props: { ctx: EconomyWindowCtx; deps: { config: GameConfig; rng: unknown } }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const rows = listProps(data, deps.config);
  const qiwu = rows.filter((r) => r.type === 1);
  const corpses = rows.filter((r) => r.type === 2);
  const tableRowOf = (id: number) =>
    deps.config.row("lz_prop", id) as unknown as { img?: unknown } | undefined;

  const doSell = async (r: (typeof rows)[number], count: number) => {
    const gainText = r.sell ? resourceName(r.sell[0]) + "×" + r.sell[1] * count : "无";
    const t = kufangSellConfirmText({ propId: r.id, name: r.name, count, gainText });
    const yes = await confirmAction({ title: t.title, body: t.body, danger: true, confirmLabel: "出售", cancelLabel: "取消" });
    if (!yes) {
      playSfx("cancel");
      return;
    }
    let ok = false;
    let text = "";
    ctx.mutate(() => {
      const res = sellProp(data, deps.config, r.id, count);
      ok = res.ok;
      text = res.ok && res.gained
        ? "已出售「" + r.name + "」×" + count + "，获得 " + resourceName(res.gained[0]) + "×" + res.gained[1] + "。"
        : (res.reason ?? "出售失败。");
      ctx.refresh();
    });
    toast(text, ok ? "success" : "error");
    playSfx(ok ? "award" : "error");
  };

  const renderRow = (r: (typeof rows)[number]) => (
    <div key={r.id} className="wx-eco-row" data-testid={"kufang-row-" + r.id}>
      <ArtImg art={kufangPropArt({ type: r.type, img: tableRowOf(r.id)?.img })} alt={r.name} className="wx-eco-row-art" />
      <span className="wx-eco-row-main">{r.name}（品阶 {r.grade} · 库存 {r.num}）</span>
      <span className="wx-eco-row-sub">{r.sell ? "出售 " + resourceName(r.sell[0]) + "×" + r.sell[1] + "/件" : "不可售"}</span>
      <span className="wx-eco-row-actions">
        <WxButton
          variant="secondary"
          size="sm"
          disabled={!r.sell}
          disabledReason={!r.sell ? "该道具不可出售（没有出售价）" : undefined}
          onClick={() => { void doSell(r, 1); }}
        >
          出售 1 件
        </WxButton>
        <WxButton
          variant="danger"
          size="sm"
          disabled={!r.sell || r.num <= 1}
          disabledReason={!r.sell ? "该道具不可出售（没有出售价）" : r.num <= 1 ? "库存仅 " + r.num + " 件，用「出售 1 件」即可" : undefined}
          onClick={() => { void doSell(r, r.num); }}
        >
          出售全部（{r.num} 件）
        </WxButton>
      </span>
    </div>
  );

  return (
    <section aria-label="库房" data-testid="kufang-window" className="wx-stack">
      <StatGrid
        columns={3}
        items={[
          { label: "库存种类", value: String(rows.length) },
          { label: "奇物", value: qiwu.length + " 种" },
          { label: "猎兽尸体", value: corpses.length + " 种" },
        ]}
      />

      <div className="wx-eco-toolbar">
        <WxButton
          variant="secondary"
          disabled={qiwu.length === 0}
          disabledReason={qiwu.length === 0 ? "库房暂无奇物可供奉" : undefined}
          onClick={() => ctx.open("economy.totem")}
        >
          去图腾供奉（{qiwu.length} 种奇物）
        </WxButton>
      </div>

      <Section title="奇物" collapsible={false} extra={qiwu.length + " 种"}>
        {qiwu.length === 0 ? (
          <EmptyState title="暂无奇物库存" description="奇物来自家族事件与商人交易，取得后可在此供奉图腾。" />
        ) : (
          <ScrollRegion testId="kufang-qiwu-scroll">
            <div className="wx-eco-rows">{qiwu.map(renderRow)}</div>
          </ScrollRegion>
        )}
      </Section>

      <Section title="尸体" collapsible={false} extra={corpses.length + " 种"}>
        {corpses.length === 0 ? (
          <EmptyState title="暂无尸体库存" description="猎兽开启后可获得尸体，带回库房后在此出售或处置。" />
        ) : (
          <ScrollRegion testId="kufang-corpse-scroll">
            <div className="wx-eco-rows">{corpses.map(renderRow)}</div>
          </ScrollRegion>
        )}
      </Section>
    </section>
  );
}

export default KuFangWindowView;
