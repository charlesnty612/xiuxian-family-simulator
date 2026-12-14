// UX2 二轮诊断截图脚本：无头 Chrome + CDP，走真实产品入口（/），两档视口（竖 480×960 / 横 960×480）。
// 用法：node tests/evidence/ux2/shot.mjs [portrait|landscape|both]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = "http://127.0.0.1:5173";
const OUT = "D:/VibeCoding/MiniApp/修仙家族模拟器/UI-UX二轮诊断截图";
const PORT = 9433;
const profile = (process.env.TEMP || ".") + "\\xxsj-ux2-profile";
const which = process.argv[2] ?? "both";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const chrome = spawn(
  CHROME,
  ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + profile, "--no-first-run", "--disable-gpu", "--hide-scrollbars", "--window-size=1200,1000", "about:blank"],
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

const METRICS = `(() => {
  const de = document.documentElement;
  const rect = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };
  const small = [];
  for (const el of document.querySelectorAll('button, a, input, select, textarea, [role=button]')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (r.height < 44 || r.width < 44) small.push({ t: (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 16), w: Math.round(r.width), h: Math.round(r.height), c: String(el.className).slice(0, 44) });
  }
  const clipped = [];
  for (const el of document.querySelectorAll('*')) {
    if (el.children.length) continue;
    const cs = getComputedStyle(el);
    if (cs.overflow === 'hidden' || cs.textOverflow === 'ellipsis') {
      if (el.scrollWidth > el.clientWidth + 1) clipped.push({ t: (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 22), sw: el.scrollWidth, cw: el.clientWidth });
    }
  }
  const win = document.querySelector('.wx-win');
  const body = document.querySelector('.wx-win-body');
  return JSON.stringify({
    vp: [innerWidth, innerHeight],
    overflowX: de.scrollWidth - innerWidth,
    topbar: rect('[data-testid="topbar"]'),
    nav: rect('[data-testid="feature-bar"]'),
    map: rect('.wx-shell-map, [data-testid="family-map"]'),
    win: rect('.wx-win'),
    winBodyScroll: body ? [body.scrollHeight, body.clientHeight] : null,
    smallCount: small.length,
    small: small.slice(0, 14),
    clippedCount: clipped.length,
    clipped: clipped.slice(0, 10),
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
  const setVP = async (w, h) => call("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: true });
  const goto = async (url) => {
    await call("Page.navigate", { url });
    await sleep(1800);
  };
  const shot = async (name) => {
    const { data } = await call("Page.captureScreenshot", { format: "png" });
    const file = OUT + "/" + name + ".png";
    writeFileSync(file, Buffer.from(data, "base64"));
    let metrics = "";
    try {
      metrics = await ev(METRICS);
    } catch (e) {
      metrics = "metrics-error:" + e.message;
    }
    report.push({ name, metrics: JSON.parse(metrics) });
    console.log("shot " + name);
  };
  const click = async (sel) => {
    const ok = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; })()`);
    if (!ok) console.log("  !! not found: " + sel);
    await sleep(650);
    return ok;
  };
  const closeTop = async () => {
    await ev(`(() => { const list = Array.from(document.querySelectorAll('[data-testid^="window-close-"]')).filter((b) => b.offsetParent !== null); const b = list[list.length - 1]; if (b) b.click(); return !!b; })()`);
    await sleep(450);
  };
  const closeDrawer = async () => {
    await ev(`document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
    await sleep(350);
  };
  const openEntry = async (id) => {
    // 先确保抽屉打开（主栏没有该入口时），点行，再收起抽屉。
    const inMain = await ev(`!!document.querySelector('.wx-shell-feature-main [data-testid="feature-${id}"]')`);
    if (!inMain) {
      const open = await ev(`document.querySelector('[data-testid="feature-drawer"]')?.getAttribute('data-open') === 'true'`);
      if (!open) await click('[data-testid="feature-more"]');
    }
    await click(`[data-testid="feature-${id}"]`);
    await closeDrawer();
  };
  const clearStorage = async () => {
    await ev(`localStorage.clear(); sessionStorage.clear(); true`);
  };

  const fresh = async (tag) => {
    await goto(BASE + "/");
    await clearStorage();
    await goto(BASE + "/");
    await shot(tag + "01-首局-向导页1");
    await click('[data-testid="wizard-next"]');
    await shot(tag + "02-首局-向导页2");
    await click('[data-guide-id="wizard-next-gen"]');
    await shot(tag + "03-首局-向导页3");
    await click('[data-guide-id="wizard-totem"]');
    await sleep(900);
    await shot(tag + "04-首局-开局后");
    for (let i = 0; i < 8; i++) {
      const has = await ev(`!!document.querySelector('[data-testid="guide-skip"]')`);
      if (!has) break;
      await click('[data-testid="guide-skip"]');
      await sleep(300);
    }
    await shot(tag + "05-首局-主界面");
    await click('[data-testid="feature-more"]');
    await shot(tag + "06-首局-更多抽屉");
    await closeDrawer();
  };

  const WINDOWS = [
    ["roster.memberDetail", "成员详情"],
    ["cultivation.gongfa", "功法"],
    ["cultivation.peak", "仙峰"],
    ["economy.estate", "产业"],
    ["economy.kufang", "库房"],
    ["economy.totem", "图腾"],
    ["economy.prestige", "评价"],
    ["duishou.panel", "对手"],
    ["lilian.panel", "历练"],
    ["wubi.panel", "武比"],
    ["zudi.panel", "祖地"],
    ["baowu.baowu", "宝物"],
    ["liandan.pool", "炼丹"],
    ["baowu.lianqi", "炼器"],
    ["zhifu.pool", "制符"],
    ["facility.dimai", "地脉"],
    ["facility.lingwen", "灵纹"],
    ["facility.dazhen", "大阵"],
    ["qiandao.panel", "福利"],
    ["chengjiu.panel", "成就"],
    ["youjian.panel", "邮件"],
    ["qiankun.panel", "乾坤宝箱"],
    ["paiming.panel", "排名"],
    ["shell.settings", "设置"],
    ["shell.help", "帮助"],
    ["shell.jiasu", "加速"],
    ["roster.rename", "改名"],
  ];

  const seeded = async (tag) => {
    await goto(BASE + "/tests/evidence/ux2/seed.html");
    for (let i = 0; i < 40; i++) {
      if (await ev(`!!window.__seeded`)) break;
      await sleep(250);
    }
    await goto(BASE + "/");
    await sleep(1200);
    await shot(tag + "10-中期-主界面");
    await click('[data-testid="feature-more"]');
    await shot(tag + "11-中期-更多抽屉");
    await closeDrawer();
    let i = 12;
    for (const [id, label] of WINDOWS) {
      const n = String(i++).padStart(2, "0");
      await openEntry(id);
      await shot(tag + n + "-中期-" + label);
      await closeTop();
    }
  };

  if (which === "portrait" || which === "both") {
    await setVP(480, 960);
    await fresh("竖-");
    await seeded("竖-");
  }
  if (which === "landscape" || which === "both") {
    await setVP(960, 480);
    await fresh("横-");
    await seeded("横-");
  }
  await call("Emulation.clearDeviceMetricsOverride", {});
  writeFileSync(OUT + "/metrics-" + which + ".json", JSON.stringify(report, null, 2), "utf8");
  ws.close();
  console.log("done");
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
