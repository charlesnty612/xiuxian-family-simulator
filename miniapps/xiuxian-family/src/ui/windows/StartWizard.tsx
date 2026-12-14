
/**
 * 开局三页向导（roster.startWizard，契约固定 id）：
 * 页一 老祖预览（姓名/年龄/天资/灵根/境界/印记/仙峰，可换一批、改姓、改名）
 * 页二 字辈（20 代一字，逐字可改，可随机、可跳过）
 * 页三 图腾三选一（201/202/203），选定后落初始功法池并置 guideId=1000。
 * 全部经 roster.ts 纯函数落盘；窗口层负责 paused/close 等横切面，本组件不碰存储。
 * P3-G：只加表现层类名（wx-*，由 A 线样式提供）与 data-guide-id 锚点，三页业务与 data-testid 不变。
 */
import { useMemo, useState } from "react";
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import {
  checkQinzuName,
  checkZibeiChar,
  commitGeneration,
  completeOpening,
  createAncestor,
  rollAncestor,
  rollGeneration,
  totemChoices,
  type AncestorPreview,
} from "../../core/roster.js";
import { getRole1, findFlairByTianz } from "../../core/settlement.js";

export interface RosterWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

const DAI_NAMES = [
  "一代", "二代", "三代", "四代", "五代", "六代", "七代", "八代", "九代", "十代",
  "十一代", "十二代", "十三代", "十四代", "十五代", "十六代", "十七代", "十八代", "十九代", "二十代",
];
const FORM_NAMES: Record<number, string> = { 1: "随父姓", 2: "随母姓", 3: "随自己姓" };

/**
 * 字辈提交口径（原作 WKaishi1.showPage2）：逐代收集成整表后赋 shijiaInfo.zibei，
 * 不过滤空位。generationCharOf 按下标取字，空位必须以空串留位，
 * 否则清空某代后其后各代整体前移错代。
 */
export function generationCharsFromInputs(gen: readonly string[]): string[] {
  return gen.map((c) => c.trim());
}

