import type { SaveData } from "../../core/index.js";
import { Card, WxButton } from "../components/index.js";

/**
 * 新功能开放窗（shell.newFeature）：payload 由主界面传入本次新解锁的功能
 * （{ openId, name, num, des?, where?, items? } 或裸 openId），关闭后由窗口层恢复时间。
 *
 * 体验打磨第 18 批：
 * - 显示 lz_open 功能简介（des）与准确入口位置（where，见 shell/domains.ts featureWhereText）；
 * - 一次解锁多项时合并成一窗（items），不再连续弹 N 次「知道了」；
 * - 旧 payload（只带 openId/name/num）仍兼容：缺 des/where 时回落为通用说明。
 */

export interface NewFeatureWindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

export interface NewFeatureItem {
  openId: number;
  name: string;
  des?: string;
  where?: string;
}

export interface NewFeaturePayload {
  openId: number;
  name: string;
  num: number;
  des: string;
  where: string;
  /** 本次一起开放的全部新功能（按解锁表顺序）；为空表示旧式单条载荷。 */
  items: NewFeatureItem[];
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function parseItem(raw: unknown): NewFeatureItem | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  const openId = typeof p.openId === "number" ? p.openId : typeof p.id === "number" ? p.id : 0;
  const item: NewFeatureItem = { openId, name: str(p.name) || "新功能" };
  const des = str(p.des);
  const where = str(p.where);
  if (des) item.des = des;
  if (where) item.where = where;
  return item;
}

export function parseNewFeaturePayload(payload: unknown): NewFeaturePayload {
  if (typeof payload === "number" && Number.isFinite(payload)) {
    return { openId: payload, name: "", num: 0, des: "", where: "", items: [] };
  }
  if (typeof payload === "object" && payload !== null) {
    const p = payload as Record<string, unknown>;
    const openId = typeof p.openId === "number" ? p.openId : typeof p.id === "number" ? p.id : 0;
    const name = str(p.name);
    const num = typeof p.num === "number" && Number.isFinite(p.num) ? p.num : 0;
    const des = str(p.des);
    const where = str(p.where);
    const items: NewFeatureItem[] = Array.isArray(p.items)
      ? p.items.map(parseItem).filter((x): x is NewFeatureItem => x !== null)
      : [];
    return { openId, name, num, des, where, items };
  }
  return { openId: 0, name: "", num: 0, des: "", where: "", items: [] };
}

export function NewFeatureWindow({ ctx }: { ctx: NewFeatureWindowContext }) {
  const info = parseNewFeaturePayload(ctx.payload);
  void ctx.data;
  const multi = info.items.length > 1;
  const single = info.items[0];
  const des = info.des || single?.des || "";
  const where = info.where || single?.where || "";
  const title = info.name || single?.name || "新功能";
  // openId 是配置表 lz_open 的行号（内部字段）：只留在 data 属性里给测试与排查用，不渲染给玩家看。
  return (
    <div
      className="wx-stack"
      data-testid="newfeature-window"
      data-open-id={info.openId > 0 ? info.openId : undefined}
      data-count={String(multi ? info.items.length : 1)}
    >
      {multi ? (
        <>
          <Card>
            <div className="wx-sys-newfeature-name" data-testid="newfeature-name">
              {"家族迎来 " + info.items.length + " 项新功能"}
            </div>
            <p className="wx-sys-help-p">家族传承至今，以下功能已解锁，关闭后可在对应入口找到。</p>
          </Card>
          <ul className="wx-sys-newfeature-list" data-testid="newfeature-items">
            {info.items.map((it) => (
              <li
                key={it.openId > 0 ? String(it.openId) : it.name}
                className="wx-sys-newfeature-item"
                data-testid={"newfeature-item-" + it.openId}
              >
                <strong className="wx-sys-newfeature-item-name">{it.name}</strong>
                {it.des ? <span className="wx-sys-newfeature-item-des">{it.des}</span> : null}
                {it.where ? (
                  <span className="wx-sys-newfeature-item-where" data-testid={"newfeature-where-" + it.openId}>
                    {"入口：" + it.where}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <Card>
          <div className="wx-sys-newfeature-name" data-testid="newfeature-name">
            {title}
          </div>
          {des ? (
            <p className="wx-sys-help-p" data-testid="newfeature-desc">{des}</p>
          ) : null}
          <p className="wx-sys-help-p">
            {info.num > 0
              ? "家族已历总月数达到 " + info.num + " 个月，这项功能现已开放。"
              : "家族迎来了一项新功能。"}
            {where ? "入口：" + where + "。" : "关闭后可在主界面底部五域导航中找到它的入口。"}
          </p>
        </Card>
      )}
      <div className="wx-row wx-row-between wx-sys-newfeature-actions">
        <span />
        <WxButton variant="primary" testId="newfeature-close" onClick={() => ctx.close()}>
          知道了
        </WxButton>
      </div>
    </div>
  );
}
