/**
 * P2-B 浏览器实测：零依赖 CDP 驱动（Node 内置 WebSocket + fetch）。
 * 每个 shot 步都在同一次渲染状态里先取 DOM 读数、再截 PNG，读数写进 readings.json，
 * 保证「图上可见的值」与「记录的值」同源。
 * 用法：node tests/evidence/p2-b/shot.mjs [场景名]
 * 前置：vite dev 已在 127.0.0.1:5205 提供服务（脚本不负责起服务）。
 */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PAGE = "http://127.0.0.1:5205/tests/evidence/p2-b/";
const OUT = "D:\\VibeCoding\\MiniApp\\修仙家族模拟器\\miniapps\\xiuxian-family\\tests\\evidence\\p2-b\\";

/**
 * 页面侧读数函数（在浏览器里执行）：只采图上可见文本，并分段标注。
 * - save：图上可见值（顶部资源条五个 chip 的原文 + 当前窗口 innerText 里的关键片段）；
 * - state：图上不可见的后台快照，字段统一 invisible_ 前缀，只作程序核对，不冒充图面读数。
 */
function readState() {
  var pick = function (sel) { return document.querySelector(sel); };
  var pickAll = function (sel) { return [].slice.call(document.querySelectorAll(sel)); };
  var roots = pickAll('section[data-testid^="window-"]');
  var win = roots.length ? roots[roots.length - 1] : null;
  var winText = win ? (win.innerText || "").replace(/\s+/g, " ").trim() : "";
  // 事件弹窗不是壳窗口节点（events.html 直接渲染 events.popup），单独采正文，避免读数留空。
  var pop = pick('[data-testid="event-popup"]');
  var popupText = pop ? (pop.innerText || "").replace(/\s+/g, " ").trim() : "";
  // 战斗胜负横幅：终局句可能被长列表挤到视口外，读数必须能直读。
  var bannerHit = (function () {
    var m = document.body.innerText.match(/我方[胜负][^\n]{0,40}共 \d+ 次出手/);
    return m ? m[0] : "";
  })();
  var saveSnap = null;
  if (window.__p2bEvent && window.__p2bEvent.data) saveSnap = window.__p2bEvent.data;
  else {
    var rawSnap = {}; var any = false;
    for (var k = 0; k < localStorage.length; k++) { try { var key = localStorage.key(k) || ""; if (key.indexOf("xxsj_") === 0) { rawSnap[key.slice(5)] = JSON.parse(localStorage.getItem(key)); any = true; } } catch (e) {} }
    if (any) saveSnap = rawSnap;
  }
  var num = function (v) { return typeof v === "number" && Number.isFinite(v) ? v : 0; };
  var textOf = function (el) { return el ? (el.textContent || "").replace(/\s+/g, " ").trim() : ""; };
  var chipText = function (sel) { var el = pick(sel); return el ? textOf(el) : ""; };
  var visibleResources = {
    gold: chipText('[data-testid="resource-gold"]'),
    diamond: chipText('[data-testid="resource-diamond"]'),
    tuiyan: chipText('[data-testid="resource-tuiyan"]'),
    shenyuan: chipText('[data-testid="resource-shenyuan"]'),
    dazhenNum: chipText('[data-testid="resource-dazhen"]')
  };
  var grab = function (re) { var m = winText.match(re); return m ? m[0] : ""; };
  var visible = {
    resources: visibleResources,
    window: {
      date: chipText('[data-testid="date-display"]'),
      wubiPairs: grab(/配对 \d+ 组|当前配对 \d+ 组|\d+ 组对战/),
      wubiScore: grab(/积分 \d+|总分 \d+/),
      zudiState: grab(/今日(已|未)(探索|出发)/),
      zudiNum: grab(/黑曜宝玉[^，。；]{0,12}/),
      lilianDays: grab(/剩余 \d+ 天|\d+ 天后归来/),
      battleBanner: grab(/我方(胜|负)[^·]{0,8}· 共 \d+ 次出手/)
    },
    note: "visible=图上可见值（资源条 chip 文本与当前窗口 innerText 提取）"
  };
  var state = null;
  if (saveSnap) {
    var sr1 = saveSnap.roleInfo1 ? Object.values(saveSnap.roleInfo1.objs || {}) : [];
    var sr3 = saveSnap.roleInfo3 ? Object.values(saveSnap.roleInfo3.objs || {}) : [];
    state = { note: "图上不可见：保存快照全量字段，仅供程序核对，不作图面读数" };
    state.invisible_gold = num(saveSnap.base && saveSnap.base.gold);
    state.invisible_dazhenNum = num(saveSnap.dazhenInfo && saveSnap.dazhenInfo.num);
    state.invisible_duisNum = num(saveSnap.base && saveSnap.base.duisNum);
    state.invisible_duishouAdd = num(saveSnap.base && saveSnap.base.duishouAdd);
    state.invisible_ds1 = saveSnap.dsInfo1 ? Object.keys(saveSnap.dsInfo1.objs || {}).length : 0;
    state.invisible_ds2 = saveSnap.dsInfo2 ? Object.keys(saveSnap.dsInfo2.objs || {}).length : 0;
    state.invisible_ds3 = saveSnap.dsInfo3 ? Object.keys(saveSnap.dsInfo3.objs || {}).length : 0;
    state.invisible_wubiPairs = saveSnap.wubiInfo ? (saveSnap.wubiInfo.wubirole || []).length : 0;
    state.invisible_wubiRoles = saveSnap.wubiInfo ? (saveSnap.wubiInfo.role || []).length : 0;
    state.invisible_wubiScores = sr3.map(function (r) { return num(r && r.wbjf); });
    state.invisible_wubiTitles = sr3.map(function (r) { return num(r && r.wbch); });
    state.invisible_lilianRuns = saveSnap.lilianInfo ? Object.keys(saveSnap.lilianInfo.objs || {}).length : 0;
    state.invisible_lilianDays = saveSnap.lilianInfo ? Object.values(saveSnap.lilianInfo.objs || {}).map(function (r) { return num(r && r.days); }) : [];
    state.invisible_zudiState = num(saveSnap.zudiInfo && saveSnap.zudiInfo.state);
    state.invisible_zudiArr = saveSnap.zudiInfo ? (saveSnap.zudiInfo.arr || []).length : 0;
    state.invisible_kfInfoRows = saveSnap.kfInfo ? Object.keys(saveSnap.kfInfo.objs || {}).length : 0;
    state.invisible_impetus = num(saveSnap.shijiaInfo && saveSnap.shijiaInfo.impetus);
    state.invisible_members = sr1.length;
    state.invisible_qualified = sr1.filter(function (r) { return num(r && r.jinjie) >= 34; }).length;
  }
  return {
    banner: ((pick("#banner") && pick("#banner").textContent) || "").trim(),
    windowTitle: win ? ((win.querySelector("header span") && win.querySelector("header span").textContent) || "") : "",
    windowTestId: win ? win.getAttribute("data-testid") : "",
    windowText: winText.slice(0, 1800),
    groups: pickAll('[data-testid^="feature-group-"]').map(function (g) { return g.getAttribute("data-testid").slice(14); }),
    features: pickAll('[data-testid^="feature-"]').map(function (b) { return { id: (b.getAttribute("data-testid") || "").slice(8), text: (b.textContent || "").trim().slice(0, 30), locked: b.getAttribute("data-locked") === "true" }; }),
    popupText: popupText.slice(0, 1500),
    battleBanner: bannerHit,
    eventType: pick('[data-testid="event-popup"]') ? pick('[data-testid="event-popup"]').getAttribute("data-event-type") : "",
    eventTitle: pick('[data-testid="event-popup"] h2') ? pick('[data-testid="event-popup"] h2').textContent : "",
    options: pickAll('[aria-label="事件选项"] button').map(function (b) { return { text: b.textContent.trim().slice(0, 60), disabled: !!b.disabled }; }),
    success: pick('[data-testid="event-success"]') ? pick('[data-testid="event-success"]').textContent : "",
    failure: pick('[data-testid="event-failure"]') ? pick('[data-testid="event-failure"]').textContent : "",
    result: pick('[role="status"]') ? pick('[role="status"]').textContent : "",
    save: visible,
    state: state
  };
}
const READ_EXPR = "(" + readState.toString() + ")()";

