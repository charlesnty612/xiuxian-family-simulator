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
 * 「玩家点关闭时」回调 onFinish，且只回调一次（重复点击 / 无回调都安全）。
 *
 * 窗口本身不写业务存档：收服 / 剿灭 / 掉宝 / 称号积分一律由发起方的 onFinish 闭包落盘。
 * 交互逻辑抽成导出的纯函数（zhandouModel / battleSnapshot / actionLine / createFinishGate），
 * 组件只负责把它们接到按钮上——本仓无 jsdom，单测直接测纯函数。
 */
import { useMemo, useState } from "react";
import type { CSSProperties, ReactElement } from "react";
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

const box: CSSProperties = { fontFamily: "system-ui, sans-serif", padding: 12, maxWidth: 720 };
const warn: CSSProperties = { color: "#a33" };
const table: CSSProperties = { borderCollapse: "collapse", width: "100%", marginTop: 6 };
const cell: CSSProperties = { borderTop: "1px solid #ddd", padding: "3px 6px", textAlign: "left", fontSize: 13 };
const deadCell: CSSProperties = { ...cell, color: "#999", textDecoration: "line-through" };
const banner: CSSProperties = { fontWeight: 700, marginTop: 10, padding: "6px 8px", background: "#f2f2f2" };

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
    return {
      id: u.id, side: u.side, name,
      pos: pos ?? 0,
      hp: u.stats.hp, hpMax: u.stats.hpMax ?? u.stats.hp,
      att: u.stats.att, def: u.stats.def, speed: u.stats.speed,
      dead: false,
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

export function ZhandouWindow({ ctx, deps }: { ctx: ZhandouCtx; deps?: SettlementDeps }): ReactElement {
  const activeDeps = deps ?? fallbackDeps;
  const [posOverride, setPosOverride] = useState<Record<number, number> | null>(null);
  const [phase, setPhase] = useState<"pre" | "fight" | "error">("pre");
  const [cursor, setCursor] = useState(0);
  const [result, setResult] = useState<BattleRunResult | null>(null);
  const [errText, setErrText] = useState("");

  const model = zhandouModel(ctx.data, activeDeps, ctx.payload, posOverride ?? undefined);
  const initial = [...model.roles, ...model.enemies];
  const nameOf = useMemo(() => {
    const names = new Map<number, string>();
    initial.forEach((r) => names.set(r.id, r.name));
    return (id: number) => names.get(id) ?? "#" + id;
  }, [model.roles, model.enemies]);

  const gate = useMemo(
    () => createFinishGate(model.payload?.onFinish, result),
    [model.payload, result],
  );
  const closeAll = () => {
    const fired = gate();
    if (fired) ctx.mutate(() => {});
    ctx.close();
  };

  const start = () => {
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

  const headline = <h2>{model.title}</h2>;

  if (!model.ok) {
    return (
      <section aria-label="战斗" style={box}>
        {headline}
        <p style={warn}>{model.reason}</p>
        <p><button onClick={closeAll}>关闭</button></p>
      </section>
    );
  }

  if (phase === "error") {
    return (
      <section aria-label="战斗" style={box}>
        {headline}
        <p style={warn}>{UNAVAILABLE}：{errText || "战斗结算失败"}</p>
        <p><button onClick={closeAll}>关闭</button></p>
      </section>
    );
  }

  const rows = result ? battleSnapshot(initial, result.log, cursor) : initial;
  const roleRows = rows.filter((r) => r.side === "role");
  const enemyRows = rows.filter((r) => r.side === "enemy");
  const total = result ? result.log.length : 0;
  const done = result !== null && cursor >= total;

  const tableOf = (title: string, list: ZhandouRow[], withPosPicker: boolean) => (
    <div>
      <h3>{title}</h3>
      <table style={table}>
        <thead>
          <tr>
            <th style={cell}>姓名</th>
            <th style={cell}>站位</th>
            <th style={cell}>HP</th>
            <th style={cell}>攻</th>
            <th style={cell}>防</th>
            <th style={cell}>速</th>
            <th style={cell}>状态</th>
          </tr>
        </thead>
        <tbody>
          {list.map((r) => (
            <tr key={r.side + "-" + r.id}>
              <td style={r.dead ? deadCell : cell}>{r.name}</td>
              <td style={r.dead ? deadCell : cell}>
                {r.pos}
                {withPosPicker && r.side === "role" ? (
                  <select
                    aria-label={"阵位-" + r.name}
                    value={model.posSeq[r.id] ?? 1}
                    disabled={phase !== "pre"}
                    onChange={(e) => setPosOverride(assignPos(model, Number(e.target.value), r.id))}
                  >
                    {Array.from({ length: MAX_BATTLE_UNITS }, (_, i) => i + 1).map((seq) => (
                      <option key={seq} value={seq}>
                        {"阵位 " + seq + "（站位 " + ROLE_FORMATION[seq] + "）"}
                      </option>
                    ))}
                  </select>
                ) : null}
              </td>
              <td style={r.dead ? deadCell : cell}>{r.hp + "/" + r.hpMax}</td>
              <td style={r.dead ? deadCell : cell}>{r.att}</td>
              <td style={r.dead ? deadCell : cell}>{r.def}</td>
              <td style={r.dead ? deadCell : cell}>{r.speed}</td>
              <td style={r.dead ? deadCell : cell}>{r.dead ? "阵亡" : "存活"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <section aria-label="战斗" style={box}>
      {headline}
      {model.subtitle ? <p>{model.subtitle}</p> : null}
      <p>
        {"口径：" + (model.kind === "wubi" || model.payload?.wubi ? "武比（双方同吃丹药，敌方不吃符箓）" : "常规（我方吃丹药，敌方吃符箓削弱）")}
        {" · 出手上限 " + MAX_BATTLE_ACTIONS + " 次，超限判我方负"}
      </p>
      {tableOf("我方", roleRows, true)}
      {tableOf("敌方", enemyRows, false)}

      {phase === "pre" ? (
        <p style={{ marginTop: 10 }}>
          <button onClick={start}>开战</button>{" "}
          <span>阵位可先调整：阵位 1..6 对应站位 4/5/6/1/2/3。</span>
        </p>
      ) : null}

      {result ? (
        <div>
          <p style={{ marginTop: 10 }}>
            <button onClick={() => setCursor(Math.min(total, cursor + 1))} disabled={cursor >= total}>下一手</button>{" "}
            <button onClick={() => setCursor(total)} disabled={cursor >= total}>一次列完</button>{" "}
            <span>已回放 {cursor}/{total} 手</span>
          </p>
          <ol>
            {result.log.slice(0, cursor).map((a) => {
              const line = actionLine(a, nameOf);
              return (
                <li key={a.action}>
                  {line.tags.length > 0 ? <strong>{"【" + line.tags.join("/") + "】"}</strong> : null}
                  {line.text}
                </li>
              );
            })}
          </ol>
          {done ? <p style={banner}>{zhandouBanner(result)}</p> : null}
        </div>
      ) : null}

      <p style={{ marginTop: 12 }}>
        <button onClick={closeAll}>关闭</button>
        <span style={{ marginLeft: 8, color: "#666" }}>关闭时把战果交还发起方结算，本窗不写存档。</span>
      </p>
    </section>
  );
}

/** 下拉改阵位：写回 spec.rolePos（交换语义，见 battleFlow.assignRolePosition）。 */
function assignPos(model: ZhandouModel, seq: number, roleId: number): Record<number, number> {
  return assignRolePosition(model.roleIds, model.posSeq, roleId, seq);
}

export default ZhandouWindow;
