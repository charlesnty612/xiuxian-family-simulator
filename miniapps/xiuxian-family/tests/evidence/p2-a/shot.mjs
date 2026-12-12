/**
 * P2-A 浏览器实测：零依赖 CDP 驱动（Node 内置 WebSocket + fetch）。
 * 每个 shot 步都在同一次渲染状态里先取 DOM 读数、再截 PNG，读数写进 readings.json，
 * 保证「图上可见的值」与「记录的值」同源。
 * 用法：node tests/evidence/p2-a/shot.mjs [场景名]
 * 前置：vite dev 已在 127.0.0.1:5205 提供服务（脚本不负责起服务）。
 */
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PAGE = "http://127.0.0.1:5205/tests/evidence/p2-a/";
const OUT = "D:\\VibeCoding\\MiniApp\\修仙家族模拟器\\miniapps\\xiuxian-family\\tests\\evidence\\p2-a\\";

/**
 * 页面侧读数函数（在浏览器里执行）：只采图上可见文本，并分段标注。
 *
 * 规程（按页面取证规矩，最终复核口径）：
 * - save：图上可见值。顶部资源条五项按 resource-<key> 的 chip 文本读取
 *   （灵石/仙晶/推演点/神源/黑曜宝玉，含格式化后原文，如 9,001,000）；
 *   窗口数值不从存档推算，改从当前窗口 innerText 里提取与图面同源的片段
 *   （符力、丹力、图上「在装 N 件」等，见 visible.*）。
 * - state：图上不可见的后台快照（保存快照全量字段），字段名统一加
 *   invisible_ 前缀并写明「图上不可见」。它只作程序核对，不冒充图面读数。
 * - 四维只在成员详情窗口（roster.memberDetail）图面有「攻/命/防/速」
 *   展示值时才进 visible.memberStats；宝物窗图面里的「攻击 +600」是
 *   装备预览加成值，不作四维当前值读入。
 */
