import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createAudioManager,
  defaultAudioUrl,
  MAX_AUDIO_ERRORS,
  type AudioLike,
  type AudioSettingsConfig,
} from "../../src/ui/audio/index.js";
import {
  answerConfirm,
  confirmAction,
  dismissToast,
  FeedbackHost,
  getPendingConfirm,
  getToasts,
  resetFeedback,
  TOAST_DURATION_MS,
  toast,
} from "../../src/ui/feedback/index.js";

/**
 * H 线单测（P3-接口与边界.md §5.4 / P3-内部接口约定.md §3）。
 * 全部在 node 环境跑：音频用注入 fake AudioLike，反馈用模块级状态 + SSR 渲染。
 * 注意：这里只验证状态机与渲染结构，不代表人工试听过音频。
 */

interface FakeAudio extends AudioLike {
  playCalls: number;
  pauseCalls: number;
  /** 下一个 play() 的返回值：true=成功，false=被自动播放策略拒绝，Error=同步抛错。 */
  nextReject: boolean | Error;
}

interface FakeHarness {
  created: FakeAudio[];
  /** 打开后所有元素的 play() 都按自动播放策略拒绝（模拟浏览器未获手势许可）。 */
  rejectAll: boolean;
  createAudio: (url: string) => FakeAudio;
}

function makeHarness(): FakeHarness {
  const created: FakeAudio[] = [];
  const harness: FakeHarness = {
    created,
    rejectAll: false,
    createAudio: (url: string): FakeAudio => {
      const el: FakeAudio = {
        src: url,
        loop: false,
        currentTime: 0,
        playCalls: 0,
        pauseCalls: 0,
        nextReject: false,
        play(): Promise<void> {
          el.playCalls += 1;
          if (el.nextReject instanceof Error) return Promise.reject(el.nextReject);
          if (el.nextReject === true || harness.rejectAll) {
            return Promise.reject(new Error("NotAllowedError: play() blocked"));
          }
          return Promise.resolve();
        },
        pause(): void {
          el.pauseCalls += 1;
        },
      };
      created.push(el);
      return el;
    },
  };
  return harness;
}

const ALL_ON: AudioSettingsConfig = { isOpenMusic: 1, isOpenEffect: 1, isOpenEffectEmot: 1 };

/** play() 的承诺在微任务里 settle，断言前让出一次事件循环。 */
function flush(): Promise<void> {
  return Promise.resolve().then(() => undefined);
}

function bgmOf(h: FakeHarness): FakeAudio {
  const bgm = h.created.find((a) => a.src.includes("bgm_main"));
  if (!bgm) throw new Error("BGM 未创建");
  return bgm;
}

