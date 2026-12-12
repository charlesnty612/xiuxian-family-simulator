
/**
 * 改名窗（roster.rename）：普通成员改名尾 1–2 字；
 * 血脉成员（非现任族长且有字辈）按 WGaiming2 口径只改字辈后 1 字。
 * 校验走 roster 纯函数，失败留在本窗提示，不落盘。
 *
 * P2-C 收口：原实现只认 payload.roleId，从功能栏「成员 · 改名」直接点开时没有 payload，
 * roleId=0 落到「未找到该成员」的兜底态——玩家点得到入口却做不了事。现在无 payload 时
 * 先给一族内成员选择列表（在世、非胚胎），选人后再进改名表单；带 payload（成员详情跳入）
 * 的行为不变。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { generationCharOf, renameRoleMing, renameRoleMingWithZibei } from "../../core/roster.js";
import { getRole1 } from "../../core/settlement.js";
import type { RosterWindowCtx } from "./StartWizard.js";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

interface Candidate {
  id: number;
  name: string;
  age: number;
  isJz: boolean;
}

/** 可改名候选：在世、非胚胎的族内成员（按 id 升序，族长置顶）。 */
function renameCandidates(data: RosterWindowCtx["data"]): Candidate[] {
  const list: Candidate[] = [];
  for (const key of Object.keys(data.roleInfo1.objs)) {
    const r = data.roleInfo1.objs[key];
    if (!r) continue;
    if (num(r.death) > 0) continue;
    if (num(r.embryonic) >= 1) continue;
    list.push({
      id: num(r.id),
      name: (r.xing ?? "") + (r.ming ?? "") || "#" + num(r.id),
      age: num(r.age),
      isJz: num(data.shijiaInfo.jzId) === num(r.id),
    });
  }
  list.sort((a, b) => (a.isJz === b.isJz ? a.id - b.id : a.isJz ? -1 : 1));
  return list;
}

export function RenameWindowView(props: { ctx: RosterWindowCtx }): ReactElement {
  const { ctx } = props;
  const data = ctx.data;
  const payload = (ctx.payload ?? {}) as { roleId?: unknown };
  const payloadRoleId = num(payload.roleId);
  // 从成员详情跳入时 payload 带 roleId；从功能栏点入时没有，先选人。
  const [pickedId, setPickedId] = useState<number>(payloadRoleId);
  const [val, setVal] = useState<string>("");
  const [err, setErr] = useState<string>("");
  const [done, setDone] = useState<string>("");

  if (pickedId <= 0) {
    const candidates = renameCandidates(data);
    return (
      <section aria-label="改名" data-testid="rename-picker">
        <h2>改名</h2>
        <p>选择一个要改名的族人（在世、未出世的胚胎不在列表内）。</p>
        {candidates.length === 0 ? (
          <p>族中暂无成员可改名。</p>
        ) : (
          <ul style={{ maxHeight: 320, overflowY: "auto", paddingLeft: 18 }}>
            {candidates.map((c) => (
              <li key={c.id} style={{ marginBottom: 4 }}>
                <button
                  type="button"
                  onClick={() => {
                    setPickedId(c.id);
                    setErr("");
                    setDone("");
                  }}
                >
                  {c.name}
                </button>
                <span style={{ marginLeft: 8, color: "#8a7a52", fontSize: 12 }}>
                  {"#" + c.id + " · " + c.age + " 岁" + (c.isJz ? " · 现任族长" : "")}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p><button type="button" onClick={() => ctx.close()}>关闭</button></p>
      </section>
    );
  }

  const r1 = getRole1(data, pickedId);
  if (!r1) {
    return (
      <section aria-label="改名">
        <h2>改名</h2>
        <p>未找到该成员（可能已身故或尚未出世）。</p>
        <p>
          <button type="button" onClick={() => { setPickedId(0); setErr(""); setDone(""); }}>重新选择成员</button>
          <button type="button" onClick={() => ctx.close()}>关闭</button>
        </p>
      </section>
    );
  }
  const isJz = num(data.shijiaInfo.jzId) === r1.id;
  const inBlood = !!data.bloodFamily.objs[String(r1.id)];
  const zi = generationCharOf(data, num(r1.tabId));
  const useZibeiMode = !isJz && inBlood && zi.length > 0;
  const submit = (): void => {
    let res;
    if (useZibeiMode) {
      ctx.mutate(() => {
        res = renameRoleMingWithZibei(data, r1.id, val);
      });
    } else {
      ctx.mutate(() => {
        res = renameRoleMing(data, r1.id, val);
      });
    }
    const check = res as unknown as { ok: boolean; message: string } | undefined;
    if (!check || !check.ok) {
      setErr(check ? check.message : "改名未生效。");
      setDone("");
      return;
    }
    setErr("");
    setDone("已改为「" + r1.xing + r1.ming + "」（新名下一次打开详情即生效）。");
    setVal("");
  };
  return (
    <section aria-label="改名">
      <h2>改名</h2>
      <p>现名：{r1.xing}{r1.ming}</p>
      {useZibeiMode ? (
        <p>该成员为血脉族人，名首字「{zi}」为字辈，只可改其后 1 字。</p>
      ) : (
        <p>填写新名（1–2 个汉字；姓「{r1.xing}」不可改）。</p>
      )}
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <label>
          新名{" "}
          <input
            aria-label="新名"
            value={val}
            maxLength={useZibeiMode ? 1 : 2}
            onChange={(e) => setVal(e.target.value)}
          />
        </label>
        <button type="button" onClick={submit}>确认改名</button>
        {payloadRoleId <= 0 ? (
          <button type="button" onClick={() => { setPickedId(0); setErr(""); setDone(""); }}>换一个人</button>
        ) : null}
        <button type="button" onClick={() => ctx.close()}>关闭</button>
      </div>
      {useZibeiMode ? <p>字辈字：{zi}（不可改）</p> : null}
      {err ? <p role="alert" style={{ color: "#9a3b2e" }}>{err}</p> : null}
      {done ? <p>{done}</p> : null}
    </section>
  );
}

export default RenameWindowView;
