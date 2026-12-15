/**
 * 战斗窗（battle.zhandou）：`battleContract.openZhandou` 的落地。
 *
 * 原文依据（只读反编译 modules/WZhandou.ts）：
 * - `WZhandou.init`：type=3（武比）敌方按 getShowRoleAttInfo + liandan 加成，其余 type 敌方按
 *   zhifu 削弱且每维下限 1；`this.rolePos = t.pos || {}`。
 * - `WZhandou.initAllData`：我方阵位 seq 经 roleAtk 映射到展示站位（1->4,2->5,3->6,4->1,5->2,6->3）。
 * - `WZhandou.startAtk / checkisOver`：逐次出手、死者退场、一方全灭即终局、curHuihe>240 判负。
 * - `WZhandou.fun(isWin, {enemy, role})`：终局只回传我方胜负与死亡列表，不写业务存档。
 *
 * 本地差异（登记进回传）：原作在 checkisOver 终局时立刻调 fun；本实现按 P2 契约改为
 * 「玩家关闭时」回调 onFinish，且只回调一次（重复点击 / 无回调都安全）；窗口卸载时兜底
 * 再走一次同一道一次性闸门，确保经外壳关闭钮收尾也能结算。
 *
 * 窗口本身不写业务存档：收服 / 剿灭 / 掉宝 / 称号积分一律由发起方的 onFinish 闭包落盘。
 * 交互逻辑抽成导出的纯函数（zhandouModel / battleSnapshot / actionLine / createFinishGate），
 * 组件只负责把它们接到按钮上——本仓无 jsdom，单测直接测纯函数。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { createSeededRandom } from "../../core/random.js";
import type { SettlementDeps } from "../../core/settlement.js";
import type { SaveData } from "../../core/types.js";
import {
  MAX_BATTLE_ACTIONS, MAX_BATTLE_UNITS, ROLE_FORMATION, assignRolePosition, battleRoleName,
  battleSpecError, buildBattleSetupFor, normalizeRolePositions, runBattle, segmentTags,
  type BattleActionLog, type BattleKind, type BattleRunResult, type BattleSpec,
} from "../../core/battleFlow.js";
import { asZhandouPayload, type ZhandouFinish, type ZhandouPayload } from "./battleContract.js";
import { BattleScene } from "../battle/BattleScene.js";
import { battleFrames } from "../battle/frames.js";
import type { AvatarRoleInput } from "../assets/index.js";
import { ListItem, Notice, Section, Tag, WxButton } from "../components/index.js";

// 窗口上下文：契约 §3 形状照抄（各线不从 shell 导入类型）。
export interface ZhandouCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

/** 未注入 deps 时的兜底口径（与 P2-A 各窗一致：固定种子，战斗结果可复现）。 */
const fallbackDeps: SettlementDeps = { config: defaultGameConfig, rng: createSeededRandom(20261213) };

const UNAVAILABLE = "战斗数据不可用";

/** 展示行：战斗前为初始四维快照，回放中为当前 hp。 */
export interface ZhandouRow {
  id: number;
  side: "role" | "enemy";
  name: string;
  pos: number;
  hp: number;
  hpMax: number;
  att: number;
  def: number;
  speed: number;
  dead: boolean;
  /** V2 §3.4：成员行回填的真实头像入参（我方才有；敌方只有数值没有成员行，留空走骨骼）。 */
  avatarRole?: AvatarRoleInput;
  /** 品阶 1..6（lz_realm.grade），决定立绘卡光环配色。 */
  grade?: number;
}

