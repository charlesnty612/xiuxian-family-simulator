// UX2 探针：竖屏 480×960 播种中期存档后执行若干 DOM/样式断言，输出 JSON。
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = "http://127.0.0.1:5173";
const PORT = 9434;
const profile = (process.env.TEMP || ".") + "\\xxsj-ux2-probe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + profile, "--no-first-run", "--disable-gpu", "--window-size=1200,1000", "about:blank"], { stdio: "ignore" });
let seq = 0;
const rpc = (ws, method, params) => new Promise((resolve, reject) => {
  const id = ++seq; const t = setTimeout(() => reject(new Error("timeout " + method)), 30000);
  const on = (ev) => { const m = JSON.parse(ev.data); if (m.id === id) { clearTimeout(t); ws.removeEventListener("message", on); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); } };
  ws.addEventListener("message", on); ws.send(JSON.stringify({ id, method, params: params || {} }));
});
async function pageTarget() { for (let i = 0; i < 80; i++) { try { const l = await (await fetch("http://127.0.0.1:" + PORT + "/json/list")).json(); const p = l.find((t) => t.type === "page"); if (p) return p; } catch { /* retry */ } await sleep(250); } throw new Error("no target"); }

const PROBES = {
  drawerStack: `(() => {
    const drawer = document.querySelector('[data-testid="feature-drawer"]');
    const nav = document.querySelector('[data-testid="feature-bar"]');
    const map = document.querySelector('[data-testid="family-map"]');
    const tb = document.querySelector('[data-testid="family-scale-toolbar"]');
    const toggle = document.querySelector('[data-testid="scale-toggle"]');
    const cs = (e) => { const s = getComputedStyle(e); return { position: s.position, zIndex: s.zIndex, transform: s.transform, filter: s.filter, opacity: s.opacity, isolation: s.isolation, willChange: s.willChange, contain: s.contain }; };
    const r = toggle.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return JSON.stringify({ drawer: cs(drawer), nav: cs(nav), map: cs(map), toolbar: cs(tb), toggleRect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], topAtToggle: top ? (top.getAttribute('data-testid') || top.className || top.tagName) : null });
  })()`,
  topbarRows: `(() => {
    const bar = document.querySelector('[data-testid="topbar"]');
    const rb = document.querySelector('[data-testid="resource-bar"]').getBoundingClientRect();
    const tb = document.querySelector('[data-testid="time-controls"]').getBoundingClientRect();
    const chips = Array.from(document.querySelectorAll('.wx-shell-resource-chip')).map((c) => { const r = c.getBoundingClientRect(); return [c.getAttribute('data-testid'), Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; });
    const totem = document.querySelector('[data-testid="totem-entry"]').getBoundingClientRect();
    return JSON.stringify({ topbar: [Math.round(bar.getBoundingClientRect().width), Math.round(bar.getBoundingClientRect().height)], resourceBar: [Math.round(rb.top), Math.round(rb.height)], timeBar: [Math.round(tb.top), Math.round(tb.height)], totem: [Math.round(totem.top), Math.round(totem.height)], chips });
  })()`,
  mapNodes: `(() => {
    const nodes = Array.from(document.querySelectorAll('[data-testid^="family-node-"]')).map((n) => { const r = n.getBoundingClientRect(); return [n.getAttribute('data-testid'), Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; });
    const map = document.querySelector('[data-testid="family-map"]').getBoundingClientRect();
    const canvas = document.querySelector('[data-testid="family-canvas"]');
    return JSON.stringify({ map: [Math.round(map.top), Math.round(map.height)], canvasTransform: canvas ? canvas.style.transform : null, nodes });
  })()`,
};

async function main() {
  const target = await pageTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", () => res(), { once: true }); ws.addEventListener("error", () => rej(new Error("ws")), { once: true }); });
  const call = (m, p) => rpc(ws, m, p);
  await call("Page.enable", {}); await call("Runtime.enable", {});
  const ev = async (e) => { const r = await call("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails)); return r.result.value; };
  await call("Emulation.setDeviceMetricsOverride", { width: 480, height: 960, deviceScaleFactor: 2, mobile: true });
  await call("Page.navigate", { url: BASE + "/tests/evidence/ux2/seed.html" }); await sleep(1800);
  for (let i = 0; i < 40; i++) { if (await ev(`!!window.__seeded`)) break; await sleep(250); }
  await call("Page.navigate", { url: BASE + "/" }); await sleep(2500);
  const out = {};
  out.topbarRows = JSON.parse(await ev(PROBES.topbarRows));
  out.mapNodes = JSON.parse(await ev(PROBES.mapNodes));
  await ev(`document.querySelector('[data-testid="feature-more"]').click()`); await sleep(800);
  out.drawerStack = JSON.parse(await ev(PROBES.drawerStack));
  writeFileSync("D:/VibeCoding/MiniApp/修仙家族模拟器/UI-UX二轮诊断截图/probe.json", JSON.stringify(out, null, 2), "utf8");
  console.log(JSON.stringify(out, null, 2));
  ws.close();
}
main().then(() => { chrome.kill(); process.exit(0); }).catch((e) => { console.error("FAIL " + e.message); chrome.kill(); process.exit(1); });
