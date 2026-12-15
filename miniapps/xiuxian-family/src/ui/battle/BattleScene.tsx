/**
 * 战斗表现场景（P3-F）：按 battleFrames 逐手播放，不参与数值结算。
 *
 * 数据流（全部只读）：
 *   BattleRunResult ──battleFrames──> BattleFrame[]（伤害/吸血/反弹/免疫/阵亡）
 *   ZhandouWindow ──battleSnapshot──> rows（当前进度 hp，父级按 cursor 计算）
 *   本组件只推进 cursor（setInterval 700ms / 2× 200ms），把 cursor 回抛父级；
 *   跳过 = cursor 直接到 total，并调用 onSettle（父级传入 createFinishGate 的闭包，
 *   因此跳过与关窗共用同一道一次性闸门，不会重复发奖/扣费）。
 *   动画倍速与跳过都不改 result，横幅文案由父级用 zhandouBanner 提供，口径与旧窗一致。
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { uiArt, type ArtRef, type AvatarRoleInput } from "../assets/index.js";
import { playSfx } from "../audio/index.js";
import { WxButton } from "../components/index.js";
import type { BattleRunResult } from "../../core/battleFlow.js";
import { battleFrames, type BattleFrame } from "./frames.js";
import { calloutAt } from "./callouts.js";
import { FighterCard } from "./FighterCard.js";
import { Skeleton, decidePose, useReducedMotion, type SkeletonPose } from "./Skeleton.js";

/** 每手节奏：常规 700ms，2× 档 200ms（P3-接口与边界 §5.5 的表现节奏，不影响结算）。 */
export const FRAME_MS = 700;
export const FRAME_MS_FAST = 200;

export type BattleSpeed = 1 | 2;

export function frameDelayMs(speed: BattleSpeed): number {
  return speed === 2 ? FRAME_MS_FAST : FRAME_MS;
}

/** 场景只需要这些字段；ZhandouWindow 的 ZhandouRow 结构兼容。 */
export interface SceneRow {
  id: number;
  side: "role" | "enemy";
  name: string;
  pos: number;
  hp: number;
  hpMax: number;
  dead: boolean;
  /**
   * V2 §3.4：真实角色头像入参（由发起方从成员行回填）。
   * 给了就渲染立绘卡，没给（敌方灵兽等）仍走 Skeleton。
   */
  avatarRole?: AvatarRoleInput;
  /** 品阶 1..6（lz_realm.grade），决定立绘卡光环配色。 */
  grade?: number;
}

export interface BattleSceneProps {
  result: BattleRunResult;
  /** 当前进度快照（父级用 battleSnapshot(initial, log, cursor) 得出） */
  rows: SceneRow[];
  /** 已消费的出手数（0..log.length） */
  cursor: number;
  /** 是否自动推进；关窗/终局后由父级置 false 或 done 自行停表 */
  playing: boolean;
  /** 胜负横幅文案（父级用 zhandouBanner 生成，保持与旧窗一致） */
  bannerText: string;
  onCursorChange: (cursor: number) => void;
  /** 跳过时调用；父级传 createFinishGate 产物，保证只结算一次 */
  onSettle?: () => void;
  /** 灵兽图（可选）：敌人 id -> beastArt img 键或 ArtRef */
  beastOf?: (id: number) => number | string | ArtRef | undefined;
}

export interface PoseForInput {
  row: SceneRow;
  frame?: BattleFrame;
  done: boolean;
  winner: "role" | "enemy";
  reducedMotion: boolean;
}

/** 纯函数：当前帧 + 进度 -> 每个单位的骨骼姿态（阵亡优先，其次胜负，再次出手/受击）。 */
export function poseFor({ row, frame, done, winner, reducedMotion }: PoseForInput): SkeletonPose {
  if (row.dead) return decidePose("dead", reducedMotion);
  if (done) return decidePose(row.side === winner ? "win" : "lose", reducedMotion);
  if (frame) {
    if (frame.attackerId === row.id) return decidePose("attack", reducedMotion);
    if (frame.defenderId === row.id) {
      const hurt = frame.damageText !== "" && frame.damageText !== "免疫";
      return decidePose(hurt ? "hurt" : "idle", reducedMotion);
    }
  }
  return decidePose("idle", reducedMotion);
}

