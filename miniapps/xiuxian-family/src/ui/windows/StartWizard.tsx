
/**
 * 开局三页向导（roster.startWizard，契约固定 id）：
 * 页一 老祖预览（姓名/年龄/天资/灵根/境界/印记/仙峰，可换一批、改姓、改名）
 * 页二 字辈（20 代一字，逐字可改，可随机、可跳过）
 * 页三 图腾三选一（201/202/203），选定后落初始功法池并置 guideId=1000。
 * 全部经 roster.ts 纯函数落盘；窗口层负责 paused/close 等横切面，本组件不碰存储。
 *
 * 表现口径：首屏立绘与关键属性前置，次要项进分组；按钮统一 WxButton；
 * 标题条由外壳承载，正文不自绘标题与关闭钮。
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
import {
  Avatar,
  Card,
  DescList,
  Notice,
  StickyFooter,
  WxButton,
  type DescItem,
} from "../components/index.js";
import type { AvatarRoleInput } from "../assets/index.js";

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

/**
 * 页一老祖头像的角色入参（原作依据：WKaishi1.showPage1 里
 * `F={buwei:P,sex:o,stage:X,embryonic:0}; this.showPren("Pren",F,this.pag1)`，
 * 其中 `o=window.sex||e.sex`、`X=u.xxGtStage(f,!1)`）。
 *
 * 变体口径（原作依据）：立绘外观由 **buwei 十部位** 决定——原作 `showPage1` 抽 `P` 后正是
 * 把它塞进 `showPren("Pren", {buwei:P,…})` 换装的。本地没有部位槽位，只把十格之和折成
 * v1–v3 三档，仍由「这个角色自己的 buwei」决定，与成员 id 无关。
 *
 * 注意：预览必须把本批抽到的 buwei 一并传进来（只传 sex/age 会退化成 id 口径而与成员行不一致）。
 */
export function previewAvatarRole(
  preview: Pick<AncestorPreview, "sex" | "age" | "buwei">,
): AvatarRoleInput {
  return {
    id: 0,
    sex: preview.sex,
    age: preview.age,
    zhuyan: 0,
    embryonic: 0,
    buwei: preview.buwei,
  };
}

const STEP_LABELS: Record<number, string> = { 1: "老祖", 2: "字辈", 3: "图腾" };

/** 默认字辈表的固定种子（页二初始值与「沿用默认并继续」共用，保证两处口径一致）。 */
const DEFAULT_GEN_SEED = 777;
/** 「一键随机字辈」每次点按的种子步长（与「换一页字辈」的 seed+31 错开，保证真的换新表）。 */
const RANDOM_GEN_STEP = 7919;