const exprFeatureReady = function (id) { return "(() => !!document.querySelector('[data-testid=\"feature-" + id + "\"]'))()"; };
const exprOpenWin = function (id) {
  return "(() => { var b = document.querySelector('[data-testid=\"feature-" + id + "\"]'); if (!b) return 'NO FEATURE'; b.click(); return 'clicked'; })()";
};
const exprWinReady = function (id) { return "(() => !!document.querySelector('[data-testid=\"window-" + id + "\"]'))()"; };
/** 窗内点按钮：默认跳过关闭类（× 与「关闭」），pattern 命中优先、否则退回首个可用按钮。 */
const exprClickIn = function (id, pattern) {
  return "(() => { var root = document.querySelector('[data-testid=\"window-" + id + "\"]'); if (!root) return 'NO WINDOW'; var rx = new RegExp(" + JSON.stringify(pattern) + "); var all = [].slice.call(root.querySelectorAll('button')); var btns = all.filter(function (b) { return !b.disabled && b.textContent.trim() !== '×' && b.textContent.trim() !== '关闭'; }); var hit = btns.filter(function (b) { return rx.test(b.textContent); })[0] || btns[0]; if (!hit) return 'NO BUTTON'; hit.click(); return 'clicked:' + hit.textContent.trim().slice(0, 40); })()";
};
/** 窗内点按钮（允许命中「关闭」）：战斗窗要靠它交还战果。 */
const exprClickWithClose = function (id, pattern) {
  return "(() => { var root = document.querySelector('[data-testid=\"window-" + id + "\"]'); if (!root) return 'NO WINDOW'; var rx = new RegExp(" + JSON.stringify(pattern) + "); var all = [].slice.call(root.querySelectorAll('button')); var btns = all.filter(function (b) { return !b.disabled && b.textContent.trim() !== '×'; }); var hit = btns.filter(function (b) { return rx.test(b.textContent); })[0] || btns[0]; if (!hit) return 'NO BUTTON'; hit.click(); return 'clicked:' + hit.textContent.trim().slice(0, 40); })()";
};
/** 诊断：历练窗勾选状态与按钮可用性（只进读数日志，不改状态）。 */
const exprDiagLilian = "(() => { var root = document.querySelector('[data-testid=\"window-lilian.panel\"]'); if (!root) return 'NO WINDOW'; var boxes = [].slice.call(root.querySelectorAll('input[type=checkbox]')); var btns = [].slice.call(root.querySelectorAll('button')).filter(function (b) { return /^派遣/.test(b.textContent.trim()); }); return JSON.stringify({ boxes: boxes.length, checked: boxes.filter(function (b) { return b.checked; }).length, dispatchTotal: btns.length, dispatchEnabled: btns.filter(function (b) { return !b.disabled; }).length, firstEnabled: (btns.filter(function (b) { return !b.disabled; })[0] || {}).textContent || '', firstReason: btns.length ? btns[0].getAttribute('title') : '' }); })()";
/** 窗内勾选第一个可派成员（历练窗的 checkbox）。 */
const exprClickCand = function (id) {
  // 每个 checkbox 的 label 文本是成员名；逐个点，直到窗口里出现可用「派遣」按钮（境界门槛各不相同）。
  // 一次只勾一个：勾上→若能派遣就留下，否则取消勾选再试下一个（勾选上限 3 人，逐个试才不会全被境界门槛卡死）。
  return "(() => { var root = document.querySelector('[data-testid=\"window-" + id + "\"]'); if (!root) return 'NO WINDOW'; var boxes = function () { return [].slice.call(root.querySelectorAll('input[type=checkbox]')); }; var canDispatch = function () { var bs = [].slice.call(root.querySelectorAll('button')).filter(function (b) { return /^派遣/.test(b.textContent.trim()); }); return bs.filter(function (b) { return !b.disabled; }).length > 0; }; var all = boxes(); for (var i = 0; i < all.length; i++) { if (all[i].checked) all[i].click(); } all = boxes(); for (var j = 0; j < all.length; j++) { all[j].click(); if (canDispatch()) return 'picked#' + j + ':' + (all[j].parentElement && all[j].parentElement.textContent || '').trim().slice(0, 12); all[j].click(); } return 'NO DISPATCHABLE CANDIDATE (tried ' + all.length + ')'; })()";
};
const exprCloseWindow = function (id) {
  return "(() => { var b = document.querySelector('[data-testid=\"window-close-" + id + "\"]'); if (!b) return 'NO CLOSE'; b.click(); return 'closed " + id + "'; })()";
};
const exprWinGone = function (id) { return "(() => !document.querySelector('[data-testid=\"window-" + id + "\"]'))()"; };
const EXPR_EVENT_READY = "(() => { var el = document.querySelector('[data-testid=\"event-popup\"]'); if (!el) return false; return el.querySelectorAll('[aria-label=\"事件选项\"] button').length > 0 || !!el.querySelector('[data-testid=\"event-success\"]'); })()";
const EXPR_EVENT_CLICK = "(() => { var bs = [].slice.call(document.querySelectorAll('[data-testid=\"event-popup\"] [aria-label=\"事件选项\"] button')); var b = bs.filter(function (x) { return !x.disabled; })[0]; if (!b) return 'NO OPTION'; b.click(); return 'clicked:' + b.textContent.trim().slice(0, 36); })()";