function logDamageText(frame: BattleFrame): string {
  if (frame.damageText === "免疫") return "免疫";
  if (frame.damageText) return "伤害 " + frame.damageText;
  return "未破防";
}

export function BattleScene(props: BattleSceneProps) {
  const { result, rows, cursor, playing, bannerText, onCursorChange, onSettle, beastOf } = props;
  const frames = useMemo(() => battleFrames(result), [result]);
  const total = frames.length;
  const safeCursor = Math.max(0, Math.min(cursor, total));
  const done = safeCursor >= total;
  const current = safeCursor > 0 ? frames[safeCursor - 1] : undefined;
  const reducedMotion = useReducedMotion();
  const [speed, setSpeed] = useState<BattleSpeed>(1);

  const cursorRef = useRef(safeCursor);
  const onCursorRef = useRef(onCursorChange);
  const settledRef = useRef(false);
  const hitSfxRef = useRef(-1);
  const endSfxRef = useRef(false);
  cursorRef.current = safeCursor;
  onCursorRef.current = onCursorChange;

  // 换一场战斗时重置一次性闸门与音效游标（同窗不会重开第二场，这里只做防御）。
  useEffect(() => {
    settledRef.current = false;
    hitSfxRef.current = -1;
    endSfxRef.current = false;
    setSpeed(1);
  }, [result]);

  useEffect(() => {
    if (!playing || done || total === 0) return;
    const id = setInterval(() => {
      onCursorRef.current(Math.min(total, cursorRef.current + 1));
    }, frameDelayMs(speed));
    return () => clearInterval(id);
  }, [playing, done, total, speed]);

  // 逐手出手音：每个新出现的出手帧播一次；终局横幅阶段不再播出手音。
  useEffect(() => {
    if (!playing || done || safeCursor <= 0) return;
    if (hitSfxRef.current === safeCursor) return;
    hitSfxRef.current = safeCursor;
    playSfx("battle_hit");
  }, [playing, done, safeCursor]);

  useEffect(() => {
    if (!done || endSfxRef.current) return;
    endSfxRef.current = true;
    playSfx(result.winner === "role" ? "battle_win" : "battle_lose");
  }, [done, result.winner]);

  const settleOnce = (): void => {
    if (settledRef.current) return;
    settledRef.current = true;
    if (typeof onSettle === "function") onSettle();
  };

  const skip = (): void => {
    if (done) return;
    onCursorChange(total);
    settleOnce();
  };

  const nameMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const unit of result.units ?? []) if (unit && unit.name) map.set(unit.id, unit.name);
    for (const row of rows) if (row.name) map.set(row.id, row.name);
    return map;
  }, [result.units, rows]);
  const nameOf = (id: number): string => nameMap.get(id) ?? "#" + id;
  /** 当前帧的播报条/连击/会心/击败状态（纯只读，不影响结算与 onSettle）。 */
  const callout = useMemo(
    () => calloutAt(frames, safeCursor, (id) => nameMap.get(id) ?? "#" + id),
    [frames, safeCursor, nameMap],
  );

  const roleRows = rows.filter((row) => row.side === "role").slice().sort((a, b) => a.pos - b.pos);
  const enemyRows = rows.filter((row) => row.side === "enemy").slice().sort((a, b) => a.pos - b.pos);
  const bg = uiArt("bg_map");
  const stageStyle: CSSProperties = { backgroundImage: "url(" + bg.url + ")" };

  /**
   * 飘字锚点：按「侧别 + 该侧序号」换算成容器内的百分比，再 clamp 在 12%..88%。
   * 以前飘字挂在各 slot 内部（position:absolute; left:50%），一旦超出战场 overflow:hidden
   * 的裁剪区就整段没像素（24-battle-lose 的 -8999 即如此）；现在由外层飘字层统一摆放，
   * 位置只依赖容器尺寸，1280 与 360 都不会越出窗口。
   */
  const anchorOf = (side: "role" | "enemy", id: number): string => {
    const list = side === "role" ? roleRows : enemyRows;
    const idx = list.findIndex((row) => row.id === id);
    const count = list.length > 0 ? list.length : 1;
    const frac = ((idx < 0 ? 0 : idx) + 0.5) / count;
    const pct = side === "role" ? 4 + frac * 42 : 54 + frac * 42;
    return "clamp(12%, " + pct.toFixed(1) + "%, 88%)";
  };
  const sideOf = (id: number): "role" | "enemy" => {
    const hit = rows.find((row) => row.id === id);
    return hit && hit.side === "role" ? "role" : "enemy";
  };
  /**
   * 纵向锚点：己方飘字落在 44% 一带、敌方落在 76% 一带（窄屏两侧上下堆叠时仍然各自贴着自己那边），
   * 同类飘字再用 px 偏移错开。全部是容器百分比，天然不会越出战场。
   */
  const anchorTop = (side: "role" | "enemy", offset: number): string =>
    "calc(" + (side === "role" ? "44%" : "76%") + " + " + offset + "px)";
  const currentTags = current
    ? current.tags.filter((tag) => tag !== "普通" && tag !== current.damageText)
    : [];
  /** 本手是否真的打出了伤害（免疫/未破防不震屏、不红闪）。 */
  const hurtNow = current !== undefined && current.damageText !== "" && current.damageText !== "免疫";
  /** 暴击飘字放大加粗（段键 105 → tags 里的「暴击」）。 */
  const critNow = current !== undefined && current.tags.includes("暴击");
  /**
   * 受击轻震屏：按手数奇偶交替两套等价关键帧 class，
   * 这样每一手都会重新触发一次（同一 class 连续两帧不会重播动画）。
   */
  const shakeClass = hurtNow && !reducedMotion && current ? (current.action % 2 === 0 ? " is-shake-a" : " is-shake-b") : "";

  const renderSlot = (row: SceneRow) => {
    const pose = poseFor({ row, frame: current, done, winner: result.winner, reducedMotion });
    return (
      <div className="wx-battle-slot" key={row.id} data-pos={row.pos} data-testid="battle-slot">
        {row.avatarRole ? (
          <FighterCard
            side={row.side}
            pose={pose}
            name={row.name}
            hp={row.hp}
            hpMax={row.hpMax}
            avatarRole={row.avatarRole}
            grade={row.grade}
          />
        ) : (
          <Skeleton
            side={row.side}
            pose={pose}
            name={row.name}
            hp={row.hp}
            hpMax={row.hpMax}
            beastImg={beastOf ? beastOf(row.id) : undefined}
          />
        )}
      </div>
    );
  };

  return (
    <div className="wx-battle-scene" data-testid="battle-scene" data-phase={done ? "done" : "playing"}>
      <div className={"wx-battle-stage" + shakeClass} style={stageStyle} data-testid="battle-stage" aria-label="战斗动画">
        <div className="wx-battle-hud">
          <span className="wx-battle-round" data-testid="battle-round">
            {"第 " + safeCursor + " / " + total + " 手"}
          </span>
          <span className="wx-battle-hud-actions">
            <WxButton
              size="sm"
              variant="secondary"
              testId="battle-speed"
              onClick={() => setSpeed((prev) => (prev === 1 ? 2 : 1))}
              disabled={done}
              ariaLabel={"切换播放倍速，当前 " + speed + " 倍"}
            >
              {"倍速 " + speed + "×"}
            </WxButton>
            <WxButton
              size="sm"
              variant="ghost"
              testId="battle-skip"
              onClick={skip}
              disabled={done}
            >
              跳过
            </WxButton>
          </span>
        </div>

        {callout ? (
          <div
            key={"ticker-" + callout.action}
            className={"wx-battle-ticker is-" + callout.side + (callout.crit ? " is-crit" : "")}
            data-testid="battle-ticker"
            data-side={callout.side}
          >
            <span className="wx-battle-ticker-text">{callout.ticker}</span>
            {callout.comboText ? (
              <span
                className={"wx-battle-combo" + (callout.comboHot ? " is-hot" : "")}
                data-testid="battle-combo"
                data-combo={callout.combo}
              >
                {callout.comboText}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="wx-battle-sides wx-battle-sides-flow" data-testid="battle-sides" data-scroll="stage-inner">
          <div className="wx-battle-side wx-battle-side-role" aria-label="我方阵容">
            {roleRows.map(renderSlot)}
          </div>
          <div className="wx-battle-vs" aria-hidden="true">战</div>
          <div className="wx-battle-side wx-battle-side-enemy" aria-label="敌方阵容">
            {enemyRows.map(renderSlot)}
          </div>
        </div>

        {/* 飘字层：战场内的独立绝对定位层（兄弟节点，不随两侧阵容滚动，也不被 slot 的裁剪吃掉） */}
        <div className="wx-battle-float-layer" data-testid="battle-float-layer" aria-hidden="true">
          {current && current.damageText ? (
            <span
              key={"damage-" + current.action}
              className={"wx-battle-float wx-battle-float-damage" + (critNow ? " is-crit" : "")}
              data-testid="battle-float-damage"
              style={{
                left: anchorOf(sideOf(current.defenderId), current.defenderId),
                top: anchorTop(sideOf(current.defenderId), 0),
              }}
            >
              {current.damageText}
            </span>
          ) : null}
          {current && current.healText ? (
            <span
              key={"heal-" + current.action}
              className="wx-battle-float wx-battle-float-heal"
              data-testid="battle-float-heal"
              style={{
                left: anchorOf(sideOf(current.attackerId), current.attackerId),
                top: anchorTop(sideOf(current.attackerId), 10),
              }}
            >
              {current.healText}
            </span>
          ) : null}
          {current && current.reflectText ? (
            <span
              key={"reflect-" + current.action}
              className="wx-battle-float wx-battle-float-reflect"
              data-testid="battle-float-reflect"
              style={{
                left: anchorOf(sideOf(current.attackerId), current.attackerId),
                top: anchorTop(sideOf(current.attackerId), 20),
              }}
            >
              {current.reflectText}
            </span>
          ) : null}
          {current && currentTags.length > 0 ? (
            <span
              key={"tags-" + current.action}
              className="wx-battle-tagfloat"
              data-testid="battle-float-tags"
              style={{
                left: anchorOf(sideOf(current.defenderId), current.defenderId),
                top: anchorTop(sideOf(current.defenderId), -14),
              }}
            >
              {currentTags.join("/")}
            </span>
          ) : null}
        </div>

        {callout?.crit ? (
          <span
            key={"crit-" + callout.action}
            className="wx-battle-stamp wx-battle-stamp-crit"
            data-testid="battle-crit-stamp"
            aria-hidden="true"
          >
            会心
          </span>
        ) : null}
        {callout && callout.defeatText ? (
          <span
            key={"defeat-" + callout.action}
            className="wx-battle-stamp wx-battle-stamp-defeat"
            data-testid="battle-defeat-stamp"
            aria-hidden="true"
          >
            {callout.defeatText}
          </span>
        ) : null}
      </div>

      {done ? (
        <p className="wx-battle-banner" role="status" data-testid="battle-banner">
          {bannerText}
        </p>
      ) : null}

      <details className="wx-battle-log" data-testid="battle-log">
        <summary>{"逐手战报（" + safeCursor + "/" + total + "）"}</summary>
        <ol className="wx-battle-log-list">
          {frames.slice(0, safeCursor).map((frame) => {
            const isCurrent = current !== undefined && current.action === frame.action;
            return (
              <li
                key={frame.action}
                className={isCurrent ? "is-current" : undefined}
                data-testid={isCurrent ? "battle-frame-current" : undefined}
                data-action={frame.action}
              >
                <span className="wx-battle-log-no">{"第 " + frame.action + " 手"}</span>
                {frame.tags.length > 0 ? <strong>{"【" + frame.tags.join("/") + "】"}</strong> : null}
                <span>{nameOf(frame.attackerId) + " → " + nameOf(frame.defenderId)}</span>
                <span>{logDamageText(frame)}</span>
                {frame.healText ? <span className="wx-battle-log-heal">{frame.healText}</span> : null}
                {frame.reflectText ? <span className="wx-battle-log-reflect">{frame.reflectText}</span> : null}
                {frame.died.length > 0 ? (
                  <span className="wx-battle-log-died">
                    {"阵亡：" + frame.died.map((id) => nameOf(id)).join("、")}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      </details>
    </div>
  );
}