export function StartWizardView(props: { ctx: RosterWindowCtx }): ReactElement {
  const { ctx } = props;
  const data = ctx.data;
  const cfg = defaultGameConfig;
  // 预览用固定种子起步以保证首帧渲染确定；换一批时播种递增。
  const [seed, setSeed] = useState<number>(() => 20261212);
  // 半途档续做：页一落盘后 jzId 已指向真实成员，刷新重进向导不再让玩家重选老祖（createAncestor 本就幂等），
  // 直接从页二（字辈）续做，避免「已有老祖还要再点一次确认」的迷惑。
  const existingAncestor = data.shijiaInfo.jzId ? getRole1(data, num(data.shijiaInfo.jzId)) : undefined;
  const [page, setPage] = useState<number>(() => (existingAncestor ? 2 : 1));
  const preview = useMemo<AncestorPreview>(() => rollAncestor(cfg, createSeededRandom(seed)), [cfg, seed]);
  const [xing, setXing] = useState<string>("");
  const [ming, setMing] = useState<string>("");
  const [gen, setGen] = useState<string[]>(() => rollGeneration(cfg, createSeededRandom(DEFAULT_GEN_SEED)));
  const [genSeed, setGenSeed] = useState<number>(DEFAULT_GEN_SEED);
  const [genTouched, setGenTouched] = useState<boolean>(false);
  const [err, setErr] = useState<string>("");

  const effXing = xing.trim() ? xing : preview.xing;
  const effMing = ming.trim() ? ming : preview.ming;
  const nameCheck = checkQinzuName(effXing, effMing);
  const flair = findFlairByTianz(cfg, preview.tianz);
  const totemPool = useMemo(() => totemChoices(cfg), [cfg]);
  // 页一立绘：只由「本批抽到的性别/年龄/buwei」决定——换一批重抽 buwei 必换图，
  // 改姓改名不动 buwei 故不换脸；确认后成员行带着同一份 buwei，家谱与详情同脸。
  const avatarRole = previewAvatarRole(preview);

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
      // 头像同脸的关键：把**预览用的那份 buwei**（及 sex/age/stage）原样交给 createAncestor，
      // 它会一并写进成员行；成员行的 avatarForRole 于是按同一 buwei 取到同一变体。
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

  /**
   * V2 §3.3 开局提速：
   * - 「一键随机字辈」：每次点都换新种子重抽（区别于「换一页字辈」的固定种子）；
   * - 「沿用默认并继续」：直接提交默认字辈表（DEFAULT_GEN_SEED），不再逐字校验外的额外操作。
   * 两条都不改 commitGeneration 的落盘口径，只少让玩家打字。
   */
  const rollGenWith = (nextSeed: number): void => {
    setGenSeed(nextSeed);
    setGen(rollGeneration(cfg, createSeededRandom(nextSeed)));
    setGenTouched(true);
    setErr("");
  };

  const confirmGenDefault = (): void => {
    const chars = generationCharsFromInputs(rollGeneration(cfg, createSeededRandom(DEFAULT_GEN_SEED)));
    ctx.mutate(() => commitGeneration(data, chars));
    setGen(chars);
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

  const page1Items: DescItem[] = [
    { label: "姓名", value: effXing + effMing + "（姓式：" + (FORM_NAMES[preview.form] ?? "—") + "）" },
    { label: "年龄", value: preview.age + " 岁" },
    { label: "天资", value: num(preview.tianz) },
    { label: "修为速度", value: num(flair ? flair.exp : 0) },
    { label: "灵根", value: preview.bodyRow ? str(preview.bodyRow.name) : preview.body > 0 ? "灵根（暂无资料）" : "暂无灵根" },
    { label: "境界", value: preview.realmRow ? str(preview.realmRow.name) : "境界#" + preview.jinjie },
    { label: "印记", value: preview.stampRow ? str(preview.stampRow.name) : "印记#" + preview.stampId },
    { label: "初始仙峰", value: preview.peakRow ? str(preview.peakRow.name) : "仙峰#" + preview.peakId },
  ];

  return (
    <section aria-label="开局建族" className="wx-stack wx-mbr-wizard" data-guide-id="wizard-root">
      <p className="wx-mbr-step wx-muted">第 {page} / 3 页 · {STEP_LABELS[page]}</p>
      {err ? <Notice tone="error" title={err} /> : null}

      {page === 1 ? (
        <>
          <Card tone="flat" padding="sm">
            <div className="wx-wizard-p1">
              <div className="wx-wizard-portrait">
                <Avatar
                  role={avatarRole}
                  size={140}
                  alt={effXing + effMing}
                  className="wx-wizard-portrait-img"
                />
              </div>
              <DescList dense items={page1Items} className="wx-wizard-facts" />
            </div>
          </Card>

          <div className="wx-mbr-name-row">
            <label className="wx-mbr-field">
              <span className="wx-mbr-field-label">姓</span>
              <input aria-label="老祖姓" value={xing} placeholder={preview.xing} onChange={(e) => setXing(e.target.value)} maxLength={2} />
            </label>
            <label className="wx-mbr-field">
              <span className="wx-mbr-field-label">名</span>
              <input aria-label="老祖名" value={ming} placeholder={preview.ming} onChange={(e) => setMing(e.target.value)} maxLength={3} />
            </label>
            <WxButton variant="secondary" onClick={reroll}>换一批</WxButton>
          </div>

          {!nameCheck.ok ? <Notice tone="error" title={nameCheck.message} /> : null}
          {existingAncestor ? (
            <Notice tone="info">存档已有老祖：{existingAncestor.xing}{existingAncestor.ming}（确认将复用现有老祖，不会重复建人）。</Notice>
          ) : null}

          <StickyFooter>
            <WxButton
              variant="primary"
              data-guide-id="wizard-next"
              data-testid="wizard-next"
              disabled={!nameCheck.ok}
              disabledReason={nameCheck.ok ? undefined : nameCheck.message}
              onClick={confirmAncestor}
            >
              确认老祖，立字辈
            </WxButton>
          </StickyFooter>
        </>
      ) : null}

      {page === 2 ? (
        <>
          <Notice tone="info">为后世二十代各取一字作字辈（可逐字改；跳过则子嗣不带字辈）。</Notice>
          {/* V2 §3.3 开局提速：不想逐字填的玩家可以一键随机或直接沿用默认。 */}
          <div className="wx-mbr-gen-quick" data-testid="wizard-gen-quick">
            <WxButton variant="secondary" data-testid="wizard-gen-random" onClick={() => rollGenWith(genSeed + RANDOM_GEN_STEP)}>
              一键随机字辈
            </WxButton>
            <WxButton variant="secondary" data-testid="wizard-gen-default" onClick={confirmGenDefault}>
              沿用默认并继续
            </WxButton>
          </div>
          <div className="wx-mbr-gen-grid">
            {DAI_NAMES.map((dai, i) => (
              <label key={dai} className="wx-mbr-gen-field">
                <span>{dai}</span>
                <input
                  aria-label={dai + "字辈"}
                  value={gen[i] ?? ""}
                  maxLength={1}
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
          {genTouched ? <p className="wx-muted">字辈预览：{gen.join(" · ") || "（空）"}</p> : null}
          <StickyFooter>
            <WxButton variant="secondary" onClick={() => rollGenWith(seed + 31)}>换一页字辈</WxButton>
            <WxButton variant="ghost" onClick={() => confirmGen(true)}>跳过字辈</WxButton>
            <WxButton variant="primary" data-guide-id="wizard-next-gen" onClick={() => confirmGen(false)}>确认字辈</WxButton>
          </StickyFooter>
        </>
      ) : null}

      {page === 3 ? (
        <>
          <Notice tone="info">选一座家族图腾（选定后按该池预解锁初始功法）。</Notice>
          <div className="wx-wizard-totems" data-testid="wizard-totems">
            {totemPool.map((t) => (
              <article key={num(t.id)} className="wx-wizard-totem" data-testid={"wizard-totem-" + num(t.id)}>
                <h3>{str(t.name)}</h3>
                <p>{str(t.des1)}</p>
                <p>{str(t.des2)}</p>
                <WxButton variant="secondary" data-guide-id="wizard-totem" onClick={() => pickTotem(num(t.id))}>
                  选定{str(t.name)}
                </WxButton>
              </article>
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

export default StartWizardView;