const scenarios = [];
function addWindowScenario(name, page, id, prefix, extra) {
  const steps = [
    { waitFor: exprFeatureReady(id), timeout: 25000 },
    { eval: exprOpenWin(id) },
    { waitFor: exprWinReady(id), timeout: 20000 },
    { settle: 450 },
    { shot: prefix + "-before.png" },
  ];
  for (const s of extra) steps.push(s);
  scenarios.push({ name: name, url: PAGE + page, steps: steps });
}

// 对手家族：开窗 → 窃宝（概率行动，立即结算）→ 收服（6 人战 → 战斗窗 → 关闭交还）
scenarios.push({
  name: "duishou",
  url: PAGE + "app.html?case=duishou",
  steps: [
    { waitFor: exprFeatureReady("duishou.panel"), timeout: 25000 },
    { eval: exprOpenWin("duishou.panel") },
    { waitFor: exprWinReady("duishou.panel"), timeout: 20000 },
    { settle: 500 },
    { shot: "01-duishou-before.png" },
    { eval: exprClickIn("duishou.panel", "窃宝") },
    { settle: 600 },
    { shot: "02-duishou-action.png" },
    { eval: exprClickIn("duishou.panel", "收服") },
    { waitFor: exprWinReady("battle.zhandou"), timeout: 15000 },
    { settle: 400 },
    { shot: "03-duishou-battle-pre.png" },
    { eval: exprClickIn("battle.zhandou", "^开战$") },
    { settle: 450 },
    { eval: exprClickIn("battle.zhandou", "一次列完") },
    { settle: 450 },
    { shot: "04-duishou-battle-done.png" },
    { eval: exprClickWithClose("battle.zhandou", "^关闭$") },
    { waitFor: exprWinGone("battle.zhandou"), timeout: 15000 },
    { settle: 600 },
    { shot: "05-duishou-after.png" },
  ],
});