function readState() {
  var pick = function (sel) { return document.querySelector(sel); };
  var pickAll = function (sel) { return [].slice.call(document.querySelectorAll(sel)); };
  // 窗口根节点带精确 testid window-<id>（section）；须避开 window-layer/-backdrop/-close/-error 前缀，
  // 否则会命中关闭钮（windowText 只剩「×」）。后开的窗口在后，取最后一个根。
  var roots = pickAll('section[data-testid^="window-"]');
  var win = roots.length ? roots[roots.length - 1] : null;
  var winTextRaw = win ? (win.innerText || "") : "";
  var winText = winTextRaw.replace(/\s+/g, " ");
  // 壳内会话的操作经 mutate→flush 落盘到 localStorage（xxsj_<分键>）。
  // __p2aSave 只是播种时的原对象、与会话数据不是同一引用，读它永远不变；故统一读 localStorage。
  var saveSnap = null;
  if (window.__p2aEvent && window.__p2aEvent.data) saveSnap = window.__p2aEvent.data;
  else {
    var rawSnap = {};
    var any = false;
    for (var k = 0; k < localStorage.length; k++) { try { var key = localStorage.key(k) || ""; if (key.indexOf("xxsj_") === 0) { rawSnap[key.slice(5)] = JSON.parse(localStorage.getItem(key)); any = true; } } catch (e) {} }
    if (any) saveSnap = rawSnap;
  }
  var num = function (v) { return typeof v === "number" && Number.isFinite(v) ? v : 0; };
  var textOf = function (el) { return el ? (el.textContent || "").replace(/\s+/g, " ").trim() : ""; };
  var chipText = function (sel) { var el = pick(sel); return el ? textOf(el) : ""; };
  // 顶部资源条：按 chip 的 data-testid 读取图面原文（标签在前、数值在后），不从存档反推。
  var visibleResources = {
    gold: chipText('[data-testid="resource-gold"]'),
    diamond: chipText('[data-testid="resource-diamond"]'),
    tuiyan: chipText('[data-testid="resource-tuiyan"]'),
    shenyuan: chipText('[data-testid="resource-shenyuan"]'),
    dazhenNum: chipText('[data-testid="resource-dazhen"]')
  };
  // 窗口内可见数值：从窗口 innerText 提取（与图面同源），不从存档推算。
  var grab = function (re) { var m = winText.match(re); return m ? (m[1] !== undefined ? m[0] : m[0]) : ""; };
  var visibleWindow = {
    fuli: grab(/符力 \d+/),
    danli: grab(/丹力 \d+/),
    baowuInUse: grab(/在装 \d+ 件/),
    dimaiLevel: grab(/(黄阶|玄阶|地阶|天阶) \d+ 级/)
  };
  // 成员详情图面四维（仅详情窗打开时有值）：「四维 攻 N · 命 N · 防 N · 速 N」。
  var memberStats = "";
  var wm = winText.match(/四维\s+攻\s*[\d,]+\s*·\s*命\s*[\d,]+\s*·\s*防\s*[\d,]+\s*·\s*速\s*[\d,]+/);
  if (wm) memberStats = wm[0];
  var visible = {
    resources: visibleResources,
    window: visibleWindow,
    memberStats: memberStats,
    note: "visible=图上可见值（资源条 chip 文本与窗口 innerText 提取）"
  };
  // 图上不可见的后台快照：落盘面全量字段，统一加 invisible_ 前缀并写明。
  var state = null;
  if (saveSnap) {
    var sr3 = saveSnap.roleInfo3 ? Object.values(saveSnap.roleInfo3.objs || {}) : [];
    var sr1 = saveSnap.roleInfo1 ? Object.values(saveSnap.roleInfo1.objs || {}) : [];
    state = {
      note: "图上不可见：保存快照全量字段，仅供程序核对，不作图面读数"
    };
    state.invisible_gold = num(saveSnap.base && saveSnap.base.gold);
    state.invisible_diamond = num(saveSnap.base && saveSnap.base.diamond);
    state.invisible_shenyuan = num(saveSnap.base && saveSnap.base.shenyuan);
    state.invisible_tuiyan = num(saveSnap.base && saveSnap.base.tuiyan);
    state.invisible_dazhenNum = num(saveSnap.dazhenInfo && saveSnap.dazhenInfo.num);
    state.invisible_baowuEquipped = sr3.reduce(function (n, r) { var b = (r && r.baowu) || {}; return n + Object.keys(b).filter(function (kk) { return num(b[kk]) > 0; }).length; }, 0);
    state.invisible_baowuRows = saveSnap.baowuInfo ? Object.keys(saveSnap.baowuInfo.objs || {}).length : 0;
    state.invisible_danli = num(saveSnap.liandan && saveSnap.liandan.danli);
    state.invisible_danPos = saveSnap.liandan ? (saveSnap.liandan.pos || []).length : 0;
    state.invisible_xlAdd = num(saveSnap.liandan && saveSnap.liandan.xlAdd);
    state.invisible_fuli = num(saveSnap.zhifu && saveSnap.zhifu.fuli);
    state.invisible_fuPos = saveSnap.zhifu ? (saveSnap.zhifu.pos || []).length : 0;
    state.invisible_hpDes = num(saveSnap.zhifu && saveSnap.zhifu.hpDes);
    state.invisible_dimaiId = num(saveSnap.diMaiInfo && saveSnap.diMaiInfo.id);
    state.invisible_lwid = num(saveSnap.diMaiInfo && saveSnap.diMaiInfo.lwid);
    state.invisible_dazhenLv = saveSnap.dazhenInfo ? (saveSnap.dazhenInfo.lvArr || []).join(",") : "";
    state.invisible_dazhenAdd = saveSnap.dazhenInfo ? (saveSnap.dazhenInfo.addArr || []).join(",") : "";
    state.invisible_impetus = num(saveSnap.shijiaInfo && saveSnap.shijiaInfo.impetus);
    state.invisible_lianqi = sr1.map(function (r) { return num(r && r.lianqi); }).join(",");
    state.invisible_liandan = sr1.map(function (r) { return num(r && r.liandan); }).join(",");
    state.invisible_zhifu = sr1.map(function (r) { return num(r && r.zhifu); }).join(",");
    state.invisible_danX = (function () { var r = sr3.filter(function (x) { return x && x.danX; })[0]; return r ? num(r.danX) : 0; })();
    state.invisible_expDay = sr3.map(function (r) { return num(r && r.expDay); });
  }
  return {
    banner: ((pick("#banner") && pick("#banner").textContent) || "").trim(),
    windowTitle: win ? ((win.querySelector("header span") && win.querySelector("header span").textContent) || "") : "",
    windowTestId: win ? win.getAttribute("data-testid") : "",
    windowText: winText.slice(0, 1600),
    eventType: pick('[data-testid="event-popup"]') ? pick('[data-testid="event-popup"]').getAttribute("data-event-type") : "",
    eventTitle: pick('[data-testid="event-popup"] h2') ? pick('[data-testid="event-popup"] h2').textContent : "",
    options: pickAll('[aria-label="事件选项"] button').map(function (b) { return { text: b.textContent.trim(), disabled: !!b.disabled }; }),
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
const exprClickIn = function (id, pattern) {
  return "(() => { var root = document.querySelector('[data-testid=\"window-" + id + "\"]'); if (!root) return 'NO WINDOW'; var rx = new RegExp(" + JSON.stringify(pattern) + "); var all = [].slice.call(root.querySelectorAll('button')); var btns = all.filter(function (b) { return !b.disabled && b.textContent.trim() !== '×' && b.textContent.trim() !== '关闭'; }); var hit = btns.filter(function (b) { return rx.test(b.textContent); })[0] || btns[0]; if (!hit) return 'NO BUTTON'; hit.click(); return 'clicked:' + hit.textContent.trim().slice(0, 40); })()";
};
const exprClickNode = function () {
  // 取证存档为老祖(1)+配偶(2)+三子(3,4,5)：详情窗点在三子之首(3)，他在 seed 里已挂结丹三子项。
  // 节点 testid 形如 family-node-<id>，按数字 id 升序取第 3 个（跳过老祖与配偶）。
  return "(() => { var nodes = [].slice.call(document.querySelectorAll('[data-testid^=\"family-node-\"]')); if (!nodes.length) return 'NO NODE'; nodes.sort(function (a, b) { return parseInt(a.getAttribute('data-testid').slice(13) || '0', 10) - parseInt(b.getAttribute('data-testid').slice(13) || '0', 10); }); var b = nodes[2] || nodes[0]; b.click(); return 'clicked ' + b.getAttribute('data-testid'); })()";
};
const EXPR_EVENT_READY = "(() => { var el = document.querySelector('[data-testid=\"event-popup\"]'); if (!el) return false; return el.querySelectorAll('[aria-label=\"事件选项\"] button').length > 0 || !!el.querySelector('[data-testid=\"event-success\"]'); })()";
const EXPR_EVENT_CLICK = "(() => { var b = document.querySelector('[data-testid=\"event-popup\"] [aria-label=\"事件选项\"] button:not([disabled])'); if (!b) return 'NO OPTION'; b.click(); return 'clicked:' + b.textContent.trim().slice(0, 36); })()";

const scenarios = [];
function addWindowScenario(name, page, id, prefix, extra) {
  const steps = [
    { waitFor: exprFeatureReady(id), timeout: 25000 },
    { eval: exprOpenWin(id) },
    { waitFor: exprWinReady(id), timeout: 20000 },
    { settle: 400 },
    { shot: prefix + "-before.png" },
  ];
  for (const s of extra) steps.push(s);
  scenarios.push({ name: name, url: PAGE + page, steps: steps });
}
// 宝物：装备 → 一键分配 → 滚到「已装备」区卸装（返工：滚到已装备区、执行卸装、读数含四维扣回的图面变化）→ 出售（先卸后售口径）。
// 四维当前值只在成员详情图面有展示（攻/命/防/速），故卸装前后各开一次详情窗拍四维；
// 宝物窗图面「攻击 +600」是预览加成，不作当前值。顺序：装备 → 开详情拍四维(before) → 关详情 → 一键分配 → 滚到已装备区 → 卸装 → 开详情拍四维(after) → 出售。
const exprScrollEquip = "(() => { var h = [].slice.call(document.querySelectorAll('h3')).filter(function (x) { return (x.textContent || '').indexOf('已装备') >= 0; })[0]; if (h) h.scrollIntoView({ block: 'start' }); return h ? 'scrolled' : 'NO HEADING'; })()";
const exprOpenFirstMember = "(() => { var b = document.querySelector('[data-testid^=\"family-node-\"]'); if (!b) return 'NO NODE'; b.click(); return 'clicked ' + b.getAttribute('data-testid'); })()";
// 关窗须点 WindowLayer 的关闭钮（window-close-<id>，文案「×」）；详情窗内的「关闭」按钮只排在改名前，
// 用正则关窗会先命中「改名」。此处按当前顶窗根节点的 close testid 精确点击。
const exprCloseTop = "(() => { var roots = [].slice.call(document.querySelectorAll('section[data-testid^=\"window-\"]')); if (!roots.length) return 'NO WINDOW'; var top = roots[roots.length - 1]; var id = (top.getAttribute('data-testid') || '').slice(7); var b = document.querySelector('[data-testid=\"window-close-' + id + '\"]'); if (!b) return 'NO CLOSE'; b.click(); return 'closed ' + id; })()";
addWindowScenario("baowu", "app.html?case=baowu", "baowu.baowu", "01-baowu", [
  { eval: exprClickIn("baowu.baowu", "装备") }, { settle: 350 }, { shot: "02-baowu-equipped.png" },
  { eval: exprOpenFirstMember }, { settle: 350 }, { shot: "02b-baowu-member-before.png" },
  { eval: exprCloseTop }, { settle: 250 },
  { eval: exprClickIn("baowu.baowu", "一键分配") }, { settle: 350 }, { shot: "03-baowu-auto-assign.png" },
  { eval: exprScrollEquip }, { settle: 300 }, { shot: "04-baowu-equipped-zone.png" },
  { eval: exprClickIn("baowu.baowu", "^卸装$") }, { settle: 350 }, { shot: "05-baowu-unequipped.png" },
  { eval: exprOpenFirstMember }, { settle: 350 }, { shot: "05b-baowu-member-after.png" },
  { eval: exprCloseTop }, { settle: 250 },
  // 出售命中第一类有在装的宝（荆棘战甲多为 3 件全装）：滚回宝库区再点第一件「出售 1 件」，
  // 应触发「先卸后售」——新口径下在装数应再减 1、库存减 1、仙晶 +1，图面可见读数可核。
  { eval: exprScrollEquip }, { settle: 250 },
  { eval: exprClickIn("baowu.baowu", "出售 1 件") }, { settle: 350 }, { shot: "06-baowu-sold.png" },
]);
addWindowScenario("lianqi", "app.html?case=lianqi", "baowu.lianqi", "05-lianqi", [
  { eval: exprClickIn("baowu.lianqi", "晋升") }, { settle: 350 }, { shot: "06-lianqi-promoted.png" },
]);
addWindowScenario("liandan", "app.html?case=liandan", "liandan.pool", "07-liandan", [
  { eval: exprClickIn("liandan.pool", "丹|符?名|品") }, { settle: 300 }, { shot: "08-liandan-picked.png" },
  { eval: exprClickIn("liandan.pool", "结算") }, { settle: 400 }, { shot: "09-liandan-settled.png" },
]);
// 制符（返工）：seed 已选 2 道（噬魂符/强击符）。先点「结算」拍结算态，再改选（取消一道已选符）拍改选态，
// 再结算拍二次结算态——三态画面互异，文件名与画面一致（旧版 11/12 字节相同的重复图已废弃）。
addWindowScenario("zhifu", "app.html?case=zhifu", "zhifu.pool", "10-zhifu", [
  { eval: exprClickIn("zhifu.pool", "^结算符箓$") }, { settle: 350 }, { shot: "11-zhifu-settled.png" },
  { eval: exprClickIn("zhifu.pool", "噬魂符") }, { settle: 300 }, { shot: "12-zhifu-reselected.png" },
  { eval: exprClickIn("zhifu.pool", "^结算符箓$") }, { settle: 350 }, { shot: "13-zhifu-resettled.png" },
]);
addWindowScenario("dimai", "app.html?case=dimai", "facility.dimai", "13-dimai", [
  { eval: exprClickIn("facility.dimai", "升级") }, { settle: 350 }, { shot: "14-dimai-upgraded.png" },
]);
addWindowScenario("lingwen", "app.html?case=lingwen", "facility.lingwen", "15-lingwen", [
  { eval: exprClickIn("facility.lingwen", "升级") }, { settle: 350 }, { shot: "16-lingwen-upgraded.png" },
]);
addWindowScenario("dazhen", "app.html?case=dazhen", "facility.dazhen", "17-dazhen", [
  { eval: exprClickIn("facility.dazhen", "升级") }, { settle: 350 }, { shot: "18-dazhen-upgraded.png" },
]);
// 大阵禁用态（返工补图）：case=dazhen0 把宝玉清零，按钮应禁用并明示「黑曜宝玉不足」。
// 开窗即禁用、无状态变更，只拍这一张（不用 addWindowScenario 的默认 before 图，避免同画面两张）。
scenarios.push({
  name: "dazhen0",
  url: PAGE + "app.html?case=dazhen0",
  steps: [
    { waitFor: exprFeatureReady("facility.dazhen"), timeout: 25000 },
    { eval: exprOpenWin("facility.dazhen") },
    { waitFor: exprWinReady("facility.dazhen"), timeout: 20000 },
    { settle: 400 },
    { shot: "41-dazhen0-disabled.png" },
  ],
});
scenarios.push({
  name: "memberdetail",
  url: PAGE + "app.html?case=subline",
  steps: [
    { waitFor: "(() => !!document.querySelector('[data-testid^=\"family-node-\"]'))()", timeout: 25000 },
    { eval: exprClickNode() },
    { waitFor: exprWinReady("roster.memberDetail"), timeout: 20000 },
    { settle: 400 },
    { shot: "19-subline-before.png" },
    { eval: exprClickIn("roster.memberDetail", "^升阶$") },
    { settle: 400 },
    { shot: "20-subline-upgraded.png" },
  ],
});
[4, 14, 15, 17, 18, 25, 26, 31, 32].forEach(function (t, i) {
  scenarios.push({
    name: "event-" + t,
    url: PAGE + "events.html?type=" + t,
    steps: [
      { waitFor: EXPR_EVENT_READY, timeout: 30000 },
      { settle: 300 },
      { shot: "2" + (i + 1) + "-event-" + t + "-before.png" },
      { eval: EXPR_EVENT_CLICK },
      { settle: 500 },
      { shot: "3" + (i + 1) + "-event-" + t + "-after.png" },
    ],
  });
});

const only = process.argv[2];
const runList = only ? scenarios.filter(function (s) { return s.name === only; }) : scenarios;
if (runList.length === 0) { console.error("unknown scenario: " + only); process.exit(2); }
const port = 9340;
const profile = (process.env.TEMP || ".") + "\\xxsj-p2a-cdp";

const chrome = spawn(CHROME, [
  "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
  "--window-size=1280,900", "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
  "--no-first-run", "--no-default-browser-check", "about:blank",
], { stdio: "ignore" });

function rpc(ws, id, method, params) {
  return new Promise(function (resolve, reject) {
    const timer = setTimeout(function () { reject(new Error("cdp timeout: " + method)); }, 25000);
    const onMessage = function (ev) {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg.id !== id) return;
      clearTimeout(timer);
      ws.removeEventListener("message", onMessage);
      if (msg.error) reject(new Error(method + " -> " + JSON.stringify(msg.error)));
      else resolve(msg.result);
    };
    ws.addEventListener("message", onMessage);
    ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
  });
}

async function pageTarget() {
  for (let i = 0; i < 150; i++) {
    try {
      const list = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
      const page = list.find(function (t) { return t.type === "page" && t.webSocketDebuggerUrl; });
      if (page) return page;
    } catch (e) { /* not up yet */ }
    await sleep(100);
  }
  throw new Error("no page target");
}

async function main() {
  const target = await pageTarget();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(function (res, rej) {
    ws.addEventListener("open", function () { res(); }, { once: true });
    ws.addEventListener("error", function (e) { rej(new Error("ws error " + String(e && e.type))); }, { once: true });
  });
  let seq = 0;
  const call = function (m, p) { return rpc(ws, ++seq, m, p); };
  await call("Page.enable");
  await call("Runtime.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const evaluate = async function (expression) {
    const r = await call("Runtime.evaluate", { expression: expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) return { error: r.exceptionDetails.text };
    return { value: r.result && r.result.value };
  };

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
  writeFileSync(OUT + "readings.json", JSON.stringify(out, null, 2), "utf8");
  console.log(JSON.stringify({ scenarios: out.scenarios.map(function (s) { return { name: s.name, shots: s.shots.length }; }) }, null, 2));
  ws.close();
}

main().then(function () { chrome.kill(); process.exit(0); })
  .catch(function (err) { console.error("FAILED: " + (err && err.message ? err.message : err)); chrome.kill(); process.exit(1); });