export function StartWizardView(props: { ctx: RosterWindowCtx }): ReactElement {
  const { ctx } = props;
  const data = ctx.data;
  const cfg = defaultGameConfig;
  // 预览用固定种子起步以保证首帧渲染确定；换一批时播种递增。
  const [seed, setSeed] = useState<number>(() => 20261212);
  const [page, setPage] = useState<number>(1);
  const preview = useMemo<AncestorPreview>(() => rollAncestor(cfg, createSeededRandom(seed)), [cfg, seed]);
  const [xing, setXing] = useState<string>("");
  const [ming, setMing] = useState<string>("");
  const [gen, setGen] = useState<string[]>(() => rollGeneration(cfg, createSeededRandom(777)));
  const [genTouched, setGenTouched] = useState<boolean>(false);
  const [err, setErr] = useState<string>("");

  const effXing = xing.trim() ? xing : preview.xing;
  const effMing = ming.trim() ? ming : preview.ming;
  const nameCheck = checkQinzuName(effXing, effMing);
  const flair = findFlairByTianz(cfg, preview.tianz);
  const totemPool = useMemo(() => totemChoices(cfg), [cfg]);
  const existingAncestor = data.shijiaInfo.jzId ? getRole1(data, num(data.shijiaInfo.jzId)) : undefined;

  const reroll = (): void => {
    setSeed((s) => s + 1);
    setXing("");
    setMing("");
    setErr("");
  };

  const confirmAncestor = (): void => {
    const chk = checkQinzuName(effXing, effMing);
    if (!chk.ok) {
      setErr(chk.message);
      return;
    }
    ctx.mutate(() => {
      createAncestor(data, { config: cfg, rng: createSeededRandom(seed + 99991) }, { ...preview, xing: effXing, ming: effMing });
    });
    setPage(2);
    setErr("");
  };

  const confirmGen = (skip: boolean): void => {
    const chars = skip ? [] : generationCharsFromInputs(gen);
    // 逐字校验：有字才验（空位保留为空串留位，不前移）；提示下标即真实代数。
    for (let i = 0; i < chars.length; i++) {
      if (!chars[i]) continue;
      const chk = checkZibeiChar(chars[i] as string);
      if (!chk.ok) {
        setErr("第" + (i + 1) + "代字辈：" + chk.message);
        return;
      }
    }
    ctx.mutate(() => commitGeneration(data, chars));
    setGenTouched(true);
    setPage(3);
    setErr("");
  };

  const pickTotem = (totemId: number): void => {
    ctx.mutate(() => {
      completeOpening(data, { config: cfg, rng: createSeededRandom(seed + 555) }, totemId);
    });
    ctx.close();
  };

  return (
    <section aria-label="开局建族" className="wx-wizard" data-guide-id="wizard-root">
      <h2>开局建族</h2>
      <p>第 {page} / 3 页{page === 1 ? " · 老祖" : page === 2 ? " · 字辈" : " · 图腾"}</p>
      {err ? <p role="alert" style={{ color: "#9a3b2e" }}>{err}</p> : null}
      {page === 1 ? (
        <div>
          <dl style={{ display: "grid", gridTemplateColumns: "110px 1fr", rowGap: 4 }}>
            <dt>姓名</dt>
            <dd>
              {effXing}
              {effMing}
              <span>（姓式：{FORM_NAMES[preview.form] ?? "—"}）</span>
            </dd>
            <dt>年龄</dt><dd>{preview.age} 岁</dd>
            <dt>天资</dt><dd>{preview.tianz}</dd>
            <dt>修为速度</dt><dd>{flair ? num(flair.exp) : 0}</dd>
            <dt>灵根</dt><dd>{preview.bodyRow ? str(preview.bodyRow.name) : preview.body > 0 ? "灵根（暂无资料）" : "暂无灵根"}</dd>
            <dt>境界</dt><dd>{preview.realmRow ? str(preview.realmRow.name) : "境界#" + preview.jinjie}</dd>
            <dt>印记</dt><dd>{preview.stampRow ? str(preview.stampRow.name) : "印记#" + preview.stampId}</dd>
            <dt>初始仙峰</dt><dd>{preview.peakRow ? str(preview.peakRow.name) : "仙峰#" + preview.peakId}</dd>
          </dl>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <label>姓 <input aria-label="老祖姓" value={xing} placeholder={preview.xing} onChange={(e) => setXing(e.target.value)} maxLength={2} /></label>
            <label>名 <input aria-label="老祖名" value={ming} placeholder={preview.ming} onChange={(e) => setMing(e.target.value)} maxLength={3} /></label>
            <button type="button" className="wx-btn" onClick={reroll}>换一批</button>
          </div>
          {!nameCheck.ok ? <p style={{ color: "#9a3b2e" }}>{nameCheck.message}</p> : null}
          {existingAncestor ? <p>存档已有老祖：{existingAncestor.xing}{existingAncestor.ming}（确认将复用现有老祖，不会重复建人）。</p> : null}
          <p>
            <button
              type="button"
              className="wx-btn wx-btn-primary"
              data-guide-id="wizard-next"
              data-testid="wizard-next"
              disabled={!nameCheck.ok}
              onClick={confirmAncestor}
            >
              确认老祖，立字辈
            </button>
          </p>
        </div>
      ) : null}
      {page === 2 ? (
        <div>
          <p>为后世二十代各取一字作字辈（可逐字改；跳过则子嗣不带字辈）。</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 6 }}>
            {DAI_NAMES.map((dai, i) => (
              <label key={dai} style={{ display: "flex", gap: 4, alignItems: "center" }}>
                <span>{dai}</span>
                <input
                  aria-label={dai + "字辈"}
                  value={gen[i] ?? ""}
                  maxLength={1}
                  style={{ width: 36 }}
                  onChange={(e) => {
                    const next = [...gen];
                    next[i] = e.target.value;
                    setGen(next);
                    setGenTouched(true);
                  }}
                />
              </label>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <button type="button" className="wx-btn" onClick={() => { setGen(rollGeneration(cfg, createSeededRandom(seed + 31))); setGenTouched(true); }}>换一页字辈</button>
            <button type="button" className="wx-btn wx-btn-primary" data-guide-id="wizard-next-gen" onClick={() => confirmGen(false)}>确认字辈</button>
            <button type="button" className="wx-btn" onClick={() => confirmGen(true)}>跳过字辈</button>
          </div>
          {genTouched ? <p>字辈预览：{gen.join(" · ") || "（空）"}</p> : null}
        </div>
      ) : null}
      {page === 3 ? (
        <div>
          <p>选一座家族图腾（选定后按该池预解锁初始功法）。</p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            {totemPool.map((t) => (
              <article key={num(t.id)} style={{ border: "1px solid #cbb", borderRadius: 8, padding: 10, maxWidth: 220 }}>
                <h3 style={{ marginTop: 0 }}>{str(t.name)}</h3>
                <p>{str(t.des1)}</p>
                <p>{str(t.des2)}</p>
                <button type="button" className="wx-btn wx-btn-primary" data-guide-id="wizard-totem" onClick={() => pickTotem(num(t.id))}>选定{str(t.name)}</button>
              </article>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default StartWizardView;
