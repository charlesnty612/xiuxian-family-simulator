// V2 阶段三双端实测（竖 480×960 / 横 960×480）。
// 前置：dev server 已起在 127.0.0.1:5173（npm run dev）。走真实产品入口 /，用 ux2 播种页写 43 分键存档。
// 用法：node tests/evidence/ux2/verify-v3.mjs [portrait|landscape|both]
// 产物：<仓库根>/out/v2-verify/v3-*.png + v3-report-<which>.json（out/ 已被 .gitignore 忽略，不会误提交）。
//
// 验的是阶段三四件事：
// 1. 去说明书化：窗口标题条有 `?` 帮助气泡，正文不再平铺常驻规则说明；
// 2. 开局提速：字辈页的「一键随机字辈」「沿用默认并继续」；
// 3. 引导提速：「跳过全部引导」一次清空六组；
// 4. 高光播报与战斗卡片化：家族升阶触发金光印章；战斗里我方走立绘卡（敌方无头像数据仍是骨骼）。
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../../../..", import.meta.url)); // 仓库根
const OUT = REPO + "/out/v2-verify";
const BASE = "http://127.0.0.1:5173";
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9443;
const which = process.argv[2] ?? "both";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const chrome = spawn(
  CHROME,
  ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + (process.env.TEMP || ".") + "\\xxsj-v3-verify", "--no-first-run", "--disable-gpu", "--hide-scrollbars", "--window-size=1200,1000", "about:blank"],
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

