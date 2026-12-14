import type { GameConfig } from "../../core/configRuntime.js";
import type { RandomSource } from "../../core/random.js";
import type { SaveData } from "../../core/types.js";
import { claimChengjiu, chengjiuGroups } from "../../core/chengjiu.js";
import { initEstateRoleset } from "../../core/estate.js";
import { returnedRuns, settleLilian } from "../../core/lilian.js";
import { claimQiandao, qiandaoDays } from "../../core/qiandao.js";
import { claimMail, mailDetail, mailList } from "../../core/youjian.js";
import { resourceLabel } from "../../core/resourceLabels.js";
import { estateFreeSlots } from "./badges.js";

/**
 * 待办汇总的「一键收菜」（V2.1 §1）：
 * 把 `badges.todoItems` 里**可连续领取 / 结算**的几类待办收成一行一个动作。
 *
 * 写操作全部走 `src/core/**` 已有的入口（`claimQiandao` / `claimChengjiu` / `claimMail` /
 * `settleLilian` / `initEstateRoleset`），本层只负责「列出可做的」与「逐项执行并汇总结果」，
 * 不新增、不改写任何结算公式。
 *
 * 第 2 阶段改进（可玩性）：每条结果除汇总句 `text` 外，还逐项带回**具体内容** `details`
 * （如「已领取『初出茅庐』：仙晶 +20」「第 1 日签到礼领到手：…」），窗口列表与 toast 都直接展示明细。
 *
 * 逐项 try/catch：单项失败不影响其它项，结果里如实带回失败原因。
 */

export interface TodoDeps {
  config: GameConfig;
  rng: RandomSource;
}

export type TodoActionKey = "qiandao" | "chengjiu" | "mail" | "lilian" | "estate";

export interface TodoActionPlan {
  key: TodoActionKey;
  label: string;
  /** 可处理的条目数（0 不进清单）。 */
  count: number;
  /** 会重排现有安排的动作（产业一键派工）需二次确认。 */
  destructive: boolean;
  /** 按钮文案。 */
  actionLabel: string;
}

