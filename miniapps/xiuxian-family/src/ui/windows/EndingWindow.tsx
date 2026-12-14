/**
 * 家族结局窗（shell.ending）：展示传承结局（立族满 100 年）或灭族结局（无在世成员且无胚胎）。
 * 结局数据不进 payload，直接从存档判定（endingInfoOf），所以从事件总线直开、手工开窗与单测 renderToString 同形。
 * - 传承结局：「继续传承」关窗继续经营；
 * - 灭族结局：「重开新档」需二次确认（requestReset 清档重开），也可「留在族谱」关窗回看。
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { defaultGameConfig } from "../../core/configRuntime.js";
import { endingInfoOf } from "../../core/endings.js";
import type { SaveData } from "../../core/types.js";
import { playSfx } from "../audio/index.js";
import { DescList, EmptyState, Notice, WxButton } from "../components/index.js";

export interface EndingWindowCtx {
  data: SaveData;
  mutate: (fn: () => void) => void;
  close: () => void;
  open: (id: string, payload?: unknown) => void;
  payload: unknown;
  refresh: () => void;
  requestReset?: () => void;
}

export function EndingWindow({ ctx }: { ctx: EndingWindowCtx }): ReactElement {
  const info = endingInfoOf(ctx.data, defaultGameConfig);
  const [confirming, setConfirming] = useState(false);

  if (!info) {
    return (
      <section aria-label="家族结局" className="wx-bat-window" data-testid="ending-window" data-ending-kind="none">
        <EmptyState text="家族仍在传承，暂无结局。" />
      </section>
    );
  }

  const extinct = info.kind === "extinct";
  return (
    <section
      aria-label="家族结局"
      className="wx-bat-window"
      data-testid="ending-window"
      data-ending-kind={info.kind}
    >
      <header className="wx-bat-event-head" data-testid="ending-head">
        <span className="wx-bat-event-seal" data-tone={extinct ? "warn" : "gold"}>
          {extinct ? "灭族" : "传承"}
        </span>
        <h2 className="wx-bat-event-title" data-testid="ending-title">{info.title}</h2>
      </header>
      <p className="wx-bat-event-body" data-testid="ending-body">{info.body}</p>
      <DescList
        dense
        items={info.lines.map((l) => ({ label: l.label, value: l.value }))}
      />
      {extinct ? (
        confirming ? (
          <Notice tone="warn" testId="ending-restart-confirm-note">
            {"确认重开？将清空当前存档，从第 1 年重新立族。"}
          </Notice>
        ) : null
      ) : (
        <Notice tone="info" testId="ending-legacy-note">
          {"结局已记入族谱：此后仍可继续经营家族，不会重复弹出本窗。"}
        </Notice>
      )}
      <div className="wx-bat-actions">
        {extinct ? (
          confirming ? (
            <>
              <WxButton
                variant="primary"
                testId="ending-restart-confirm"
                onClick={() => {
                  playSfx("click");
                  if (typeof ctx.requestReset === "function") ctx.requestReset();
                  else ctx.close();
                }}
              >
                {"确认重开（清空当前存档）"}
              </WxButton>
              <WxButton
                variant="ghost"
                testId="ending-restart-cancel"
                onClick={() => {
                  playSfx("cancel");
                  setConfirming(false);
                }}
              >
                {"再想想"}
              </WxButton>
            </>
          ) : (
            <>
              <WxButton
                variant="primary"
                testId="ending-restart"
                onClick={() => {
                  playSfx("click");
                  setConfirming(true);
                }}
              >
                {"重开新档"}
              </WxButton>
              <WxButton
                variant="ghost"
                testId="ending-close"
                onClick={() => {
                  playSfx("cancel");
                  ctx.close();
                }}
              >
                {"留在族谱"}
              </WxButton>
            </>
          )
        ) : (
          <WxButton
            variant="primary"
            testId="ending-continue"
            onClick={() => {
              playSfx("click");
              ctx.close();
            }}
          >
            {"继续传承"}
          </WxButton>
        )}
      </div>
    </section>
  );
}

export default EndingWindow;