describe("音频单例：BGM 生命周期", () => {
  it("unlock 两次只创建一个 BGM，且 loop=true、URL 走 audioUrl 口径", () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio });
    mgr.syncSettings(ALL_ON);
    mgr.unlock();
    mgr.unlock();
    const bgmCount = h.created.filter((a) => a.src.includes("bgm_main")).length;
    expect(bgmCount).toBe(1);
    expect(bgmOf(h).loop).toBe(true);
    expect(bgmOf(h).src).toBe(defaultAudioUrl("bgm_main"));
    expect(defaultAudioUrl("bgm_main")).toBe("/assets/art/audio/bgm_main.mp3");
    expect(bgmOf(h).playCalls).toBe(1);
    expect(mgr.getDiagnostics().unlocked).toBe(true);
  });

  it("未解锁前 syncSettings 不播 BGM，解锁后才播", () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio });
    mgr.syncSettings(ALL_ON);
    expect(h.created.length).toBe(0);
    mgr.unlock();
    expect(bgmOf(h).playCalls).toBe(1);
  });

  it("自动播放被拒 → bgmState=blocked、记 errors、不抛未处理 rejection，下一次 unlock 重试成功", async () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio });
    mgr.syncSettings(ALL_ON);
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown): void => { unhandled.push(e); };
    process.on("unhandledRejection", onUnhandled);
    try {
      // 第一轮：浏览器拒绝自动播放
      h.rejectAll = true;
      mgr.unlock();
      await flush();
      await flush();
      expect(mgr.getDiagnostics().bgmState).toBe("blocked");
      expect(mgr.getDiagnostics().errors.some((e) => e.startsWith("bgm_main"))).toBe(true);
      // 第二轮：用户再次手势，允许播放
      h.rejectAll = false;
      mgr.unlock();
      await flush();
      expect(mgr.getDiagnostics().bgmState).toBe("playing");
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
    expect(unhandled).toEqual([]);
  });

  it("isOpenMusic=0 暂停 BGM 且状态为 disabled；重新开启后恢复播放", async () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio });
    mgr.syncSettings(ALL_ON);
    mgr.unlock();
    await flush();
    expect(mgr.getDiagnostics().bgmState).toBe("playing");
    const before = bgmOf(h).pauseCalls;
    mgr.syncSettings({ ...ALL_ON, isOpenMusic: 0 });
    expect(bgmOf(h).pauseCalls).toBe(before + 1);
    expect(mgr.getDiagnostics().bgmState).toBe("disabled");
    mgr.syncSettings(ALL_ON);
    await flush();
    expect(mgr.getDiagnostics().bgmState).toBe("playing");
  });

  it("setHidden(true) 暂停 BGM，setHidden(false) 按设置恢复；隐藏期间不播", async () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio });
    mgr.syncSettings(ALL_ON);
    mgr.unlock();
    await flush();
    const before = bgmOf(h).pauseCalls;
    mgr.setHidden(true);
    expect(bgmOf(h).pauseCalls).toBe(before + 1);
    expect(mgr.getDiagnostics().bgmState).toBe("hidden");
    const playAfterHide = bgmOf(h).playCalls;
    mgr.syncSettings(ALL_ON);
    expect(bgmOf(h).playCalls).toBe(playAfterHide);
    mgr.setHidden(false);
    await flush();
    expect(bgmOf(h).playCalls).toBe(playAfterHide + 1);
    expect(mgr.getDiagnostics().bgmState).toBe("playing");
  });

  it("隐藏时音乐关闭，回到前台后保持关闭（disabled），不会擅自开声", () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio });
    mgr.syncSettings(ALL_ON);
    mgr.unlock();
    mgr.setHidden(true);
    mgr.syncSettings({ ...ALL_ON, isOpenMusic: 0 });
    mgr.setHidden(false);
    expect(mgr.getDiagnostics().bgmState).toBe("disabled");
    expect(bgmOf(h).playCalls).toBe(1);
  });
});

describe("音频单例：音效与表情语音开关", () => {
  it("playSfx 按名缓存文件，lastSfx 跟随最近一次", () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio });
    mgr.syncSettings(ALL_ON);
    mgr.playSfx("click");
    mgr.playSfx("click");
    mgr.playSfx("award");
    expect(mgr.getDiagnostics().lastSfx).toBe("award");
    const clickCount = h.created.filter((a) => a.src === defaultAudioUrl("sfx_click")).length;
    expect(clickCount).toBe(1);
    const click = h.created.find((a) => a.src === defaultAudioUrl("sfx_click"));
    expect(click?.playCalls).toBe(2);
    expect(click?.loop).toBe(false);
    expect(h.created.some((a) => a.src === defaultAudioUrl("sfx_award"))).toBe(true);
  });

  it("isOpenEffect=0 时 playSfx no-op：不建元素、不播、不改 lastSfx", () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio });
    mgr.syncSettings(ALL_ON);
    mgr.playSfx("click");
    expect(mgr.getDiagnostics().lastSfx).toBe("click");
    mgr.syncSettings({ ...ALL_ON, isOpenEffect: 0 });
    mgr.playSfx("confirm");
    expect(mgr.getDiagnostics().lastSfx).toBe("click");
    expect(h.created.some((a) => a.src === defaultAudioUrl("sfx_confirm"))).toBe(false);
  });

  it("表情语音：301..310 映射 voice_emote_{n}，受 isOpenEffectEmot 单独控制", () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio });
    mgr.syncSettings(ALL_ON);
    mgr.playEmoteVoice(303);
    expect(h.created.some((a) => a.src === defaultAudioUrl("voice_emote_303"))).toBe(true);
    // 关表情但保留普通音效：表情静音、普通音效仍响
    mgr.syncSettings({ isOpenMusic: 1, isOpenEffect: 1, isOpenEffectEmot: 0 });
    mgr.playEmoteVoice(305);
    expect(h.created.some((a) => a.src === defaultAudioUrl("voice_emote_305"))).toBe(false);
    mgr.playSfx("event");
    expect(h.created.some((a) => a.src === defaultAudioUrl("sfx_event"))).toBe(true);
  });

  it("表情 img 越界只记 errors，不建元素", () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio });
    mgr.syncSettings(ALL_ON);
    mgr.playEmoteVoice(299);
    expect(h.created.length).toBe(0);
    expect(mgr.getDiagnostics().errors.length).toBe(1);
    expect(mgr.getDiagnostics().errors[0]).toContain("voice_emote_299");
  });
});

