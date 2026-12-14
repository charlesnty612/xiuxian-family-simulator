// V2 阶段二 + 事件弹窗双端实测（竖 480×960 / 横 960×480）。
// 前置：dev server 已起在 127.0.0.1:5173（npm run dev）。走真实产品入口 /，用 ux2 播种页写 43 分键存档。
// 用法：node tests/evidence/ux2/verify-v2.mjs [portrait|landscape|both]
// 产物：<仓库根>/out/v2-verify/*.png + report-<which>.json（out/ 已被 .gitignore 忽略，不会误提交）。
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url)); // miniapps/xiuxian-family
const REPO = fileURLToPath(new URL("../../../../..", import.meta.url)); // 仓库根
const OUT = REPO + "/out/v2-verify";
const BASE = "http://127.0.0.1:5173";
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9441;
const which = process.argv[2] ?? "both";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

// 每个品阶取一件神兵（type=1），用来实测品阶染色与同槽一键替换。
const baoRows = JSON.parse(readFileSync(ROOT + "/src/data/generated/tables/lz_bao.json", "utf8")).rows;
const picked = new Map();
for (const row of baoRows) {
  const pin = Number(row.pin);
  if (Number(row.type) !== 1 || !(pin >= 1 && pin <= 6) || picked.has(pin)) continue;
  picked.set(pin, { id: Number(row.id), name: String(row.name), pin });
}
const inject = [...picked.values()].sort((a, b) => a.pin - b.pin);
const lowName = inject[0].name;
const highName = inject[inject.length - 1].name;
const estateIds = JSON.parse(readFileSync(ROOT + "/src/data/generated/tables/lz_estate.json", "utf8")).rows
  .slice(0, 6)
  .map((r) => Number(r.id));

const chrome = spawn(
  CHROME,
  ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + (process.env.TEMP || ".") + "\\xxsj-v2-verify", "--no-first-run", "--disable-gpu", "--hide-scrollbars", "--window-size=1200,1000", "about:blank"],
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

