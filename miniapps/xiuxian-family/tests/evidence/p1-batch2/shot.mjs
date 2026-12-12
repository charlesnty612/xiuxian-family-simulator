/**
 * P1 第二批实测：零依赖 CDP 截图器（只用于取证，不进产品包）。
 *
 * 为什么不用 chrome --screenshot：那条路的 --virtual-time-budget 只推进定时器，
 * rAF 不被驱动，而真实游戏壳的时间推进正是 rAF（GameSession.startTimeLoop），
 * 于是「真实壳自然触发」在虚拟时间下永远不会跨日。本脚本改用 CDP 以真实时间跑页，
 * 轮询到目标 DOM 后再 Page.captureScreenshot 落盘。
 *
 * 用法：node shot.mjs <scenario> [--port 9333]
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PAGE_BASE = "http://127.0.0.1:5205/tests/evidence/p1-batch2/";
const OUT_DIR = "D:\\VibeCoding\\MiniApp\\修仙家族模拟器\\miniapps\\xiuxian-family\\tests\\evidence\\p1-batch2\\";

/** 弹窗类型判定（事件包 type 由 EventWindow 写到 data-event-type）。 */
const POPUP = (type) =>
  "(() => { const el = document.querySelector('[data-testid=\"event-popup\"]'); return !!el && el.getAttribute('data-event-type') === '" + type + "'; })()";
const NO_POPUP = "(() => !document.querySelector('[data-testid=\"event-popup\"]'))()";

const SCENARIOS = {
  // 真实壳：16/6/5 存档 → rAF 推进 1 天 → 6/6 定时型印记觉醒（type 7）自然弹窗
  "shell-stampwake": {
    url: PAGE_BASE + "seed.html?case=stampwake",
    steps: [
      { waitFor: POPUP(7), timeout: 30000 },
      { settle: 400 },
      { shot: "17-shell-stampwake-natural.png" },
    ],
  },
  // 真实壳：出生日恰逢 6/6 —— 出生公告与印记觉醒两个包都发（旧实现会吞掉 type 7）
  "shell-birth-on-0606": {
    url: PAGE_BASE + "seed.html?case=birth-on-0606",
    steps: [
      { waitFor: "(() => document.querySelectorAll('[data-testid=\"event-popup\"]').length >= 2)()", timeout: 30000 },
      { settle: 500 },
      { shot: "20-shell-birth-on-0606-both.png" },
      { eval: "(() => [...document.querySelectorAll('[data-testid=\"event-popup\"]')].map(el => ({ type: el.getAttribute('data-event-type'), title: el.querySelector('h2')?.textContent ?? '' })))()" },
      // 关掉最上面的 type 7，露出下面的出生公告（证明两个包是叠着开出来的，不是一个窗改内容）
      { eval: "(() => { const wins = [...document.querySelectorAll('[data-testid=\"event-popup\"]')]; const top = wins[wins.length - 1]; const b = [...top.querySelectorAll('button')].find(x => x.textContent.trim() === '关闭'); if (b) b.click(); return wins.length; })()" },
      { settle: 600 },
      { shot: "21-shell-birth-on-0606-underneath.png" },
      { eval: "(() => [...document.querySelectorAll('[data-testid=\"event-popup\"]')].map(el => el.getAttribute('data-event-type')))()" },
    ],
  },
  // 诊断：取选项按钮的真实 textContent（核对文案里的引号/半角括号是不是渲染错觉）
  "harness-text": {
    url: PAGE_BASE + "harness.html?case=trader",
    steps: [
      { waitFor: "(() => document.querySelectorAll('[aria-label=\"事件选项\"] button').length > 0)()", timeout: 15000 },
      { eval: "(() => [...document.querySelectorAll('[aria-label=\"事件选项\"] button')].map(b => b.textContent))()" },
    ],
  },
  // 真实壳：16/3/5 存档 + 胚胎 day=1 → 次日出世 → bornIds 非空 → 生育线自动型出生公告（type 3）
  "shell-birth": {
    url: PAGE_BASE + "seed.html?case=birth",
    steps: [
      { waitFor: POPUP(3), timeout: 30000 },
      { settle: 400 },
      { shot: "18-shell-birth-natural.png" },
      // 关窗后时间继续推进：证明这是真实壳里的一个普通事件窗，不是死画面
      { eval: "(() => { const b = [...document.querySelectorAll('[data-testid=\"event-popup\"] button')].find(x => x.textContent.trim() === '关闭'); if (b) b.click(); return !!b; })()" },
      { waitFor: NO_POPUP, timeout: 10000 },
      { settle: 1500 },
      { shot: "19-shell-birth-after-close.png" },
    ],
  },
};

const urlArg = process.argv.indexOf("--url");
/** 通用取值模式：node shot.mjs --dump --url <本地页面 URL> —— 打印弹窗标题/正文/结果句/选项原文。
 *  用于核对截图读数而不必反复开图（同一 URL 与截图一一对应）。 */