describe("音频单例：降级与诊断", () => {
  it("伪 URL 播放失败被记进 errors，且不抛；errors 只保留最近 20 条", async () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio });
    mgr.syncSettings(ALL_ON);
    mgr.playSfx("error");
    const sfx = h.created.find((a) => a.src === defaultAudioUrl("sfx_error"));
    if (!sfx) throw new Error("sfx 未创建");
    sfx.nextReject = new Error("NotSupportedError: 伪 URL");
    mgr.playSfx("error");
    await flush();
    expect(mgr.getDiagnostics().errors.some((e) => e.startsWith("sfx_error"))).toBe(true);
    for (let i = 0; i < MAX_AUDIO_ERRORS + 6; i += 1) mgr.playEmoteVoice(400 + i);
    expect(mgr.getDiagnostics().errors.length).toBe(MAX_AUDIO_ERRORS);
  });

  it("无 Audio 环境（canCreate=false）整体 no-op，bgmState=unavailable", () => {
    // 不注入 createAudio 且 node 下没有 Audio 全局：canCreate 应为 false。
    const mgr = createAudioManager();
    expect(mgr.getDiagnostics().bgmState).toBe("unavailable");
    mgr.unlock();
    mgr.syncSettings(ALL_ON);
    mgr.playSfx("click");
    mgr.playEmoteVoice(301);
    mgr.setHidden(true);
    mgr.setHidden(false);
    const d = mgr.getDiagnostics();
    expect(d.unlocked).toBe(false);
    expect(d.lastSfx).toBeNull();
    expect(d.errors).toEqual([]);
  });

  it("createAudio 抛错时降级为 error 状态并记录", () => {
    const mgr = createAudioManager({
      createAudio: () => {
        throw new Error("no Audio element");
      },
    });
    mgr.syncSettings(ALL_ON);
    mgr.unlock();
    const d = mgr.getDiagnostics();
    expect(d.bgmState).toBe("error");
    expect(d.errors.some((e) => e.includes("no Audio element"))).toBe(true);
  });

  it("audioUrl 可注入（A 的索引落地后换源不需改调用方）", () => {
    const h = makeHarness();
    const mgr = createAudioManager({ createAudio: h.createAudio, audioUrl: (k) => "/custom/" + k + ".ogg" });
    mgr.syncSettings(ALL_ON);
    mgr.playSfx("build");
    expect(h.created.some((a) => a.src === "/custom/sfx_build.ogg")).toBe(true);
  });
});