// 收服成功支路：（我方四维拉满）开窗 → 收服 → 战斗窗全列 → 关闭交还 → 了结数与占峰变化
scenarios.push({
  name: "duishou-win",
  url: PAGE + "app.html?case=duishou-win",
  steps: [
    { waitFor: exprFeatureReady("duishou.panel"), timeout: 25000 },
    { eval: exprOpenWin("duishou.panel") },
    { waitFor: exprWinReady("duishou.panel"), timeout: 20000 },
    { settle: 500 },
    // 本场景的初始帧与 duishou 场景逐像素相同（同一存档、同一窗口），故不重复截图：
    // 这里只证「收服成功支路」，从一次四行动之后开始取证，动作前后各一张更有信息量。
    { eval: exprClickIn("duishou.panel", "天才战") },
    { settle: 700 },
    { shot: "06-duishou-win-action.png" },
    { eval: exprClickIn("duishou.panel", "收服") },
    { waitFor: exprWinReady("battle.zhandou"), timeout: 15000 },
    { settle: 400 },
    { eval: exprClickIn("battle.zhandou", "^开战$") },
    { settle: 450 },
    { eval: exprClickIn("battle.zhandou", "一次列完") },
    { settle: 500 },
    { shot: "07-duishou-win-battle-done.png" },
    { eval: exprClickWithClose("battle.zhandou", "^关闭$") },
    { waitFor: exprWinGone("battle.zhandou"), timeout: 15000 },
    { settle: 700 },
    { shot: "08-duishou-win-after.png" },
  ],
});

