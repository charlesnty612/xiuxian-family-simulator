/**
 * 改名窗（roster.rename）：普通成员改名尾 1–2 字；
 * 血脉成员（非现任族长且有字辈）按 WGaiming2 口径只改字辈后 1 字。
 * 校验走 roster 纯函数，失败留在本窗提示，不落盘。
 *
 * 无 payload 时先给一族内成员选择列表（在世、非胚胎），选人后再进改名表单；
 * 带 payload（成员详情跳入）的行为不变。
 *
 * 表现口径：候选带头像与标签，空态用 EmptyState，按钮统一 WxButton，
 * 校验失败与成功各给一条 Notice / toast。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import {
  Avatar,
  Card,
  EmptyState,
  ListItem,
  Notice,
  ScrollRegion,
  StickyFooter,
  Tag,
  WxButton,
} from "../components/index.js";
import { playSfx } from "../audio/index.js";
import { toast } from "../feedback/index.js";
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
  sex: number;
  zhuyan: number;
  embryonic: number;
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
      name: ((r.xing ?? "") + (r.ming ?? "")) || "#" + num(r.id),
      age: num(r.age),
      sex: num(r.sex),
      zhuyan: num(r.zhuyan),
      embryonic: num(r.embryonic),
      isJz: num(data.shijiaInfo.jzId) === num(r.id),
    });
  }
  list.sort((a, b) => (a.isJz === b.isJz ? a.id - b.id : a.isJz ? -1 : 1));
  return list;
}

/** 成员筛选：姓名包含关键字即命中（关键字为空返回全部）。纯函数，窗口与单测共用。 */
export function filterRenameCandidates<T extends { name: string }>(list: readonly T[], keyword: string): T[] {
  const k = keyword.trim();
  if (k === "") return [...list];
  return list.filter((c) => c.name.includes(k));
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
  /** 选人列表筛选关键字（成员多时一屏放不下，按姓名筛选）。 */
  const [query, setQuery] = useState<string>("");

  if (pickedId <= 0) {
    const candidates = renameCandidates(data);
    const keyword = query.trim();
    const shown = filterRenameCandidates(candidates, keyword);
    return (
      <section aria-label="改名" className="wx-stack wx-mbr-rename" data-testid="rename-picker">
        {candidates.length === 0 ? (
          <EmptyState title="族中暂无成员可改名" description="待有族人出世后再行改名。" />
        ) : (
          <>
            <div className="wx-mbr-filter-row">
              <label className="wx-mbr-field wx-mbr-filter-field">
                <span className="wx-mbr-field-label">筛选族人</span>
                <input
                  type="search"
                  aria-label="按姓名筛选族人"
                  data-testid="rename-filter"
                  placeholder="输入名字里的字"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <span className="wx-muted" data-testid="rename-filter-count">
                {keyword === "" ? "共 " + candidates.length + " 人" : "筛出 " + shown.length + " / " + candidates.length + " 人"}
              </span>
            </div>
            {shown.length === 0 ? (
              <EmptyState title="没有匹配的族人" description={"没有名字包含「" + keyword + "」的成员，换个字试试。"} />
            ) : (
              <ScrollRegion testId="rename-candidates">
                <div className="wx-mbr-pick-list">
                  {shown.map((c) => (
                    <ListItem
                      key={c.id}
                      avatarRole={{ id: c.id, sex: c.sex, age: c.age, zhuyan: c.zhuyan, embryonic: c.embryonic }}
                      title={c.name}
                      subtitle={c.age + " 岁"}
                      meta={c.isJz ? <Tag tone="gold">现任族长</Tag> : null}
                      onClick={() => {
                        setPickedId(c.id);
                        setErr("");
                        setDone("");
                        playSfx("click");
                      }}
                    />
                  ))}
                </div>
              </ScrollRegion>
            )}
          </>
        )}
      </section>
    );
  }

  const r1 = getRole1(data, pickedId);
  if (!r1) {
    return (
      <section aria-label="改名" className="wx-stack wx-mbr-rename" data-testid="rename-form">
        <EmptyState title="未找到该成员" description="可能已身故或尚未出世。" />
        <StickyFooter>
          <WxButton variant="secondary" onClick={() => { setPickedId(0); setErr(""); setDone(""); }}>
            重新选择成员
          </WxButton>
        </StickyFooter>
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
      const msg = check ? check.message : "改名未生效。";
      setErr(msg);
      setDone("");
      toast(msg, "error");
      playSfx("error");
      return;
    }
    setErr("");
    setDone("已改为「" + r1.xing + r1.ming + "」（新名下一次打开详情即生效）。");
    setVal("");
    toast("改名成功。", "success");
    playSfx("confirm");
  };

  return (
    <section aria-label="改名" className="wx-stack wx-mbr-rename" data-testid="rename-form">
      <Card tone="flat" padding="sm">
        <div className="wx-mbr-head">
          <Avatar role={r1} size={64} alt={r1.xing + r1.ming} />
          <div className="wx-mbr-head-main">
            <p className="wx-mbr-name" data-testid="rename-current">{r1.xing}{r1.ming}</p>
            <div className="wx-mbr-tags">
              <Tag tone="ink">{num(r1.sex) === 2 ? "女" : "男"}</Tag>
              <Tag tone="muted">{num(r1.age) + " 岁"}</Tag>
              {num(r1.zhuyan) > 0 ? <Tag tone="gold">已驻颜</Tag> : null}
            </div>
          </div>
        </div>
      </Card>

      <label className="wx-mbr-field">
        <span className="wx-mbr-field-label">新名</span>
        <input
          aria-label="新名"
          value={val}
          maxLength={useZibeiMode ? 1 : 2}
          onChange={(e) => setVal(e.target.value)}
        />
      </label>

      {useZibeiMode ? <p className="wx-muted">字辈字：{zi}（不可改）</p> : null}
      {err ? <Notice tone="error" title={err} /> : null}
      {done ? <Notice tone="success" title={done} /> : null}

      <StickyFooter>
        {payloadRoleId <= 0 ? (
          <WxButton variant="secondary" onClick={() => { setPickedId(0); setErr(""); setDone(""); }}>
            换一个人
          </WxButton>
        ) : null}
        <WxButton variant="primary" onClick={submit}>确认改名</WxButton>
      </StickyFooter>
    </section>
  );
}

export default RenameWindowView;
