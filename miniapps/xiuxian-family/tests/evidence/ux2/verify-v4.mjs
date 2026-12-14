// V2.1 双端实测（竖 480×960 / 横 960×480）。
// 前置：dev server 已起在 127.0.0.1:5173（npm run dev）。走真实产品入口 /，用 ux2 播种页写 43 分键存档。
// 用法：node tests/evidence/ux2/verify-v4.mjs [portrait|landscape|both]
// 产物：<仓库根>/out/v2-verify/v4-*.png + v4-report-<which>.json（out/ 已被 .gitignore 忽略）。
//
// 验的是 V2.1 四件事：
// 1. 挂机节奏：设置里三个偏好开关（静默化 / 保持时间流动 / 只看在世）、主屏「收菜」浮标与待办汇总、
//    普通事件静默化（自动包不弹窗只写动态）、看面板时时间照常流动；
// 2. 天骄星标与家谱：节点金边、只看在世隐藏已故、定位族长/最强；
// 3. 视听微反馈：领奖后资源条正向飘字；
// 4. 桌面快捷键（空格 / 1–5 / R / Esc）与家族编年史只读页签。
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../../../..", import.meta.url));
const OUT = REPO + "/out/v2-verify";
const BASE = "http://127.0.0.1:5173";
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9444;
const which = process.argv[2] ?? "both";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const chrome = spawn(
  CHROME,
  ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + (process.env.TEMP || ".") + "\\xxsj-v4-verify", "--no-first-run", "--disable-gpu", "--hide-scrollbars", "--window-size=1200,1000", "about:blank"],
  { stdio: "ignore" },
);

let seq = 0;
const rpc = (ws, method, params) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    const t = setTimeout(() => reject(new Error("timeout " + method)), 30000);
    const on = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id === id) {
        clearTimeout(t);
        ws.removeEventListener("message", on);
        m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
      }
    };
    ws.addEventListener("message", on);
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });

async function pageTarget() {
  for (let i = 0; i < 80; i++) {
    try {
      const l = await (await fetch("http://127.0.0.1:" + PORT + "/json/list")).json();
      const p = l.find((t) => t.type === "page");
      if (p) return p;
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  throw new Error("no target");
}

/** 度量：横向溢出、触控目标 <44px、截断文字，以及 V2.1 特有的几项计数。 */
const METRICS = `(() => {
  const de = document.documentElement;
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const scope = (() => {
    const wins = Array.from(document.querySelectorAll('.wx-win')).filter(vis);
    return wins[wins.length - 1] || document.body;
  })();
  const small = [];
  for (const el of scope.querySelectorAll('button, a, input, select, textarea, [role=button]')) {
    // 视觉隐藏的命中代理（自定义开关的 1×1 透明 input）量它的真实命中区（label）。
    const cs0 = getComputedStyle(el);
    if (cs0.opacity === '0') continue;
    const target = el.tagName === 'INPUT' && el.type === 'checkbox' ? (el.closest('label') || el) : el;
    if (!vis(target)) continue;
    const r = target.getBoundingClientRect();
    if (r.height < 44 || r.width < 44) small.push({ t: (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 18), w: Math.round(r.width), h: Math.round(r.height), c: String(el.className).slice(0, 40) });
  }
  const clipped = [];
  for (const el of scope.querySelectorAll('*')) {
    if (el.children.length || !vis(el)) continue;
    const cs = getComputedStyle(el);
    if ((cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1) {
      clipped.push({ t: (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 22), sw: el.scrollWidth, cw: el.clientWidth });
    }
  }
  const body = scope.querySelector('.wx-win-body') || scope;
  const bodyText = (body.innerText || '').replace(/\\s+/g, ' ');
  return JSON.stringify({
    vp: [innerWidth, innerHeight],
    docOverflowX: de.scrollWidth - innerWidth,
    scope: scope.getAttribute('data-testid') || String(scope.className).slice(0, 40),
    bodyOverflowX: body.scrollWidth - body.clientWidth,
    smallCount: small.length,
    small: small.slice(0, 12),
    clippedCount: clipped.length,
    clipped: clipped.slice(0, 10),
    todoFloat: !!document.querySelector('[data-testid="todo-float"]'),
    todoWindow: !!document.querySelector('[data-testid="todo-window"]'),
    chronicle: !!document.querySelector('[data-testid="chronicle-window"]'),
    starredNodes: document.querySelectorAll('.wx-shell-map-node[data-starred="true"]').length,
    deadNodes: document.querySelectorAll('.wx-shell-map-node[data-dead="true"]').length,
    allNodes: document.querySelectorAll('.wx-shell-map-node').length,
    eventPopup: !!document.querySelector('[data-testid="window-events.popup"]'),
    feedRows: document.querySelectorAll('[data-testid^="event-feed"] [data-testid^="feed-row"], .wx-shell-feed-row').length,
    bodyText: bodyText.slice(0, 400),
  });
})()`;

async function main() {
  const target = await pageTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", () => res(), { once: true });
    ws.addEventListener("error", () => rej(new Error("ws")), { once: true });
  });
  const call = (m, p) => rpc(ws, m, p);
  await call("Page.enable", {});
  await call("Runtime.enable", {});
  const ev = async (e) => {
    const r = await call("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails));
    return r.result.value;
  };
  const report = [];
  const notes = [];
  const note = (k, v) => {
    notes.push({ k, v });
    console.log("  " + k + " = " + JSON.stringify(v));
  };
  const setVP = (w, h) => call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  const goto = async (url, wait = 1800) => {
    await call("Page.navigate", { url });
    await sleep(wait);
  };
  const shot = async (name) => {
    const { data } = await call("Page.captureScreenshot", { format: "png" });
    writeFileSync(OUT + "/" + name + ".png", Buffer.from(data, "base64"));
    let metrics = "";
    try {
      metrics = await ev(METRICS);
    } catch (e) {
      metrics = JSON.stringify({ error: e.message });
    }
    const parsed = JSON.parse(metrics);
    report.push({ name, ...parsed });
    console.log(
      "shot " + name +
        "  docOverflowX=" + parsed.docOverflowX +
        " bodyOverflowX=" + parsed.bodyOverflowX +
        " small=" + parsed.smallCount +
        " clipped=" + parsed.clippedCount +
        " todoFloat=" + parsed.todoFloat +
        " todoWindow=" + parsed.todoWindow +
        " chronicle=" + parsed.chronicle +
        " starred=" + parsed.starredNodes +
        " dead=" + parsed.deadNodes +
        " popup=" + parsed.eventPopup,
    );
    return parsed;
  };
  const click = async (sel, wait = 600) => {
    const ok = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; })()`);
    if (!ok) console.log("  !! not found: " + sel);
    await sleep(wait);
    return ok;
  };
  const closeAll = async () => {
    for (let i = 0; i < 8; i++) {
      const ok = await ev(`(() => { const list = Array.from(document.querySelectorAll('[data-testid^="window-close-"]')).filter((b) => b.offsetParent !== null); const b = list[list.length - 1]; if (!b) return false; b.click(); return true; })()`);
      if (!ok) break;
      await sleep(350);
    }
  };
  const skipGuide = async () => {
    const hasAll = await ev(`!!document.querySelector('[data-testid="guide-skip-all"]')`);
    if (hasAll) {
      await click('[data-testid="guide-skip-all"]', 500);
      return "skip-all";
    }
    for (let i = 0; i < 16; i++) {
      const has = await ev(`!!document.querySelector('[data-testid="guide-skip"]')`);
      if (!has) break;
      await click('[data-testid="guide-skip"]', 250);
    }
    return "skip-group";
  };
  const pauseTime = async () => {
    const paused = await ev(`document.querySelector('[data-testid="btn-time-pause"]')?.getAttribute('aria-pressed') === 'true'`);
    if (!paused) await click('[data-testid="btn-time-pause"]');
  };
  const resumeTime = async () => {
    const paused = await ev(`document.querySelector('[data-testid="btn-time-pause"]')?.getAttribute('aria-pressed') === 'true'`);
    if (paused) await click('[data-testid="btn-time-pause"]');
  };
  const openWindow = async (domain, windowId) => {
    await click('[data-testid="domain-' + domain + '"]', 500);
    const hasTab = await ev(`!!document.querySelector('[data-testid="domain-tabs"] [data-testid="feature-${windowId}"]')`);
    if (hasTab) await click('[data-testid="domain-tabs"] [data-testid="feature-' + windowId + '"]', 700);
    else console.log("  !! tab not found: " + windowId);
  };
  const textOf = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e ? e.innerText.replace(/\\s+/g, ' ').trim() : null; })()`);
  const prefs = () => ev(`(() => { const raw = localStorage.getItem("xiuxian_ui_prefs_v1"); return raw ? JSON.parse(raw) : null; })()`);
  const setPrefs = (patch) =>
    ev(`(() => {
      const key = "xiuxian_ui_prefs_v1";
      const cur = JSON.parse(localStorage.getItem(key) || "{}");
      const next = Object.assign({ starredRoleIds: [], silentEvents: false, keepTimeFlow: false, hideDead: false, muted: false }, cur, ${JSON.stringify(patch)});
      localStorage.setItem(key, JSON.stringify(next));
      return next;
    })()`);
  const dateText = () => ev(`(() => { const e = document.querySelector('[data-testid="date-display"]'); return e ? (e.getAttribute('title') || e.innerText) : null; })()`);
  /** 等待期间把冒出来的事件弹窗关掉，避免它（强制阻塞）干扰时间流动的观察。 */
  const settlePopups = async (ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      await ev(`(() => { const b = document.querySelector('[data-testid="window-close-events.popup"]'); if (b && b.offsetParent !== null) b.click(); return !!b; })()`);
      await sleep(250);
    }
  };
  const key = async (k, code, vk) => {
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, text: k === " " ? " " : undefined });
    await call("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await sleep(450);
  };
  /** 往真实事件总线丢一个自动型包（与 App 订阅的是同一个模块实例）。 */
  const emitAuto = (title) =>
    ev(`(async () => {
      const m = await import("/src/ui/shell/eventBus.ts");
      return m.emitEvent({ type: 9, roleIds: [], payload: { requiresPlayerChoice: false, title: ${JSON.stringify(title)}, successText: "体魄精进。", body: "日常播报。", options: [] } });
    })()`);

  const run = async (tag) => {
    // 1) 播种中期存档
    await goto(BASE + "/tests/evidence/ux2/seed.html");
    for (let i = 0; i < 40; i++) {
      if (await ev(`!!window.__seeded`)) break;
      await sleep(250);
    }
    await ev(`localStorage.removeItem("xiuxian_ui_prefs_v1")`);
    await goto(BASE + "/", 2500);
    await closeAll();
    const skipMode = await skipGuide();
    console.log("  引导跳过方式=" + skipMode);
    await pauseTime();
    note("初始偏好（应为 null=未写过）", await prefs());

    // 2) 设置窗：三个 V2.1 偏好开关（存 localStorage，不碰存档）
    await click('[data-testid="top-settings"]', 800);
    const hasPrefs = await ev(`!!document.querySelector('[data-testid="settings-prefs"]')`);
    note("设置窗偏好区可见", hasPrefs);
    await shot("v4-" + tag + "01-设置-挂机与显示开关");
    await click('[data-testid="settings-silent-events"]', 300);
    await click('[data-testid="settings-keep-time-flow"]', 300);
    await click('[data-testid="settings-hide-dead"]', 300);
    note("点完三个开关后的偏好", await prefs());
    await ev(`(() => { const e = document.querySelector('[data-testid="settings-shortcuts"]'); if (e) e.scrollIntoView({ block: 'center' }); return true; })()`);
    await shot("v4-" + tag + "02-设置-快捷键说明");
    await closeAll();

    // 3) 主屏「收菜」浮标 + 待办汇总：连续领取，并抓资源飘字
    const floatOk = await ev(`!!document.querySelector('[data-testid="todo-float"]')`);
    note("主屏收菜浮标可见", floatOk);
    await ev(`(() => { window.__floats = 0; const mo = new MutationObserver(() => { window.__floats = document.querySelectorAll('[data-testid^="resource-float-"]').length + (window.__floats || 0); }); mo.observe(document.body, { subtree: true, childList: true }); return true; })()`);
    await click('[data-testid="todo-float"]', 800);
    const todoOpen = await ev(`!!document.querySelector('[data-testid="todo-window"]')`);
    note("待办汇总窗打开", todoOpen);
    await shot("v4-" + tag + "03-待办汇总-清单");
    const before = await ev(`(() => { const e = document.querySelector('[data-testid="resource-gold"]'); return e ? e.innerText.replace(/\\s+/g, ' ') : null; })()`);
    await click('[data-testid="todo-run-all"]', 900);
    const after = await ev(`(() => { const e = document.querySelector('[data-testid="resource-gold"]'); return e ? e.innerText.replace(/\\s+/g, ' ') : null; })()`);
    note("一键收菜前后灵石条", { before, after });
    note("收菜期间出现的资源飘字节点数", await ev(`window.__floats || 0`));
    await shot("v4-" + tag + "04-待办汇总-收菜结果");
    await closeAll();

    // 4) 家族编年史（只读子页签）
    await openWindow("family", "family.chronicle");
    const chron = await shot("v4-" + tag + "05-家族-编年史");
    note("编年史始祖文案", await textOf('[data-testid="chronicle-founder"]'));
    note("编年史境界条目数", await ev(`document.querySelectorAll('[data-testid="chronicle-realms"] li').length`));
    void chron;
    await closeAll();

    // 5) 星标：成员详情点星标 → 家谱节点金边；只看在世隐藏已故
    const firstNode = await ev(`(() => { const n = document.querySelector('[data-testid^="family-node-"]'); if (!n) return null; n.scrollIntoView({ block: 'center' }); n.click(); return n.getAttribute('data-testid'); })()`);
    note("点开的家谱节点", firstNode);
    await sleep(800);
    const starBtn = await ev(`!!document.querySelector('[data-testid="member-star"]')`);
    note("成员详情星标钮可见", starBtn);
    await shot("v4-" + tag + "06-成员详情-星标前");
    await click('[data-testid="member-star"]', 500);
    await closeAll();
    const starred = await shot("v4-" + tag + "07-家谱-星标金边");
    note("星标节点数", starred.starredNodes);
    note("家谱节点总数 / 已故节点数（只看在世已开 → 已故应为 0）", { all: starred.allNodes, dead: starred.deadNodes });
    await click('[data-testid="scale-toggle"]', 400);
    await shot("v4-" + tag + "08-家谱-工具组展开");

    // 6) 桌面快捷键：空格暂停/继续、1–5 直达、R 回中、Esc 关窗
    const pausedBefore = await ev(`document.querySelector('[data-testid="btn-time-pause"]')?.getAttribute('aria-pressed')`);
    await ev(`document.activeElement && document.activeElement.blur && document.activeElement.blur()`);
    await key(" ", "Space", 32);
    const pausedAfter = await ev(`document.querySelector('[data-testid="btn-time-pause"]')?.getAttribute('aria-pressed')`);
    note("空格前后暂停态", { pausedBefore, pausedAfter });
    await key("2", "Digit2", 50);
    const cultWin = await ev(`!!document.querySelector('[data-testid^="window-"]')`);
    note("按 2 后有窗口打开", cultWin);
    await shot("v4-" + tag + "09-快捷键-按2直达修炼域");
    await key("Escape", "Escape", 27);
    const afterEsc = await ev(`document.querySelectorAll('[data-testid^="window-close-"]').length`);
    note("Esc 后剩余可关窗口数", afterEsc);
    await key("r", "KeyR", 82);
    note("按 R 后无异常（家谱回中）", true);
    await closeAll();

    // 7) 普通事件静默化：关偏好 → 自动包弹窗；开偏好 → 只写动态流
    await setPrefs({ silentEvents: false });
    await goto(BASE + "/", 2200);
    await closeAll();
    await skipGuide();
    await pauseTime();
    await emitAuto("体能训练·关偏好");
    await sleep(700);
    const popupOff = await ev(`!!document.querySelector('[data-testid="window-events.popup"]')`);
    note("关闭静默：自动包弹窗", popupOff);
    await shot("v4-" + tag + "10-静默关闭-自动包弹窗");
    await closeAll();

    await setPrefs({ silentEvents: true });
    await goto(BASE + "/", 2200);
    await closeAll();
    await skipGuide();
    await pauseTime();
    await emitAuto("体能训练·开偏好");
    await sleep(700);
    const popupOn = await ev(`!!document.querySelector('[data-testid="window-events.popup"]')`);
    const feedText = await textOf('[data-testid="event-feed"]');
    note("开启静默：自动包不弹窗", !popupOn);
    note("开启静默：动态流含该事件", (feedText || "").includes("体能训练·开偏好"));
    await shot("v4-" + tag + "11-静默开启-只写动态流");

    // 8) 看面板时保持时间流动：开偏好后打开普通面板，日期仍推进；关偏好则停住
    await setPrefs({ keepTimeFlow: true });
    await goto(BASE + "/", 2200);
    await closeAll();
    await skipGuide();
    await resumeTime();
    await openWindow("vault", "baowu.baowu");
    note("时间条旁开关文案（应为 流动）", await textOf('[data-testid="time-keep-flow"]'));
    const d1 = await dateText();
    await settlePopups(2600);
    const d2 = await dateText();
    note("保持流动：开面板后日期是否推进", { d1, d2, moved: d1 !== d2 });
    await shot("v4-" + tag + "12-保持时间流动-面板中日期推进");
    await closeAll();

    await setPrefs({ keepTimeFlow: false });
    await goto(BASE + "/", 2200);
    await closeAll();
    await skipGuide();
    await resumeTime();
    await openWindow("vault", "baowu.baowu");
    note("时间条旁开关文案（应为 停表）", await textOf('[data-testid="time-keep-flow"]'));
    const d3 = await dateText();
    await settlePopups(2600);
    const d4 = await dateText();
    note("默认口径：开面板后日期停住", { d3, d4, moved: d3 !== d4 });
    await closeAll();
  };

  if (which === "portrait" || which === "both") {
    await setVP(480, 960);
    await run("竖-");
  }
  if (which === "landscape" || which === "both") {
    await setVP(960, 480);
    await run("横-");
  }

  await call("Emulation.clearDeviceMetricsOverride", {});
  writeFileSync(OUT + "/v4-report-" + which + ".json", JSON.stringify({ notes, report }, null, 2), "utf8");
  ws.close();
  console.log("done → " + OUT);
}

main()
  .then(() => {
    chrome.kill();
    process.exit(0);
  })
  .catch((e) => {
    console.error("FAIL " + e.message);
    chrome.kill();
    process.exit(1);
  });