// 武比：配对 → 对战 → 战斗窗（开战/回放/结算）→ 关闭交还 → 积分与称号变化
scenarios.push({
  name: "wubi",
  url: PAGE + "app.html?case=wubi",
  steps: [
    { waitFor: exprFeatureReady("wubi.panel"), timeout: 25000 },
    { eval: exprOpenWin("wubi.panel") },
    { waitFor: exprWinReady("wubi.panel"), timeout: 20000 },
    { settle: 450 },
    { shot: "01-wubi-before.png" },
    { eval: exprClickIn("wubi.panel", "出战|对战|挑战|比试") },
    { waitFor: exprWinReady("battle.zhandou"), timeout: 15000 },
    { settle: 400 },
    { shot: "02-wubi-battle-pre.png" },
    { eval: exprClickIn("battle.zhandou", "^开战$") },
    { settle: 450 },
    { shot: "03-wubi-battle-start.png" },
    { eval: exprClickIn("battle.zhandou", "一次列完") },
    { settle: 450 },
    { shot: "04-wubi-battle-done.png" },
    { eval: exprClickWithClose("battle.zhandou", "^关闭$") },
    { waitFor: exprWinGone("battle.zhandou"), timeout: 15000 },
    { settle: 500 },
    { shot: "05-wubi-after.png" },
  ],
});

// 历练：派遣（选人 → 派遣）→ 已归来队（?case=lilian-out）→ 归来结算（天资与掉宝）
scenarios.push({
  name: "lilian",
  url: PAGE + "app.html?case=lilian",
  steps: [
    { waitFor: exprFeatureReady("lilian.panel"), timeout: 25000 },
    { eval: exprOpenWin("lilian.panel") },
    { waitFor: exprWinReady("lilian.panel"), timeout: 20000 },
    { settle: 450 },
    { shot: "01-lilian-before.png" },
    { eval: exprClickCand("lilian.panel") },
    { settle: 300 },
    { eval: exprDiagLilian },
    { shot: "02-lilian-picked.png" },
    { eval: exprClickIn("lilian.panel", "^派遣") },
    { settle: 600 },
    { shot: "03-lilian-dispatched.png" },
  ],
});
scenarios.push({
  name: "lilian-out",
  url: PAGE + "app.html?case=lilian-out",
  steps: [
    { waitFor: exprFeatureReady("lilian.panel"), timeout: 25000 },
    { eval: exprOpenWin("lilian.panel") },
    { waitFor: exprWinReady("lilian.panel"), timeout: 20000 },
    { settle: 450 },
    { shot: "04-lilian-returned-before.png" },
    { eval: exprClickIn("lilian.panel", "归来结算") },
    { settle: 700 },
    { shot: "05-lilian-settled.png" },
  ],
});

// 祖地：未探索（宝玉 0，大阵都升不了）→ 出发探索 → 产玉后状态与宝玉变化
scenarios.push({
  name: "zudi",
  url: PAGE + "app.html?case=zudi",
  steps: [
    { waitFor: exprFeatureReady("zudi.panel"), timeout: 25000 },
    { eval: exprOpenWin("zudi.panel") },
    { waitFor: exprWinReady("zudi.panel"), timeout: 20000 },
    { settle: 450 },
    { shot: "01-zudi-before.png" },
    { eval: exprClickIn("zudi.panel", "出发探索") },
    { settle: 700 },
    { shot: "02-zudi-explored.png" },
    { eval: exprCloseWindow("zudi.panel") },
    { settle: 300 },
    { eval: exprOpenWin("facility.dazhen") },
    { waitFor: exprWinReady("facility.dazhen"), timeout: 15000 },
    { settle: 450 },
    { shot: "03-zudi-dazhen-upgradable.png" },
    { eval: exprClickIn("facility.dazhen", "^升级") },
    { settle: 700 },
    { shot: "04-zudi-dazhen-upgraded.png" },
  ],
});

[6, 16, 22, 30].forEach(function (t, i) {
  scenarios.push({
    name: "event-" + t,
    url: PAGE + "events.html?type=" + t,
    steps: [
      { waitFor: EXPR_EVENT_READY, timeout: 30000 },
      { settle: 300 },
      { shot: "1" + i + "-event-" + t + "-before.png" },
      { eval: EXPR_EVENT_CLICK },
      { settle: 600 },
      { shot: "1" + i + "-event-" + t + "-after.png" },
    ],
  });
});

