/**
 * 成就窗「下一档」单测：四类各追加一条未解锁目标行（名称/描述/奖励/进度条）与空态保留。
 *
 * 口径：期望行 id / 阈值 / 奖励一律从 deps.config 的 lz_marvel 表按 (num, id) 排序推导，
 * 不硬编码表值；窗口用 node 环境 renderToStaticMarkup（无需 jsdom）。
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { depsWith, newSave } from "./fixture-helpers.js";
import {
  CHENGJIU_TABLE,
  CHENGJIU_TYPES,
  checkChengjiu,
  chengjiuCounters,
  chengjiuGroups,
} from "../../src/core/chengjiu.js";
import { parseNeed } from "../../src/core/configRuntime.js";
import { ChengjiuWindow, chengjiuNextGoal } from "../../src/ui/windows/ChengjiuWindow.js";
import type { SaveData } from "../../src/core/types.js";

type Row = { id: number; num: number; name: string; award: string; type_name?: string };
const deps = depsWith(26);

function rowsOf(type: number): Row[] {
  return [...deps.config.group<Row>(CHENGJIU_TABLE, type, "type")].sort(
    (a, b) =>
      (Number.isFinite(a.num) ? a.num : 0) - (Number.isFinite(b.num) ? b.num : 0) ||
      (Number.isFinite(a.id) ? a.id : 0) - (Number.isFinite(b.id) ? b.id : 0),
  );
}

function expectedDes(type: number, threshold: number): string {
  if (type === 1) return `累计领取福利 ${threshold} 次`;
  if (type === 2) return `家族走过 ${threshold} 天`;
  if (type === 3) return `家族人数达到 ${threshold} 人`;
  return `家族传承满 ${threshold} 年`;
}

function awardOf(row: Row): [number, number] {
  const parts = parseNeed(row.award);
  const awardType = parts[0];
  const awardAmount = parts[1];
  return parts.length >= 2 && Number.isFinite(awardType) && Number.isFinite(awardAmount)
    ? [awardType, awardAmount]
    : [0, 0];
}

function fakeCtx(data: SaveData) {
  return {
    data,
    mutate: (fn: () => void) => fn(),
    close: () => undefined,
    open: () => undefined,
    payload: undefined,
    refresh: () => undefined,
  };
}

function render(data: SaveData): string {
  return renderToStaticMarkup(createElement(ChengjiuWindow, { ctx: fakeCtx(data), deps }));
}

function groupOf(data: SaveData, type: number) {
  return chengjiuGroups(data, deps).find((g) => g.type === type)!;
}

function testId(id: string): string {
  return 'data-testid="' + id + '"';
}

describe("成就下一档 chengjiuNextGoal", () => {
  it("① 新档：四类下一档均为 (num,id) 排序首行，进度 0，名称/描述/奖励取自表与 parseNeed", () => {
    const data = newSave();
    for (const type of CHENGJIU_TYPES) {
      const first = rowsOf(type)[0]!;
      const next = chengjiuNextGoal(data, groupOf(data, type), deps);
      expect(next).not.toBeNull();
      expect(next!.id).toBe(first.id);
      expect(next!.name).toBe(String(first.name ?? ""));
      expect(next!.threshold).toBe(first.num);
      expect(next!.current).toBe(0);
      expect(next!.des).toBe(expectedDes(type, first.num));
      expect([next!.awardType, next!.awardAmount]).toEqual(awardOf(first));
    }
  });

  it("② 部分解锁：type3 解锁前两行后，下一档为首个未解锁行，进度=counters.members，其它三类仍为各自首行", () => {
    const data = newSave();
    const rows3 = rowsOf(3);
    checkChengjiu(data, deps, { day: 0, members: rows3[1]!.num, years: 0, welfare: 0 });
    const groups = chengjiuGroups(data, deps);
    const locked = data.cjInfo.lockCj["3"];
    expect(locked).toEqual([rows3[0]!.id, rows3[1]!.id]);

    const g3 = groups.find((g) => g.type === 3)!;
    const expected = rows3.find((r) => !locked.includes(r.id))!;
    const next3 = chengjiuNextGoal(data, g3, deps);
    expect(next3).not.toBeNull();
    expect(next3!.id).toBe(expected.id);
    expect(next3!.id).not.toBe(rows3[0]!.id);
    expect(next3!.id).not.toBe(rows3[1]!.id);
    expect(next3!.threshold).toBe(expected.num);
    expect(next3!.current).toBe(chengjiuCounters(data).members);
    expect(next3!.current).toBe(rows3[1]!.num);
    expect(next3!.des).toBe(expectedDes(3, expected.num));

    for (const type of [1, 2, 4]) {
      const g = groups.find((x) => x.type === type)!;
      expect(chengjiuNextGoal(data, g, deps)!.id).toBe(rowsOf(type)[0]!.id);
    }
  });

  it("③ 全解锁：四类 next 全 null，窗口不再出现下一档行、进度条与空态", () => {
    const data = newSave();
    checkChengjiu(data, deps, { day: 1e9, members: 1e9, years: 1e9, welfare: 1e9 });
    const groups = chengjiuGroups(data, deps);
    expect(groups.map((g) => g.unlocked)).toEqual(groups.map((g) => g.total));
    for (const type of CHENGJIU_TYPES) {
      expect(chengjiuNextGoal(data, groups.find((g) => g.type === type)!, deps)).toBeNull();
    }

    const html = render(data);
    expect(html).not.toContain("chengjiu-next-");
    expect(html).not.toContain("尚无成就达成");
  });

  it("④ 新档窗口：空态与四类分组同在，各含一条下一档行与进度条，下一档行内无领取按钮", () => {
    const data = newSave();
    const html = render(data);
    const groups = chengjiuGroups(data, deps);

    expect(html).toContain("尚无成就达成");
    expect(html).toContain(testId("chengjiu-scroll"));
    expect(html).toContain("下一档");
    expect(html).toContain("进度");

    for (const type of CHENGJIU_TYPES) {
      const g = groups.find((x) => x.type === type)!;
      const expected = rowsOf(type).find((r) => !g.items.some((i) => i.id === r.id))!;
      expect(g.unlocked).toBe(0);
      expect(html).toContain(g.typeName);

      const marker = testId("chengjiu-next-" + expected.id);
      expect(html.split(marker).length - 1).toBe(1);
      expect(html).toContain(testId("chengjiu-next-progress-" + expected.id));

      const start = html.indexOf(marker);
      const rowHtml = html.slice(html.lastIndexOf("<li", start), html.indexOf("</li>", start));
      expect(rowHtml).toContain("下一档");
      expect(rowHtml).toContain(String(expected.name));
      expect(rowHtml).toContain(expectedDes(type, expected.num));
      expect(rowHtml).toContain("wx-sys-row-locked");
      expect(rowHtml).not.toContain("chengjiu-claim-");
      expect(html).not.toContain(testId("chengjiu-claim-" + expected.id));
    }
    expect(html).not.toContain("chengjiu-claim-");
    expect(html).not.toContain("chengjiu-row-");
  });

  it("⑤ type3 部分解锁窗口：保留已解锁行与领取按钮，只显示该类型下一档行（不含已解锁 id），不显示空态", () => {
    const data = newSave();
    const rows3 = rowsOf(3);
    checkChengjiu(data, deps, { day: 0, members: rows3[1]!.num, years: 0, welfare: 0 });
    const html = render(data);
    const locked = data.cjInfo.lockCj["3"];
    const unlockedIds = rows3.filter((r) => locked.includes(r.id)).map((r) => r.id);
    expect(unlockedIds).toEqual([rows3[0]!.id, rows3[1]!.id]);

    const nextRow = rows3.find((r) => !locked.includes(r.id))!;
    for (const id of unlockedIds) {
      expect(html).toContain(testId("chengjiu-row-" + id));
      expect(html).toContain(testId("chengjiu-claim-" + id));
      expect(html).not.toContain(testId("chengjiu-next-" + id));
    }
    expect(html).toContain(testId("chengjiu-next-" + nextRow.id));
    expect(html).toContain(testId("chengjiu-next-progress-" + nextRow.id));
    expect(html).not.toContain("尚无成就达成");

    const lastUnlocked = unlockedIds[unlockedIds.length - 1]!;
    expect(html.indexOf(testId("chengjiu-row-" + lastUnlocked))).toBeLessThan(
      html.indexOf(testId("chengjiu-next-" + nextRow.id)),
    );
    for (const type of [1, 2, 4]) {
      expect(html).toContain(testId("chengjiu-next-" + rowsOf(type)[0]!.id));
    }
  });
});
