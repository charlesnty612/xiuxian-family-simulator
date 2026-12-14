import type { CSSProperties } from "react";
import type { SaveData } from "../../core/index.js";

/**
 * 新功能开放窗（shell.newFeature）：payload 由主界面传入已解锁行信息
 * （{ openId, name, num } 或裸 openId），关闭后由窗口层恢复时间并解锁下一项排队提示。
 */

export interface NewFeatureWindowContext {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
}

const pStyle: CSSProperties = { fontSize: 14, lineHeight: 1.7, color: "#4d4230", margin: "0 0 10px" };
const nameStyle: CSSProperties = { fontSize: 20, fontWeight: 600, color: "#3d3220", textAlign: "center", margin: "4px 0 10px" };
const btnStyle: CSSProperties = { padding: "8px 22px", borderRadius: 6, border: "1px solid #b8a678", background: "#e8d9ae", cursor: "pointer", fontFamily: "inherit", fontSize: 14, fontWeight: 600 };

export interface NewFeaturePayload {
  openId: number;
  name: string;
  num: number;
}

export function parseNewFeaturePayload(payload: unknown): NewFeaturePayload {
  if (typeof payload === "number" && Number.isFinite(payload)) {
    return { openId: payload, name: "", num: 0 };
  }
  if (typeof payload === "object" && payload !== null) {
    const p = payload as Record<string, unknown>;
    const openId = typeof p.openId === "number" ? p.openId : typeof p.id === "number" ? p.id : 0;
    return {
      openId,
      name: typeof p.name === "string" ? p.name : "",
      num: typeof p.num === "number" && Number.isFinite(p.num) ? p.num : 0,
    };
  }
  return { openId: 0, name: "", num: 0 };
}

export function NewFeatureWindow({ ctx }: { ctx: NewFeatureWindowContext }) {
  const info = parseNewFeaturePayload(ctx.payload);
  void ctx.data;
  return (
    // openId 是配置表 lz_open 的行号（内部字段）：只留在 data 属性里给测试与排查用，不再渲染成「功能编号：1000xx」。
    <div data-testid="newfeature-window" data-open-id={info.openId > 0 ? info.openId : undefined}>
      <div style={nameStyle} data-testid="newfeature-name">{info.name || "新功能"}</div>
      <p style={pStyle}>
        {info.num > 0
          ? "家族已历总月数达到 " + info.num + " 个月，这项功能现已开放。关闭后可在底部功能栏中找到它的入口。"
          : "家族迎来了一项新功能。关闭后可在底部功能栏中找到它的入口。"}
      </p>
      <div style={{ display: "flex", justifyContent: "center", marginTop: 12 }}>
        <button type="button" style={btnStyle} data-testid="newfeature-close" onClick={() => ctx.close()}>知道了</button>
      </div>
    </div>
  );
}