/** 度量：文档/窗口横向溢出、触控目标 <44px、截断文字，以及阶段三特有的几项计数。 */
const METRICS = `(() => {
  const de = document.documentElement;
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const scope = (() => {
    const wins = Array.from(document.querySelectorAll('.wx-win')).filter(vis);
    return wins[wins.length - 1] || document.body;
  })();
  const small = [];
  for (const el of scope.querySelectorAll('button, a, input, select, textarea, [role=button]')) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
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
    helpBtn: !!scope.querySelector('[data-testid^="window-help-"]'),
    helpPop: !!scope.querySelector('[data-testid="window-help-pop"]'),
    celebrate: !!document.querySelector('[data-testid="feedback-celebrate"]'),
    cards: document.querySelectorAll('.wx-battle-card').length,
    figures: document.querySelectorAll('.wx-battle-figure').length,
    crit: document.querySelectorAll('.wx-battle-float-damage.is-crit').length,
    shake: document.querySelectorAll('.wx-battle-stage.is-shake-a, .wx-battle-stage.is-shake-b').length,
    notices: scope.querySelectorAll('.wx-notice').length,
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
        " helpBtn=" + parsed.helpBtn +
        " helpPop=" + parsed.helpPop +
        " celebrate=" + parsed.celebrate +
        " cards=" + parsed.cards +
        " figures=" + parsed.figures,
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
    for (let i = 0; i < 6; i++) {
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
  const openWindow = async (domain, windowId) => {
    await click('[data-testid="domain-' + domain + '"]', 500);
    const hasTab = await ev(`!!document.querySelector('[data-testid="domain-tabs"] [data-testid="feature-${windowId}"]')`);
    if (hasTab) await click('[data-testid="domain-tabs"] [data-testid="feature-' + windowId + '"]', 700);
    else console.log("  !! tab not found: " + windowId);
  };
  const textOf = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e ? e.innerText.replace(/\\s+/g, ' ').trim() : null; })()`);

  const run = async (tag) => {
    // 1) 播种中期存档，并把声势抬到可升阶（用来实测家族升阶的高光播报）
    await goto(BASE + "/tests/evidence/ux2/seed.html");
    for (let i = 0; i < 40; i++) {
      if (await ev(`!!window.__seeded`)) break;
      await sleep(250);
    }
    await ev(`(() => {
      const key = "xxsj_shijiaInfo";
      const info = JSON.parse(localStorage.getItem(key));
      info.impetus = 99999;
      localStorage.setItem(key, JSON.stringify(info));
      return true;
    })()`);
    await goto(BASE + "/", 2500);
    await closeAll();
    const skipMode = await skipGuide();
    console.log("  引导跳过方式=" + skipMode);
    await pauseTime();

    // 2) 去说明书化：宝物窗正文不再平铺规则说明，改由标题条 `?` 气泡按需查看
    await openWindow("vault", "baowu.baowu");
    const bao = await shot("v3-" + tag + "01-宝物-标题条帮助入口");
    console.log("  宝物窗正文含常驻规则说明=" + bao.bodyText.includes("神兵与宝甲按成员炼器系数"));
    await click('[data-testid="window-help-baowu.baowu"]', 400);
    const pop = await shot("v3-" + tag + "02-宝物-帮助气泡展开");
    console.log("  气泡文案=" + (await textOf('[data-testid="window-help-pop"]')));
    await click('[data-testid="window-help-close"]', 350);
    await shot("v3-" + tag + "03-宝物-帮助收起");
    await closeAll();

    // 大阵窗：宝玉来源说明同样收进气泡
    await openWindow("cultivation", "facility.dazhen");
    const dz = await shot("v3-" + tag + "04-大阵-无平铺说明");
    console.log("  大阵窗正文含宝玉来源=" + dz.bodyText.includes("每日探索产出"));
    await closeAll();

    // 3) 高光播报：家族升阶（声势已抬到门槛之上）触发 1.2 秒金光印章
    await openWindow("family", "economy.prestige");
    await shot("v3-" + tag + "05-评价-升阶前");
    await click('[data-guide-id="prestige-promote"]', 260);
    const cel = await shot("v3-" + tag + "06-评价-升阶高光播报");
    console.log("  升阶后 celebrate=" + cel.celebrate);
    await sleep(1400);
    const gone = await shot("v3-" + tag + "07-评价-播报自动消失");
    console.log("  1.2 秒后 celebrate=" + gone.celebrate);
    await closeAll();

    // 4) 战斗卡片化：对手家族 → 选一族 → 开战 → 我方立绘卡 + 敌方骨骼
    await openWindow("world", "duishou.panel");
    await shot("v3-" + tag + "08-对手-家族列表");
    await click('[data-testid="duishou-clan-row"]', 700);
    await shot("v3-" + tag + "09-对手-家族详情");
    const started = await click('[data-testid="duishou-battle"]', 900);
    if (started) {
      await shot("v3-" + tag + "10-战斗-战前");
      await click('[data-testid="battle-start"]', 500);
      for (let i = 1; i <= 3; i++) {
        await shot("v3-" + tag + "11-战斗-回放" + i);
        await sleep(350);
      }
      await closeAll();
    } else {
      console.log("  !! 未能发起战斗（无对手可交涉），跳过战斗实测");
      await closeAll();
    }
  };

  const runWizard = async (tag) => {
    // 5) 开局提速 + 引导提速：清空存档回到开局向导（只跑一次，因为它会覆盖播种档）
    await ev(`(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("xxsj_")) localStorage.removeItem(k); return true; })()`);
    await goto(BASE + "/", 2600);
    await shot("v3-" + tag + "20-开局-页一老祖");
    await click('[data-testid="wizard-next"]', 500);
    await shot("v3-" + tag + "21-开局-页二字辈");
    const quick = await ev(`!!document.querySelector('[data-testid="wizard-gen-quick"]')`);
    console.log("  字辈页快捷入口=" + quick);
    await click('[data-testid="wizard-gen-random"]', 500);
    await shot("v3-" + tag + "22-开局-一键随机字辈");
    await click('[data-testid="wizard-gen-default"]', 600);
    await shot("v3-" + tag + "23-开局-沿用默认并继续");
    await click('[data-guide-id="wizard-totem"]', 900);
    const g = await shot("v3-" + tag + "24-开局完成-引导层");
    console.log("  引导层可见=" + (await ev(`!!document.querySelector('[data-testid="guide-layer"]')`)));
    void g;
    const skipped = await click('[data-testid="guide-skip-all"]', 600);
    console.log("  点「跳过全部引导」=" + skipped + " → 引导层仍在=" + (await ev(`!!document.querySelector('[data-testid="guide-layer"]')`)));
    await shot("v3-" + tag + "25-跳过全部引导后");
  };

  if (which === "portrait" || which === "both") {
    await setVP(480, 960);
    await run("竖-");
  }
  if (which === "landscape" || which === "both") {
    await setVP(960, 480);
    await run("横-");
  }
  await setVP(480, 960);
  await runWizard("竖-");

  await call("Emulation.clearDeviceMetricsOverride", {});
  writeFileSync(OUT + "/v3-report-" + which + ".json", JSON.stringify(report, null, 2), "utf8");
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