describe("反馈：toast", () => {
  it("toast 入栈、dismissToast 出栈，空文案被忽略", () => {
    resetFeedback();
    toast("建造完成", "success");
    toast("灵石不足", "error");
    toast("   ");
    const items = getToasts();
    expect(items.length).toBe(2);
    expect(items[0].kind).toBe("success");
    expect(items[1].message).toBe("灵石不足");
    dismissToast(items[0].id);
    expect(getToasts().length).toBe(1);
    expect(getToasts()[0].message).toBe("灵石不足");
    resetFeedback();
    expect(getToasts()).toEqual([]);
  });

  it("自动消失时长常量为 3000ms，定时器到期后自行出栈", () => {
    vi.useFakeTimers();
    try {
      resetFeedback();
      expect(TOAST_DURATION_MS).toBe(3000);
      toast("会自动消失");
      expect(getToasts().length).toBe(1);
      // 2999ms 时还在，满 3000ms 才消失
      vi.advanceTimersByTime(TOAST_DURATION_MS - 1);
      expect(getToasts().length).toBe(1);
      vi.advanceTimersByTime(1);
      expect(getToasts()).toEqual([]);
    } finally {
      vi.useRealTimers();
      resetFeedback();
    }
  });
});

describe("反馈：confirmAction", () => {
  it("answerConfirm(true) resolve true 并清空待确认", async () => {
    resetFeedback();
    const p = confirmAction({ title: "重置存档", body: "全部进度将被清空", danger: true, confirmLabel: "确定重置" });
    const pending = getPendingConfirm();
    expect(pending?.title).toBe("重置存档");
    expect(pending?.danger).toBe(true);
    answerConfirm(true);
    await expect(p).resolves.toBe(true);
    expect(getPendingConfirm()).toBeNull();
  });

  it("answerConfirm(false) resolve false", async () => {
    resetFeedback();
    const p = confirmAction({ title: "出售宝物", body: "此操作不可撤销" });
    answerConfirm(false);
    await expect(p).resolves.toBe(false);
    expect(getPendingConfirm()).toBeNull();
  });

  it("同一时刻只保留一个：新调用覆盖旧的，旧 promise 立即 resolve false", async () => {
    resetFeedback();
    const first = confirmAction({ title: "旧确认", body: "old" });
    const second = confirmAction({ title: "新确认", body: "new" });
    await expect(first).resolves.toBe(false);
    expect(getPendingConfirm()?.title).toBe("新确认");
    answerConfirm(true);
    await expect(second).resolves.toBe(true);
  });

  it("无待确认时 answerConfirm 为 no-op", () => {
    resetFeedback();
    expect(() => answerConfirm(true)).not.toThrow();
    expect(getPendingConfirm()).toBeNull();
  });
});

describe("反馈：FeedbackHost SSR 渲染", () => {
  it("空状态下渲染容器但不含确认框", () => {
    resetFeedback();
    const html = renderToStaticMarkup(createElement(FeedbackHost));
    expect(html).toContain('data-testid="feedback-host"');
    expect(html).not.toContain("feedback-confirm");
  });

  it("toast 文案进入静态标记，error 用 alert 角色", () => {
    resetFeedback();
    toast("灵石不足，无法建造", "error");
    toast("突破成功", "success");
    const html = renderToStaticMarkup(createElement(FeedbackHost));
    expect(html).toContain("灵石不足，无法建造");
    expect(html).toContain("突破成功");
    expect(html).toContain('role="alert"');
    expect(html).toContain("wx-toast-error");
    resetFeedback();
  });

  it("确认框渲染标题/正文/按钮，danger 变体带红色标题与 aria-label", () => {
    resetFeedback();
    void confirmAction({ title: "删除邮件", body: "删除后不可恢复", danger: true, confirmLabel: "删除", cancelLabel: "取消" });
    const html = renderToStaticMarkup(createElement(FeedbackHost));
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-label="删除邮件"');
    expect(html).toContain("删除后不可恢复");
    expect(html).toContain("wx-confirm-danger");
    expect(html).toContain("is-danger");
    expect(html).toContain('data-testid="feedback-confirm-ok"');
    expect(html).toContain('data-testid="feedback-confirm-cancel"');
    answerConfirm(false);
    resetFeedback();
  });
});
