import type { ReactElement } from "react";
import type { GameConfig } from "../../core/configRuntime.js";
import { listProps, resourceName, sellProp } from "../../core/propStore.js";
import type { EconomyWindowCtx } from "./EstateWindow.js";

/** 库房窗：奇物/尸体只能卖或祭（无直接使用路径）；出售可选 1 件或全部。 */
export function KuFangWindowView(props: { ctx: EconomyWindowCtx; deps: { config: GameConfig; rng: unknown } }): ReactElement {
  const { ctx, deps } = props;
  const data = ctx.data;
  const rows = listProps(data, deps.config);
  const qiwu = rows.filter((r) => r.type === 1);
  const corpses = rows.filter((r) => r.type === 2);
  const renderRow = (r: (typeof rows)[number]) => (
    <div key={r.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <span>{r.name}（品阶 {r.grade} · 库存 {r.num}）</span>
      <span>出售 {r.sell ? resourceName(r.sell[0]) + "×" + r.sell[1] + "/件" : "不可售"}</span>
      <button disabled={!r.sell} onClick={() => ctx.mutate(() => { sellProp(data, deps.config, r.id, 1); ctx.refresh(); })}>出售 1 件</button>
      <button disabled={!r.sell || r.num <= 1} onClick={() => ctx.mutate(() => { sellProp(data, deps.config, r.id, r.num); ctx.refresh(); })}>出售全部（{r.num} 件）</button>
    </div>
  );
  return (
    <section aria-label="库房">
      <h2>库房</h2>
      <p>奇物与猎兽尸体只能出售或供奉图腾，没有直接服用的路径。库存行数 {Object.keys(data.kfInfo.objs).length}。</p>
      {/*
        P2-C 收口：本窗文案承诺「可以供奉图腾」，但原先没有通往图腾窗的入口，玩家只能自己回功能栏找，
        属于空承诺。这里补一个直达按钮（奇物为空时禁用并给原因），点开的是既有 economy.totem 窗口。
      */}
      <p>
        <button
          type="button"
          disabled={qiwu.length === 0}
          title={qiwu.length === 0 ? "库房暂无奇物可供奉" : "打开图腾窗进行奇物祭供奉"}
          onClick={() => ctx.open("economy.totem")}
        >
          去图腾供奉（{qiwu.length} 种奇物）
        </button>
        {qiwu.length === 0 ? <span style={{ marginLeft: 8, color: "#8a7a52", fontSize: 12 }}>（库房暂无奇物可供奉）</span> : null}
      </p>
      <h3>奇物（{qiwu.length} 种）</h3>
      {qiwu.length === 0 ? <p>暂无奇物库存。</p> : qiwu.map(renderRow)}
      <h3>尸体（{corpses.length} 种）</h3>
      {corpses.length === 0 ? <p>暂无尸体库存（猎兽系统上线后获得）。</p> : corpses.map(renderRow)}
      <p><button onClick={() => ctx.close()}>关闭</button></p>
    </section>
  );
}

export default KuFangWindowView;