const only = process.argv[2];
const runList = only ? scenarios.filter(function (s) { return s.name === only; }) : scenarios;
if (runList.length === 0) { console.error("unknown scenario: " + only); process.exit(2); }
const port = 9341;
const profile = (process.env.TEMP || ".") + "\\xxsj-p2b-cdp";

const chrome = spawn(CHROME, [
  "--headless=new",
  "--remote-debugging-port=" + port,
  "--user-data-dir=" + profile,
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-gpu",
  "--window-size=1280,900",
  "about:blank",
], { stdio: "ignore" });

let seq = 0;
function rpc(ws, id, method, params) {
  return new Promise(function (resolve, reject) {
    const timer = setTimeout(function () { reject(new Error("cdp timeout: " + method)); }, 25000);
    const onMessage = function (ev) {
      const msg = JSON.parse(ev.data);
      if (msg.id === id) {
        clearTimeout(timer);
        ws.removeEventListener("message", onMessage);
        if (msg.error) reject(new Error(method + ": " + JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    };
    ws.addEventListener("message", onMessage);
    ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
  });
}

async function pageTarget() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
      const page = list.find(function (t) { return t.type === "page" && t.webSocketDebuggerUrl; });
      if (page) return page;
    } catch (e) {}
    await sleep(200);
  }
  throw new Error("no chrome page target");
}

async function main() {
  const target = await pageTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(function (res, rej) {
    ws.addEventListener("open", function () { res(); }, { once: true });
    ws.addEventListener("error", function (e) { rej(new Error("ws error " + String(e && e.type))); }, { once: true });
  });
  const call = function (m, p) { return rpc(ws, ++seq, m, p); };
  await call("Page.enable", {});
  await call("Runtime.enable", {});
  const evaluate = async function (expr) {
    const r = await call("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    return r.result || {};
  };

  // 合并而非覆盖：分场景单独跑时保留其它场景的读数（全量跑时同名条目被替换）。
  let prev = { scenarios: [] };
  try { prev = JSON.parse(readFileSync(OUT + "readings.json", "utf8")); } catch (e) { /* 首次运行无旧文件 */ }
  const out = { generatedAt: new Date().toISOString(), page: PAGE, scenarios: [] };
  for (const sc of runList) {
    const rec = { name: sc.name, url: sc.url, shots: [], log: [] };
    await call("Page.navigate", { url: sc.url });
    for (const step of sc.steps) {
      if (step.waitFor) {
        const deadline = Date.now() + (step.timeout || 15000);
        let ok = false;
        while (Date.now() < deadline) {
          const r = await evaluate(step.waitFor);
          if (r.value === true) { ok = true; break; }
          await sleep(120);
        }
        if (!ok) throw new Error(sc.name + " waitFor timeout: " + step.waitFor.slice(0, 120));
        rec.log.push("waitFor ok");
      }
      if (step.eval) {
        const r = await evaluate(step.eval);
        rec.log.push("eval -> " + JSON.stringify(r));
      }
      if (step.settle) await sleep(step.settle);
      if (step.shot) {
        const read = await evaluate(READ_EXPR);
        const shot = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
        writeFileSync(OUT + step.shot, Buffer.from(shot.data, "base64"));
        rec.shots.push({ file: step.shot, read: read.value || read.error || null });
        rec.log.push("shot " + step.shot);
      }
    }
    out.scenarios.push(rec);
  }
  const keep = (prev.scenarios || []).filter(function (s) { return !runList.some(function (r) { return r.name === s.name; }); });
  out.scenarios = keep.concat(out.scenarios);
  writeFileSync(OUT + "readings.json", JSON.stringify(out, null, 2), "utf8");
  console.log(JSON.stringify({ scenarios: out.scenarios.map(function (s) { return { name: s.name, shots: s.shots.length }; }) }, null, 2));
  ws.close();
}

main().then(function () { chrome.kill(); process.exit(0); })
  .catch(function (err) { console.error("FAILED: " + (err && err.message ? err.message : err)); chrome.kill(); process.exit(1); });