export interface TodoActionResult {
  key: TodoActionKey;
  label: string;
  ok: boolean;
  /** 成功处理的条目数。 */
  done: number;
  /** 汇总句（保留原口径，列表里作小标题）。 */
  text: string;
  /** 逐项具体内容（每项一条；失败时为空）。 */
  details: string[];
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** 可一键领取的签到格（基础礼可领 + 双倍礼可领）。 */
export function claimableQiandaoDays(data: SaveData, deps: TodoDeps): number[] {
  const out: number[] = [];
  for (const day of qiandaoDays(data, deps)) {
    if (day.state === "claimable" || day.state === "double") out.push(day.day);
  }
  return out;
}

/** 已达标未领取的成就 id 列表（与成就窗「领取」按钮同一口径：已达标且不在已领列表里）。 */
export function pendingChengjiuIds(data: SaveData, deps: TodoDeps): number[] {
  const out: number[] = [];
  for (const group of chengjiuGroups(data, deps)) {
    for (const item of group.items) {
      if (!item.claimed) out.push(item.id);
    }
  }
  return out;
}

/** 未读且带附件的邮件（tab + id + 标题）。 */
export function claimableMails(data: SaveData): Array<{ tab: 1 | 2; id: number; title: string }> {
  const out: Array<{ tab: 1 | 2; id: number; title: string }> = [];
  for (const tab of [1, 2] as const) {
    for (const mail of mailList(data, tab)) {
      if (mail.state === 1 && mail.hasEnclosure) out.push({ tab, id: mail.id, title: mail.title });
    }
  }
  return out;
}

/** 已归来待结算的历练队伍 id。 */
export function settleableLilianIds(data: SaveData): number[] {
  return returnedRuns(data).map((run) => run.id).filter((id) => num(id) > 0);
}

/** 当前可一键处理的待办动作清单（纯读）。 */
export function planTodoActions(data: SaveData, deps: TodoDeps): TodoActionPlan[] {
  const out: TodoActionPlan[] = [];
  const push = (key: TodoActionKey, label: string, count: number, destructive: boolean, actionLabel: string): void => {
    if (count > 0) out.push({ key, label, count, destructive, actionLabel });
  };
  push("qiandao", "今日签到礼", claimableQiandaoDays(data, deps).length, false, "全部领取");
  push("chengjiu", "成就奖励", pendingChengjiuIds(data, deps).length, false, "全部领取");
  push("mail", "邮件附件", claimableMails(data).length, false, "全部领取");
  push("lilian", "历练归来", settleableLilianIds(data).length, false, "全部结算");
  push("estate", "产业空岗", estateFreeSlots(data), true, "一键最优派工");
  return out;
}

function fail(key: TodoActionKey, label: string, text: string): TodoActionResult {
  return { key, label, ok: false, done: 0, text, details: [] };
}

/** 邮件附件明细句：标题 + 附件内容（资源显示名走 core/resourceLabels）。 */
function mailDetailLine(data: SaveData, tab: 1 | 2, id: number, title: string): string {
  const detail = mailDetail(data, tab, id);
  const pairs = detail.ok ? (detail.mail?.enclosurePairs ?? []) : [];
  const named = String(detail.mail?.title ?? title ?? "").trim();
  const head = named !== "" ? "「" + named + "」" : "邮件";
  if (pairs.length === 0) return head + "附件已领取。";
  return head + "附件：" + pairs.map((p) => resourceLabel(p.type) + " +" + p.amount).join("、") + " 已入账。";
}

/** 执行单个动作：逐项调用 core 写操作并汇总（含逐项明细 details）。 */
export function runTodoAction(data: SaveData, deps: TodoDeps, key: TodoActionKey): TodoActionResult {
  const labelOf: Record<TodoActionKey, string> = {
    qiandao: "今日签到礼",
    chengjiu: "成就奖励",
    mail: "邮件附件",
    lilian: "历练归来",
    estate: "产业空岗",
  };
  const label = labelOf[key];
  try {
    if (key === "qiandao") {
      const days = qiandaoDays(data, deps).filter((d) => d.state === "claimable" || d.state === "double");
      let done = 0;
      let firstError = "";
      const details: string[] = [];
      for (const item of days) {
        if (item.state === "claimable") {
          const base = claimQiandao(data, deps, item.day, false);
          if (base.ok) {
            done += 1;
            details.push(base.text);
            const dbl = claimQiandao(data, deps, item.day, true);
            if (dbl.ok) {
              done += 1;
              details.push(dbl.text);
            }
          } else if (!firstError) {
            firstError = base.text;
          }
        } else if (item.state === "double") {
          const dbl = claimQiandao(data, deps, item.day, true);
          if (dbl.ok) {
            done += 1;
            details.push(dbl.text);
          } else if (!firstError) {
            firstError = dbl.text;
          }
        }
      }
      return done > 0
        ? { key, label, ok: true, done, text: "已领取 " + done + " 份签到礼。", details }
        : fail(key, label, firstError || "当前没有可领取的签到礼。");
    }
    if (key === "chengjiu") {
      const ids = pendingChengjiuIds(data, deps);
      let done = 0;
      let firstError = "";
      const details: string[] = [];
      for (const id of ids) {
        const res = claimChengjiu(data, deps, id);
        if (res.ok) {
          done += 1;
          details.push(res.text);
        } else if (!firstError) {
          firstError = res.text;
        }
      }
      return done > 0
        ? { key, label, ok: true, done, text: "已领取 " + done + " 项成就奖励。", details }
        : fail(key, label, firstError || "当前没有可领取的成就奖励。");
    }
    if (key === "mail") {
      const mails = claimableMails(data);
      let done = 0;
      let firstError = "";
      const details: string[] = [];
      for (const mail of mails) {
        const res = claimMail(data, deps, mail.tab, mail.id);
        if (res.ok) {
          done += 1;
          details.push(mailDetailLine(data, mail.tab, mail.id, mail.title));
        } else if (!firstError) {
          firstError = res.text;
        }
      }
      return done > 0
        ? { key, label, ok: true, done, text: "已领取 " + done + " 封邮件附件。", details }
        : fail(key, label, firstError || "当前没有可领取的邮件附件。");
    }
    if (key === "lilian") {
      const ids = settleableLilianIds(data);
      let done = 0;
      let firstError = "";
      const details: string[] = [];
      for (const id of ids) {
        const res = settleLilian(data, deps, id);
        if (res.ok) {
          done += 1;
          details.push(res.text);
        } else if (!firstError) {
          firstError = res.text;
        }
      }
      return done > 0
        ? { key, label, ok: true, done, text: "已结算 " + done + " 支归来队伍。", details }
        : fail(key, label, firstError || "当前没有待结算的队伍。");
    }
    // estate：core 的一键安排会先清空现有派工再按加成降序重排（原作 initRoleset 口径）。
    const freeBefore = estateFreeSlots(data);
    if (freeBefore <= 0) return fail(key, label, "当前没有空闲岗位。");
    const res = initEstateRoleset(data, deps);
    if (!res.ok) return fail(key, label, res.reason ?? "一键派工未成功。");
    const filled = Math.max(0, freeBefore - estateFreeSlots(data));
    return {
      key, label, ok: true, done: 1, text: "已按加成最优重排全部产业岗位。",
      details: ["已按加成最优重排全部产业岗位（补上 " + filled + " 个空岗）。"],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return fail(key, label, "执行失败：" + message);
  }
}

/** 连续执行全部动作；`includeDestructive=false` 时跳过需二次确认的产业重排。 */
export function runAllTodoActions(
  data: SaveData,
  deps: TodoDeps,
  includeDestructive = false,
): TodoActionResult[] {
  const results: TodoActionResult[] = [];
  for (const plan of planTodoActions(data, deps)) {
    if (plan.destructive && !includeDestructive) continue;
    results.push(runTodoAction(data, deps, plan.key));
  }
  return results;
}

/**
 * 收菜后的 toast 文案（纯函数，窗口与单测共用）：
 * - 全部成功：把各条的逐项明细拼成具体内容（≤3 条全列，更多截取前 3 条并标「等共 N 项」）；
 *   没有明细时才回落老的「已收下 N 类待办。」；
 * - 有失败：逐条点名失败类别与原因；
 * - 空结果：提示当前没有可处理的待办。
 */
export function todoToastText(out: readonly TodoActionResult[]): { text: string; ok: boolean } {
  if (out.length === 0) return { text: "当前没有可一键处理的待办。", ok: true };
  const failed = out.filter((r) => !r.ok);
  if (failed.length > 0) {
    return {
      text: "有 " + failed.length + " 类待办未能处理：" + failed.map((r) => r.label + "：" + r.text).join("；"),
      ok: false,
    };
  }
  const details = out.flatMap((r) => r.details)
    .map((d) => d.replace(/[。；;，,]+$/u, ""))
    .filter((d) => d !== "");
  if (details.length === 0) return { text: "已收下 " + out.length + " 类待办。", ok: true };
  if (details.length <= 3) return { text: details.join("；") + "。", ok: true };
  return { text: details.slice(0, 3).join("；") + " 等共 " + details.length + " 项。", ok: true };
}