/** 度量：文档横向溢出、最上层窗口/弹窗内的触控目标与截断文字、选人条与抉择卡的横向溢出。 */
const METRICS = `(() => {
  const de = document.documentElement;
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const scope = (() => {
    const popup = Array.from(document.querySelectorAll('[data-testid="event-popup"]')).filter(vis).pop();
    if (popup) return popup;
    const wins = Array.from(document.querySelectorAll('.wx-win')).filter(vis);
    return wins[wins.length - 1] || document.body;
  })();
  const rect = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };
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
  const strip = document.querySelector('.wx-bao-member-strip');
  const choices = Array.from(scope.querySelectorAll('.wx-bat-event-choice'));
  return JSON.stringify({
    vp: [innerWidth, innerHeight],
    docOverflowX: de.scrollWidth - innerWidth,
    scope: scope.getAttribute('data-testid') || String(scope.className).slice(0, 40),
    scopeRect: rect(scope),
    bodyOverflowX: body.scrollWidth - body.clientWidth,
    smallCount: small.length,
    small: small.slice(0, 12),
    clippedCount: clipped.length,
    clipped: clipped.slice(0, 10),
    strip: strip ? { rect: rect(strip), scrollW: strip.scrollWidth, clientW: strip.clientWidth, chips: strip.children.length } : null,
    choices: choices.map((c) => ({ id: c.getAttribute('data-testid'), rect: rect(c), overX: c.scrollWidth - c.clientWidth, text: (c.innerText || '').trim().replace(/\\s+/g, ' ').slice(0, 40) })),
    grades: Array.from(scope.querySelectorAll('.wx-bao-card')).map((c) => String(c.className).match(/wx-bao-grade-\\d/)?.[0] ?? '?'),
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
    console.log("shot " + name + "  docOverflowX=" + parsed.docOverflowX + " bodyOverflowX=" + parsed.bodyOverflowX + " small=" + parsed.smallCount + " clipped=" + parsed.clippedCount);
    return parsed;
  };
  const click = async (sel) => {
    const ok = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; })()`);
    if (!ok) console.log("  !! not found: " + sel);
    await sleep(600);
    return ok;
  };
  const closeTop = async () => {
    await ev(`(() => { const list = Array.from(document.querySelectorAll('[data-testid^="window-close-"]')).filter((b) => b.offsetParent !== null); const b = list[list.length - 1]; if (b) b.click(); return !!b; })()`);
    await sleep(450);
  };
  const closeAll = async () => {
    for (let i = 0; i < 6; i++) {
      const ok = await ev(`(() => { const list = Array.from(document.querySelectorAll('[data-testid^="window-close-"]')).filter((b) => b.offsetParent !== null); const b = list[list.length - 1]; if (b) b.click(); return !!b; })()`);
      if (!ok) break;
      await sleep(350);
    }
  };
  const skipGuide = async () => {
    for (let i = 0; i < 16; i++) {
      const has = await ev(`!!document.querySelector('[data-testid="guide-skip"]')`);
      if (!has) break;
      await click('[data-testid="guide-skip"]');
      await sleep(250);
    }
  };
  const pauseTime = async () => {
    const paused = await ev(`document.querySelector('[data-testid="btn-time-pause"]')?.getAttribute('aria-pressed') === 'true'`);
    if (!paused) await click('[data-testid="btn-time-pause"]');
  };
  const resumeTime = async () => {
    const paused = await ev(`document.querySelector('[data-testid="btn-time-pause"]')?.getAttribute('aria-pressed') === 'true'`);
    if (paused) await click('[data-testid="btn-time-pause"]');
  };
  /** 打开某个域，再点域内页签切到指定子系统（V2 导航归一后的入口）。 */
  const openWindow = async (domain, windowId) => {
    await click('[data-testid="domain-' + domain + '"]');
    await sleep(500);
    const hasTab = await ev(`!!document.querySelector('[data-testid="domain-tabs"] [data-testid="feature-${windowId}"]')`);
    if (hasTab) await click('[data-testid="domain-tabs"] [data-testid="feature-' + windowId + '"]');
    else console.log("  !! tab not found: " + windowId);
    await sleep(700);
  };
  /** 按宝物名找到宝库卡片，返回其第一枚按钮的文案。 */
  const baoButtonLabel = (name) => ev(`(() => {
    const card = Array.from(document.querySelectorAll('.wx-bao-card')).find((c) => c.querySelector('.wx-bao-name')?.textContent === ${JSON.stringify(name)});
    if (!card) return null;
    const btn = card.querySelector('.wx-eco-row-actions .wx-btn');
    return btn ? btn.innerText.trim() : null;
  })()`);
  const baoClick = async (name) => {
    const ok = await ev(`(() => {
      const card = Array.from(document.querySelectorAll('.wx-bao-card')).find((c) => c.querySelector('.wx-bao-name')?.textContent === ${JSON.stringify(name)});
      if (!card) return false;
      const btn = card.querySelector('.wx-eco-row-actions .wx-btn');
      if (!btn) return false;
      btn.scrollIntoView({ block: 'center' });
      btn.click();
      return true;
    })()`);
    if (!ok) console.log("  !! bao card not found: " + name);
    await sleep(700);
    return ok;
  };

  const run = async (tag) => {
    // 1) 播种中期存档 + 注入 1–6 品各一件神兵（同槽可替换）
    await goto(BASE + "/tests/evidence/ux2/seed.html");
    for (let i = 0; i < 40; i++) {
      if (await ev(`!!window.__seeded`)) break;
      await sleep(250);
    }
    await ev(`(() => {
      const key = "xxsj_baowuInfo";
      const info = JSON.parse(localStorage.getItem(key));
      for (const it of ${JSON.stringify(inject.map((i) => ({ id: i.id, num: 1, roleid: [] })))}) info.objs[String(it.id)] = it;
      localStorage.setItem(key, JSON.stringify(info));
      // 默认播种的产业都是 count=0（未建成），实测选人浮层需要先有建成产业：按 lz_estate 表逐行置 count=3
      const ckey = "xxsj_chanyInfo";
      const chany = JSON.parse(localStorage.getItem(ckey));
      for (const id of ${JSON.stringify(estateIds)}) {
        const k = String(id);
        const row = chany.objs[k] || { id, count: 0, lock: [0, 0, 0, 0, 0, 0], add: 0 };
        row.count = 3;
        if (!Array.isArray(row.lock)) row.lock = [0, 0, 0, 0, 0, 0];
        chany.objs[k] = row;
      }
      localStorage.setItem(ckey, JSON.stringify(chany));
      return true;
    })()`);
    await goto(BASE + "/", 2500);
    await closeAll();
    await skipGuide();
    await pauseTime();

    // 2) 宝物窗：选人条 + 品阶染色 + 一键替换
    await openWindow("vault", "baowu.baowu");
    const before = await shot(tag + "01-宝物-选人条与品阶");
    console.log("  grades=" + JSON.stringify(before.grades) + " strip=" + JSON.stringify(before.strip));
    await baoClick(lowName);
    await shot(tag + "02-宝物-已装备低品");
    console.log("  替换钮文案（高品）=" + (await baoButtonLabel(highName)));
    const mid = await shot(tag + "03-宝物-槽位已占出现替换");
    await baoClick(highName);
    const after = await shot(tag + "04-宝物-替换完成");
    console.log("  替换后高品钮文案=" + (await baoButtonLabel(highName)) + " / 低品钮文案=" + (await baoButtonLabel(lowName)));
    void mid;
    void after;
    // 第二个成员：选人条切换
    const second = await ev(`(() => { const chips = document.querySelectorAll('.wx-bao-member'); const c = chips[1]; if (!c) return null; c.click(); return c.getAttribute('data-testid'); })()`);
    await sleep(600);
    await shot(tag + "05-宝物-切换成员");
    console.log("  切到成员=" + second);
    await closeTop();

    // 3) 产业窗：空岗触发钮 + 选人浮层（按预计月增灵石降序）
    await openWindow("industry", "economy.estate");
    await shot(tag + "10-产业-主界面");
    const trig = await ev(`(() => { const b = document.querySelector('.wx-est-pick-btn'); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
    await sleep(800);
    await shot(tag + "11-产业-选人浮层");
    if (trig) {
      const rows = await ev(`Array.from(document.querySelectorAll('[data-testid^="estate-picker-row-"]')).map((r) => r.innerText.replace(/\\s+/g, ' ').trim().slice(0, 40))`);
      console.log("  浮层候选=" + JSON.stringify(rows));
      await click('[data-testid^="estate-picker-row-"]');
      await shot(tag + "12-产业-派人完成");
    }
    await closeAll();

    // 4) 成员详情 / 功法 / 历练（阶段二其余三窗验收）
    await openWindow("family", "roster.memberDetail");
    await shot(tag + "20-成员详情-四维卡与功法槽");
    await closeTop();
    await openWindow("cultivation", "cultivation.gongfa");
    await shot(tag + "21-功法-成员列表");
    await closeTop();
    await openWindow("world", "lilian.panel");
    await shot(tag + "22-历练-候选与推荐阵容");
    await closeAll();

    // 5) 事件弹窗：恢复时间流动，抓真实弹窗（选项卡 / 结算后）
    await resumeTime();
    let seen = 0;
    for (let i = 0; i < 160 && seen < 3; i++) {
      const has = await ev(`!!document.querySelector('[data-testid="event-popup"]')`);
      if (!has) {
        await sleep(500);
        continue;
      }
      seen += 1;
      const m = await shot(tag + "30-事件" + seen + "-选项");
      console.log("  choices=" + JSON.stringify(m.choices.map((c) => c.text)));
      const picked = await ev(`(() => { const b = Array.from(document.querySelectorAll('.wx-bat-event-choice')).find((x) => !x.disabled); if (!b) return null; b.click(); return b.getAttribute('data-testid'); })()`);
      console.log("  点选项=" + picked);
      await sleep(900);
      await shot(tag + "31-事件" + seen + "-结算后");
      // 多步事件继续点，直到弹窗关闭
      for (let k = 0; k < 4; k++) {
        const again = await ev(`!!document.querySelector('[data-testid="event-popup"] .wx-bat-event-choice')`);
        if (!again) break;
        await ev(`(() => { const b = Array.from(document.querySelectorAll('.wx-bat-event-choice')).find((x) => !x.disabled); if (b) b.click(); })()`);
        await sleep(800);
      }
    }
    if (seen === 0) console.log("  !! 未抓到事件弹窗");
    await pauseTime();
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
  writeFileSync(OUT + "/report-" + which + ".json", JSON.stringify(report, null, 2), "utf8");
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