const DUMP_STEPS = [
  { waitFor: "(() => { const el = document.querySelector('[data-testid=\"event-popup\"]'); if (!el) return false; return el.querySelectorAll('[aria-label=\"事件选项\"] button').length > 0 || !!el.querySelector('[data-testid=\"event-success\"]'); })()", timeout: 20000 },
  { eval: "(() => { const el = document.querySelector('[data-testid=\"event-popup\"]'); if (!el) return 'NO POPUP'; return JSON.stringify({ type: el.getAttribute('data-event-type'), title: el.querySelector('h2')?.textContent ?? '', body: el.querySelector('p')?.textContent ?? '', details: [...el.querySelectorAll('[aria-label=\"事件明细\"] li')].map(li => li.textContent), options: [...el.querySelectorAll('[aria-label=\"事件选项\"] button')].map(b => b.textContent), success: el.querySelector('[data-testid=\"event-success\"]')?.textContent ?? '', failure: el.querySelector('[data-testid=\"event-failure\"]')?.textContent ?? '', result: el.querySelector('[role=\"status\"]')?.textContent ?? '', banner: document.getElementById('banner')?.textContent ?? '' }); })()" },
];

const scenarioKey = process.argv[2];
const scenario = urlArg > 0
  ? { url: process.argv[urlArg + 1], steps: DUMP_STEPS }
  : SCENARIOS[scenarioKey];
if (!scenario) {
  console.error("unknown scenario: " + scenarioKey + " (have: " + Object.keys(SCENARIOS).join(", ") + ")");
  process.exit(2);
}
const portArg = process.argv.indexOf("--port");
const port = portArg > 0 ? Number(process.argv[portArg + 1]) : 9333;
const profile = (process.env.TEMP ?? ".") + "\\xxsj-cdp-" + port;

const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
  "--window-size=1280,900", "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
  "--no-first-run", "--no-default-browser-check", "about:blank",
], { stdio: "ignore" });

function rpc(ws, id, method, params = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("cdp timeout: " + method)), 20000);
    const onMessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id !== id) return;
      clearTimeout(timer);
      ws.removeEventListener("message", onMessage);
      if (msg.error) reject(new Error(method + " → " + JSON.stringify(msg.error)));
      else resolve(msg.result);
    };
    ws.addEventListener("message", onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function pageTarget() {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch { /* 端口还没起来 */ }
    await sleep(100);
  }
  throw new Error("no page target on " + port);
}

async function main() {
  const target = await pageTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", () => resolve(), { once: true });
    ws.addEventListener("error", (e) => reject(new Error("ws error " + String(e?.type ?? ""))), { once: true });
  });
  let seq = 0;
  const call = (method, params) => rpc(ws, ++seq, method, params);
  await call("Page.enable");
  await call("Runtime.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

  const evaluate = async (expression) => {
    const r = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: false });
    if (r.exceptionDetails) return { error: r.exceptionDetails.text };
    return { value: r.result?.value };
  };

  await call("Page.navigate", { url: scenario.url });

  const log = [];
  for (const step of scenario.steps) {
    if (step.waitFor) {
      const deadline = Date.now() + (step.timeout ?? 15000);
      let ok = false;
      while (Date.now() < deadline) {
        const r = await evaluate(step.waitFor);
        if (r.value === true) { ok = true; break; }
        await sleep(100);
      }
      if (!ok) throw new Error("waitFor 超时：" + step.waitFor);
      log.push("waitFor ok");
    }
    if (step.eval) {
      const r = await evaluate(step.eval);
      log.push("eval → " + JSON.stringify(r));
    }
    if (step.settle) await sleep(step.settle);
    if (step.shot) {
      const shot = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      writeFileSync(OUT_DIR + step.shot, Buffer.from(shot.data, "base64"));
      const probe = await evaluate(
        "(() => ({ date: document.querySelector('[data-testid=\"date-display\"]')?.textContent ?? '', " +
        "status: document.querySelector('[data-testid=\"save-status\"]')?.textContent ?? '', " +
        "popupTitle: document.querySelector('[data-testid=\"event-popup\"] h2')?.textContent ?? '', " +
        "popupType: document.querySelector('[data-testid=\"event-popup\"]')?.getAttribute('data-event-type') ?? '', " +
        "success: document.querySelector('[data-testid=\"event-success\"]')?.textContent ?? '', " +
        "clickedDays: 0 }))()",
      );
      log.push("shot " + step.shot + " ← " + JSON.stringify(probe.value ?? probe.error));
    }
  }
  console.log(JSON.stringify({ scenario: scenarioKey, url: scenario.url, log }, null, 2));
  ws.close();
}

main()
  .then(() => { chrome.kill(); process.exit(0); })
  .catch((err) => { console.error("FAILED: " + (err?.message ?? err)); chrome.kill(); process.exit(1); });
