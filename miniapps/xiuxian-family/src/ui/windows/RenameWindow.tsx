
/**
 * 改名窗（roster.rename）：普通成员改名尾 1–2 字；
 * 血脉成员（非现任族长且有字辈）按 WGaiming2 口径只改字辈后 1 字。
 * 校验走 roster 纯函数，失败留在本窗提示，不落盘。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { generationCharOf, renameRoleMing, renameRoleMingWithZibei } from "../../core/roster.js";
import { getRole1 } from "../../core/settlement.js";
import type { RosterWindowCtx } from "./StartWizard.js";

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

export function RenameWindowView(props: { ctx: RosterWindowCtx }): ReactElement {
  const { ctx } = props;
  const data = ctx.data;
  const payload = (ctx.payload ?? {}) as { roleId?: unknown };
  const roleId = num(payload.roleId);
  const r1 = roleId ? getRole1(data, roleId) : undefined;
  const [val, setVal] = useState<string>("");
  const [err, setErr] = useState<string>("");
  const [done, setDone] = useState<string>("");
  if (!r1) {
    return (
      <section aria-label="改名">
        <h2>改名</h2>
        <p>未找到该成员。</p>
        <p><button type="button" onClick={() => ctx.close()}>关闭</button></p>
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
        <button type="button" onClick={() => ctx.close()}>关闭</button>
      </div>
      {useZibeiMode ? <p>字辈字：{zi}（不可改）</p> : null}
      {err ? <p role="alert" style={{ color: "#9a3b2e" }}>{err}</p> : null}
      {done ? <p>{done}</p> : null}
    </section>
  );
}

export default RenameWindowView;
