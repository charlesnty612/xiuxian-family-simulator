/**
 * P1 第二批实测：一次性重拍全部 harness 用例，并在**同一次渲染**里同时落盘
 * PNG 与 DOM 读数（readings-raw.json），保证「截图 = 读数」同源，不会出现图是旧版本、
 * 读数是新版本这种对不上的情况。
 *
 * 用法：node evidence-shot.mjs
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PAGE = "http://127.0.0.1:5205/tests/evidence/p1-batch2/harness.html?";
const OUT_DIR = "D:\\VibeCoding\\MiniApp\\修仙家族模拟器\\miniapps\\xiuxian-family\\tests\\evidence\\p1-batch2\\";
const PORT = 9350;

const CASES = [
  { file: "01-yuanfen-before.png", query: "case=yuanfen" },
  { file: "02-yuanfen-wedding.png", query: "case=yuanfen&pick=0" },
  { file: "03-yuanfen-settled.png", query: "case=yuanfen&pick=0&pick2=0" },
  { file: "04-fertility-before.png", query: "case=fertility" },
  { file: "05-fertility-refresh.png", query: "case=fertility&pick=1" },
  { file: "06-birth-announce.png", query: "case=birth" },
  { file: "07-emotion-before.png", query: "case=emotion" },
  { file: "08-emotion-reroll.png", query: "case=emotion&pick=1" },
  { file: "09-stamp-wake.png", query: "case=stampwake" },
  { file: "10-stamp-change.png", query: "case=stampchange" },
  { file: "11-buy-gongfa.png", query: "case=buygongfa" },
  { file: "11b-buy-gongfa-settled.png", query: "case=buygongfa&pick=0" },
  { file: "12-qiwu.png", query: "case=qiwu" },
  { file: "13-trader.png", query: "case=trader" },
  { file: "14-estate.png", query: "case=estate" },
  { file: "14b-estate-settled.png", query: "case=estate&pick=0" },
  { file: "15-guard.png", query: "case=guard" },
  { file: "16-gongfa-window.png", query: "case=gongfa" },
];

const PROBE = `(() => {
  const el = document.querySelector('[data-testid="event-popup"]');
  const banner = document.getElementById("banner")?.innerText ?? "";
  const nums = document.getElementById("nums")?.innerText ?? "";
  if (!el) {
    const w = document.querySelector(".win");
    return { type: null, title: w?.querySelector("h2")?.textContent ?? "", windowText: w?.innerText ?? "", banner, nums };
  }
  return {
    type: el.getAttribute("data-event-type"),
    title: el.querySelector("h2")?.textContent ?? "",
    body: el.querySelector("p")?.textContent ?? "",
    details: [...el.querySelectorAll('[aria-label="事件明细"] li')].map((li) => li.textContent),
    options: [...el.querySelectorAll('[aria-label="事件选项"] button')].map((b) => b.textContent),
    success: el.querySelector('[data-testid="event-success"]')?.textContent ?? "",
    failure: el.querySelector('[data-testid="event-failure"]')?.textContent ?? "",
    result: el.querySelector('[role="status"]')?.textContent ?? "",
    banner, nums,
  };
})()`;

const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
  "--window-size=1280,900", "--remote-debugging-port=" + PORT,
  "--user-data-dir=" + (process.env.TEMP ?? ".") + "\\xxsj-cdp-" + PORT,
  "--no-first-run", "--no-default-browser-check", "about:blank",
], { stdio: "ignore" });

function rpc(ws, id, method, params = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("cdp timeout " + method)), 20000);
    const onMessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id !== id) return;
      clearTimeout(timer); ws.removeEventListener("message", onMessage);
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
      const list = await (await fetch("http://127.0.0.1:" + PORT + "/json/list")).json();
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch { /* 端口未起 */ }
    await sleep(100);
  }
  throw new Error("no page target");
}

async function main() {
  const target = await pageTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", () => res(), { once: true });
    ws.addEventListener("error", () => rej(new Error("ws error")), { once: true });
  });
  let seq = 0;
  const call = (m, p) => rpc(ws, ++seq, m, p);
  await call("Page.enable");
  await call("Runtime.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const evaluate = async (expression) => {
    const r = await call("Runtime.evaluate", { expression, returnByValue: true });
    if (r.exceptionDetails) throw new Error("eval failed: " + r.exceptionDetails.text + " / " + expression.slice(0, 120));
    return r.result?.value;
  };

  const out = [];
  for (const c of CASES) {
    await call("Page.navigate", { url: PAGE + c.query });
    // 等到「有事件窗」或「功法窗」出现
    const deadline = Date.now() + 20000;
    let ready = false;
    while (Date.now() < deadline) {
      const ok = await evaluate("(() => !!document.querySelector('[data-testid=\"event-popup\"], .win'))()");
      if (ok === true) { ready = true; break; }
      await sleep(80);
    }
    if (!ready) throw new Error("not ready: " + c.query);
    // 让 harness 的 setTimeout 点击（60/260ms）与 React 重渲染完成
    await sleep(1400);
    const shot = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    writeFileSync(OUT_DIR + c.file, Buffer.from(shot.data, "base64"));
    const probe = await evaluate(PROBE);
    out.push({ file: c.file, query: c.query, url: PAGE + c.query, probe });
    console.log("ok " + c.file + " · type=" + (probe?.type ?? "null") + " · title=" + (probe?.title ?? ""));
  }
  writeFileSync(OUT_DIR + "readings-raw.json", JSON.stringify({ generatedAt: new Date().toISOString(), cases: out }, null, 2) + "\n");
  ws.close();
}

main().then(() => { chrome.kill(); process.exit(0); }).catch((e) => { console.error("FAILED: " + (e?.message ?? e)); chrome.kill(); process.exit(1); });