function numOf(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 境界品阶（lz_realm.grade，1–6；取不到按 0，由立绘卡退化为阵营色）。 */
function realmGradeOf(config: SettlementDeps["config"], jinjie: number): number {
  try {
    const row = config.row("lz_realm", jinjie) as Record<string, unknown> | undefined;
    const v = Math.floor(Number(row?.grade));
    return Number.isFinite(v) && v >= 1 && v <= 6 ? v : 0;
  } catch {
    return 0;
  }
}

export interface ZhandouModel {
  ok: boolean;
  /** ok=false 时的可读原因（窗口直接显示） */
  reason: string;
  title: string;
  subtitle: string;
  kind: BattleKind | null;
  payload: ZhandouPayload | null;
  roleIds: number[];
  roles: ZhandouRow[];
  enemies: ZhandouRow[];
  /** roleId -> 阵位 seq(1..6)（窗口下拉的当前值） */
  posSeq: Record<number, number>;
  /** roleId -> 展示站位 pos(1..6)（经 ROLE_FORMATION 映射） */
  posLabel: Record<number, number>;
}

/** 由 payload 组装 BattleSpec；武比口径（kind=wubi 或 payload.wubi）走 type=3。 */
export function zhandouSpec(p: ZhandouPayload, posSeq?: Record<number, number>): BattleSpec {
  return {
    kind: p.kind,
    roleIds: [...p.roleIds],
    enemies: p.enemies.map((e) => ({ name: e.name, stats: e.stats })),
    rolePos: posSeq,
    type: p.wubi || p.kind === "wubi" ? 3 : 0,
  };
}

/**
 * 战前视图模型：解析 payload -> 校验名单 -> battle.buildBattleOrder 取站位与修正后四维。
 * 空 payload / 0 敌 / 0 我 / 空队抛错一律收敛成 ok=false 的可读原因，绝不把异常抛给窗口。
 */
export function zhandouModel(
  data: SaveData, deps: SettlementDeps, rawPayload: unknown, posOverride?: Record<number, number>,
): ZhandouModel {
  const empty: ZhandouModel = {
    ok: false, reason: UNAVAILABLE, title: "战斗", subtitle: "", kind: null, payload: null,
    roleIds: [], roles: [], enemies: [], posSeq: {}, posLabel: {},
  };
  const payload = asZhandouPayload(rawPayload);
  if (!payload) return { ...empty, reason: UNAVAILABLE + "：缺少有效的参战名单" };
  const head = {
    title: payload.title || "战斗",
    subtitle: payload.subtitle ?? "",
    kind: payload.kind,
    payload,
    roleIds: [...payload.roleIds],
  };
  const posSeq = normalizeRolePositions(payload.roleIds, posOverride ?? payload.rolePos);
  const spec = zhandouSpec(payload, posSeq);
  const problem = battleSpecError(spec);
  if (problem) return { ...empty, ...head, reason: UNAVAILABLE + "：" + problem };
  let setup;
  try {
    setup = buildBattleSetupFor(data, deps, spec);
  } catch (err) {
    console.error("[battle] 建场失败", err);
    return { ...empty, ...head, reason: UNAVAILABLE + "：双方名单无法组成战阵" };
  }
  const rows: ZhandouRow[] = setup.units.map((u) => {
    const pos = u.side === "role" ? setup.rolePos[u.id] : setup.enemyPos[u.id];
    const name = u.side === "role"
      ? battleRoleName(data, u.id)
      : payload.enemies[u.id - 1000]?.name ?? "敌方" + (u.id - 999);
    // V2 §3.4：我方单位回填真实成员行（头像 + 品阶），敌方没有成员行只有数值，留空走骨骼表现。
    const member = u.side === "role" ? data.roleInfo1?.objs?.[String(u.id)] : undefined;
    const avatarRole: AvatarRoleInput | undefined = member
      ? {
          id: numOf(member.id) || u.id,
          sex: numOf(member.sex) || 1,
          age: numOf(member.age),
          zhuyan: numOf(member.zhuyan),
          embryonic: numOf(member.embryonic),
          ...(member.buwei && typeof member.buwei === "object" ? { buwei: member.buwei as Record<string, number> } : {}),
        }
      : undefined;
    const grade = member ? realmGradeOf(deps.config, numOf(member.jinjie)) : 0;
    return {
      id: u.id, side: u.side, name,
      pos: pos ?? 0,
      hp: u.stats.hp, hpMax: u.stats.hpMax ?? u.stats.hp,
      att: u.stats.att, def: u.stats.def, speed: u.stats.speed,
      dead: false,
      avatarRole,
      grade: grade > 0 ? grade : undefined,
    };
  });
  const posLabel: Record<number, number> = {};
  payload.roleIds.forEach((rid) => { posLabel[rid] = setup.rolePos[rid] ?? 0; });
  return {
    ...empty, ...head, ok: true, reason: "",
    roles: rows.filter((r) => r.side === "role"),
    enemies: rows.filter((r) => r.side === "enemy"),
    posSeq, posLabel,
  };
}

/**
 * 回放快照：从战前初始行出发，吃下 log 的前 upto 次出手，得到「此刻」的 hp 与阵亡标记。
 * 数值全部来自 log 已记录的 attackerHp/defenderHp，不重算公式。
 */
export function battleSnapshot(initial: ZhandouRow[], log: BattleActionLog[], upto: number): ZhandouRow[] {
  const map = new Map<number, ZhandouRow>();
  initial.forEach((r) => map.set(r.id, { ...r }));
  const end = Math.max(0, Math.min(upto, log.length));
  for (let i = 0; i < end; i++) {
    const a = log[i];
    const atk = map.get(a.attackerId);
    if (atk) { atk.hp = a.attackerHp; atk.hpMax = a.attackerHpMax; }
    const def = map.get(a.defenderId);
    if (def) { def.hp = a.defenderHp; def.hpMax = a.defenderHpMax; }
    for (const id of a.died) {
      const unit = map.get(id);
      if (unit) unit.dead = true;
    }
  }
  return [...map.values()];
}

export interface ZhandouActionLine {
  action: number;
  tags: string[];
  text: string;
  died: number[];
}

/** 单次出手的一行文案：攻方/守方/站位/伤害/吸血/反噬/剩余血量/阵亡者。 */
export function actionLine(a: BattleActionLog, nameOf?: (id: number) => string): ZhandouActionLine {
  const atkSide = a.attackerSide === "role" ? "我方" : "敌方";
  const defSide = a.attackerSide === "role" ? "敌方" : "我方";
  const parts = [
    `第 ${a.action} 手：${atkSide}「${a.attackerName}」（站位 ${a.attackerPos}）`
      + `→ ${defSide}「${a.defenderName}」（站位 ${a.defenderPos}）`,
    `伤害 ${Math.max(0, -a.totalToDefender)}`,
  ];
  if (a.healToAttacker > 0) parts.push(`吸血 +${a.healToAttacker}`);
  if (a.reflectToAttacker > 0) parts.push(`反噬 ${a.reflectToAttacker}`);
  parts.push(`守方剩 ${a.defenderHp}/${a.defenderHpMax}`);
  const died = [...a.died];
  if (died.length > 0) {
    parts.push("阵亡：" + died.map((id) => (nameOf ? nameOf(id) : "#" + id)).join("、"));
  }
  return { action: a.action, tags: segmentTags(a.segments), text: parts.join(" · "), died };
}

/** 终局横幅：我方胜/负 + 出手次数；240 上限判负时点名原因。 */
export function zhandouBanner(result: BattleRunResult): string {
  if (result.winner === "role") return `我方胜 · 共 ${result.rounds} 次出手`;
  if (result.rounds > MAX_BATTLE_ACTIONS) {
    return `我方负（出手超过 ${MAX_BATTLE_ACTIONS} 次）· 共 ${result.rounds} 次出手`;
  }
  return `我方负 · 共 ${result.rounds} 次出手`;
}

/** 回传发起方的结算包（形状见 battleContract.ZhandouFinish）。 */
export function zhandouFinishOf(result: BattleRunResult): ZhandouFinish {
  return {
    win: result.winner === "role",
    rounds: result.rounds,
    deadEnemyIndexes: [...result.deadEnemyIndexes],
    deadRoleIds: [...result.deadRoleIds],
    result,
  };
}

/**
 * onFinish 只调一次的门：返回 () => boolean（true = 本次真的回调了）。
 * 无 result（还没打）不回调；无回调函数不抛错；重复调用直接返回 false。
 */
export function createFinishGate(
  onFinish: ((finish: ZhandouFinish) => void) | undefined | null,
  result: BattleRunResult | null,
): () => boolean {
  let called = false;
  return () => {
    if (called) return false;
    called = true;
    if (!result) return false;
    if (typeof onFinish === "function") {
      try {
        onFinish(zhandouFinishOf(result));
      } catch (err) {
        console.error("[battle] onFinish 回调抛错", err);
      }
    }
    return true;
  };
}

/** 战前成员行：姓名 + 状态标签，副标题给四维与血量，右侧给站位。 */
function RosterRow({
  row, withPosPicker, phase, onPickPos,
}: {
  row: ZhandouRow;
  withPosPicker: boolean;
  phase: "pre" | "fight" | "error";
  onPickPos: (seq: number, roleId: number) => void;
}): ReactElement {
  const subtitle = (
    <>
      {"HP " + row.hp + "/" + row.hpMax + " · 攻 " + row.att + " · 防 " + row.def + " · 速 " + row.speed}
      {withPosPicker && row.side === "role" && phase === "pre" ? (
        <span className="wx-bat-row-head wx-bat-row-head--tight">
          <select
            aria-label={"阵位-" + row.name}
            value={row.pos}
            disabled={phase !== "pre"}
            onChange={(e) => onPickPos(Number(e.target.value), row.id)}
          >
            {Array.from({ length: MAX_BATTLE_UNITS }, (_, i) => i + 1).map((seq) => (
              <option key={seq} value={seq}>
                {"阵位 " + seq + "（站位 " + ROLE_FORMATION[seq] + "）"}
              </option>
            ))}
          </select>
        </span>
      ) : null}
    </>
  );
  return (
    <ListItem
      title={row.name}
      meta={row.dead ? <Tag tone="muted">阵亡</Tag> : <Tag tone="jade">存活</Tag>}
      subtitle={subtitle}
      value={"站位 " + row.pos}
      disabled={row.dead}
    />
  );
}

/**
 * 内嵌模式（事件手操战斗）底部吸底动作：开战前是「开战」；开战后逐手演出期间按钮禁用
 * （显示「战斗演出中…」，避免开战瞬间误触一键跳过整场演出——想快进请用场景内 HUD 的
 * 「倍速 / 跳过」）；演出播完（cursor 追平总手数）后才启用「结束战斗，结算战果」。
 * 独立窗口（武比 / 对手家族）返回 null，沿用页面内按钮与外壳关闭钮。纯函数，便于单测。
 */
export interface ZhandouEmbedBarAction {
  testId: string;
  label: string;
  disabled: boolean;
}

export function zhandouEmbedBarAction(
  embedded: boolean | undefined,
  phase: "pre" | "fight" | "error",
  hasResult: boolean,
  playbackDone = false,
): ZhandouEmbedBarAction | null {
  if (!embedded || phase === "error") return null;
  if (phase === "pre") return { testId: "battle-start", label: "开战", disabled: false };
  if (!hasResult) return null;
  if (!playbackDone) return { testId: "event-battle-finish", label: "战斗演出中…", disabled: true };
  return { testId: "event-battle-finish", label: "结束战斗，结算战果", disabled: false };
}

export function ZhandouWindow({ ctx, deps, embedded, onEmbeddedFinish }: { ctx: ZhandouCtx; deps?: SettlementDeps; embedded?: boolean; onEmbeddedFinish?: () => void }): ReactElement {
  const activeDeps = deps ?? fallbackDeps;
  const [posOverride, setPosOverride] = useState<Record<number, number> | null>(null);
  const [phase, setPhase] = useState<"pre" | "fight" | "error">("pre");
  const [cursor, setCursor] = useState(0);
  const [result, setResult] = useState<BattleRunResult | null>(null);
  const [errText, setErrText] = useState("");

  const model = zhandouModel(ctx.data, activeDeps, ctx.payload, posOverride ?? undefined);
  const initial = [...model.roles, ...model.enemies];

  const gate = useMemo(
    () => createFinishGate(model.payload?.onFinish, result),
    [model.payload, result],
  );
  // 卸载兜底：经外壳关闭钮收尾时也走同一道一次性闸门（门自身幂等，重复调用安全）。
  const gateRef = useRef(gate);
  gateRef.current = gate;
  useEffect(() => () => { gateRef.current(); }, []);

  const start = (): void => {
    if (!model.payload) return;
    try {
      const res = runBattle(ctx.data, activeDeps, zhandouSpec(model.payload, model.posSeq), activeDeps.rng);
      setResult(res);
      setCursor(0);
      setPhase("fight");
    } catch (err) {
      console.error("[battle] 战斗结算失败", err);
      setErrText(err instanceof Error ? err.message : String(err));
      setPhase("error");
    }
  };

  const pickPos = (seq: number, roleId: number): void => {
    setPosOverride(assignRolePosition(model.roleIds, model.posSeq, roleId, seq));
  };

  if (!model.ok) {
    return (
      <section aria-label="战斗" className="wx-bat-window">
        <Notice tone="error" title={UNAVAILABLE}>{model.reason}</Notice>
      </section>
    );
  }

  if (phase === "error") {
    return (
      <section aria-label="战斗" className="wx-bat-window">
        <Notice tone="error" title={UNAVAILABLE}>{errText || "战斗结算失败"}</Notice>
      </section>
    );
  }

  const rows = result ? battleSnapshot(initial, result.log, cursor) : initial;
  const roleRows = rows.filter((r) => r.side === "role");
  const enemyRows = rows.filter((r) => r.side === "enemy");
  const wubiRule = model.kind === "wubi" || model.payload?.wubi;
  // 与 BattleScene 同口径的「演出是否播完」：游标追平总手数（skip 会直接置满，自然播完靠定时推进）。
  const frameTotal = result ? battleFrames(result).length : 0;
  const playbackDone = result !== null && cursor >= frameTotal;

  return (
    <section aria-label="战斗" className="wx-bat-window" data-testid="zhandou-window">
      <p className="wx-bat-battle-lead">
        <strong>{model.title}</strong>
        {model.subtitle ? " · " + model.subtitle : ""}
      </p>
      <p className="wx-bat-battle-lead">
        {"规则：" + (wubiRule ? "武比（双方同吃丹药，敌方不吃符箓）" : "常规（我方吃丹药，敌方吃符箓削弱）")}
        {" · 出手上限 " + MAX_BATTLE_ACTIONS + " 次，超限判我方负"}
      </p>

      {phase === "pre" ? (
        <>
          <Section title="我方出战" collapsible={false}>
            {roleRows.map((r) => (
              <RosterRow key={"role-" + r.id} row={r} withPosPicker phase={phase} onPickPos={pickPos} />
            ))}
          </Section>
          <Section title="敌方" collapsible={false}>
            {enemyRows.map((r) => (
              <RosterRow key={"enemy-" + r.id} row={r} withPosPicker={false} phase={phase} onPickPos={pickPos} />
            ))}
          </Section>
        </>
      ) : null}

      {phase === "pre" && !embedded ? (
        <div className="wx-bat-actions">
          <WxButton variant="primary" testId="battle-start" onClick={start}>开战</WxButton>
        </div>
      ) : null}

      {result ? (
        <BattleScene
          result={result}
          rows={rows}
          cursor={cursor}
          playing={phase === "fight"}
          bannerText={zhandouBanner(result)}
          onCursorChange={setCursor}
          onSettle={() => {
            // 跳过与关窗共用 createFinishGate：无论哪条路径先到，业务侧只结算一次。
            gate();
          }}
        />
      ) : null}

      {/* 窗口尾部：结算说明。关闭钮由外壳统一渲染；关闭后自动结算战果，奖励与积分记入家族。 */}
      <p className="wx-bat-battle-footer">
        {embedded
          ? "点下方按钮开战；演出结束后再点下方按钮结算（场景内「跳过」也会直接结算）；未开战收起则返回选项、不结算。"
          : "关闭后自动结算战果，奖励与积分会记入家族。"}
      </p>
      {(() => {
        const bar = zhandouEmbedBarAction(embedded, phase, result !== null, playbackDone);
        if (!bar) return null;
        return (
          <div className="wx-bat-event-battle-bar wx-bat-embed-bar" data-testid="battle-sticky-bar">
            {phase === "pre" ? (
              <WxButton variant="primary" testId={bar.testId} disabled={bar.disabled} onClick={start}>{bar.label}</WxButton>
            ) : (
              <WxButton
                variant="primary"
                testId={bar.testId}
                disabled={bar.disabled}
                onClick={() => { if (typeof onEmbeddedFinish === "function") onEmbeddedFinish(); }}
              >
                {bar.label}
              </WxButton>
            )}
          </div>
        );
      })()}
    </section>
  );
}

export default ZhandouWindow;
