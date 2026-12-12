/**
 * P2-C 浏览器实测：零依赖 CDP 驱动（Node 内置 WebSocket + fetch）。
 * 每个 shot 步都在同一次渲染状态里先取 DOM 读数、再截 PNG，读数写进 readings.json，
 * 保证「图上可见的值」与「记录的值」同源。
 * 用法：node tests/evidence/p2-c/shot.mjs [场景名]
 * 前置：vite dev 已在 127.0.0.1:5206 提供服务（脚本不负责起服务）。
 */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PAGE = "http://127.0.0.1:5206/tests/evidence/p2-c/";
const OUT = "D:\\VibeCoding\\MiniApp\\修仙家族模拟器\\miniapps\\xiuxian-family\\tests\\evidence\\p2-c\\";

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
  if (window.__p2cEvent && window.__p2cEvent.data) saveSnap = window.__p2cEvent.data;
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
      // 六系统各自的图面关键值（只取图上可见文本）
      shenwuSummary: grab(/本年共 \d+ 件。已迎请 \d+ 件/),
      shenwuAggregates: grab(/本年累积：[^（]{0,80}/),
      shenwuClaimedCount: (win ? (win.innerText.match(/已迎请/g) || []).length : 0),
      chengjiuGroups: grab(/[^\n]{0,10}（\d+\/\d+）/),
      chengjiuNew: (win ? (win.innerText.match(/\[新\]/g) || []).length : 0),
      qiandaoProgress: grab(/本轮进度[^\n]{0,30}|第 \d+ 天\/7/),
      qiandaoMsg: grab(/第 \d+ 日[^\n]{0,40}/),
      qiandaoRoundDone: !!pick('[data-testid="qiandao-round-done"]'),
      paimingCounts: grab(/族内成员 \d+ 人，本榜 \d+ 人/),
      paimingTab: (function () { var b = pick('[data-testid="paiming-tab"][aria-selected="true"]'); return b ? (b.textContent || "").trim() : ""; })(),
      youjianTabs: (function () { var bs = pickAll('[role="tab"]'); return bs.map(function (b) { return (b.textContent || "").trim(); }).slice(0, 2); })(),
      youjianRows: pickAll('[data-testid="window-youjian.panel"] button').length,
      youjianDetailTitle: (function () { var h = pick('[data-testid="window-youjian.detail"] h2'); return h ? h.textContent : ""; })(),
      qiankunPhase: grab(/解锁|冷却|答题|待开箱|还差 \d+ 月|剩余[^\n]{0,20}/),
      qiankunQuestion: (function () { var w = pick('[data-testid="window-qiankun.panel"]'); if (!w) return ""; var t = (w.innerText || "").split("\n").filter(function (s) { return /？|\?$/.test(s.trim()); }); return t.length ? t[0].trim().slice(0, 60) : ""; })(),
      kufangRows: grab(/库存行数 \d+/),
      totemSelected: grab(/已勾选 \d+ 件/),
      zhuyanName: (function () { var w = pick('[data-testid="window-roster.zhuyan"]'); if (!w) return ""; var ps = w.querySelectorAll("p"); return ps.length > 1 ? (ps[1].textContent || "").trim() : ""; })(),
      renamePicked: grab(/现名：[^\n]{0,10}|已改为「[^」]{0,10}」/)
    },
    note: "visible=图上可见值（资源条 chip 文本与当前窗口 innerText 提取）"
  };
  var state = null;
  if (saveSnap) {
    var num2 = function (v) { return typeof v === "number" && Number.isFinite(v) ? v : 0; };
    var sr1 = saveSnap.roleInfo1 ? Object.values(saveSnap.roleInfo1.objs || {}) : [];
    state = { note: "图上不可见：保存快照后台字段，仅供程序核对，不作图面读数" };
    state.invisible_gold = num2(saveSnap.base && saveSnap.base.gold);
    state.invisible_diamond = num2(saveSnap.base && saveSnap.base.diamond);
    state.invisible_tuiyan = num2(saveSnap.base && saveSnap.base.tuiyan);
    var sw = saveSnap.tjshenwuInfo || {};
    state.invisible_shenwuOffers = Object.keys(sw.objs || {}).length;
    state.invisible_shenwuClaimed = Object.values(sw.objs || {}).filter(function (o) { return o && o.you > 0; }).length;
    state.invisible_shenwuAgg = [num2(sw[1]), num2(sw[2]), num2(sw[3])];
    var cj = saveSnap.cjInfo || {};
    state.invisible_cjLocked = Object.keys(cj.lockCj || {}).reduce(function (n, k) { return n + ((cj.lockCj[k] || []).length); }, 0);
    state.invisible_cjClaimed = (cj.stateCj || []).length;
    state.invisible_cjCounters = cj.counters || null;
    var qd = saveSnap.qiandaoInfo || {};
    state.invisible_qiandaoDayy = num2(qd.dayy);
    state.invisible_qiandaoAward = (qd.award || []).slice(0, 8);
    state.invisible_qiandaoAward2 = (qd.award2 || []).slice(0, 8);
    var tx = saveSnap.teXing || {};
    state.invisible_teXingState = num2(tx.state);
    state.invisible_teXingCount = num2(tx.count);
    state.invisible_teXingId = num2(tx.id);
    state.invisible_teXingEndTime = num2(tx.endTime);
    state.invisible_teXingAward = tx.award || "";
    state.invisible_youjianArr1 = (saveSnap.youjian && saveSnap.youjian.arr1 ? saveSnap.youjian.arr1.length : 0);
    state.invisible_youjianArr2 = (saveSnap.youjian && saveSnap.youjian.arr2 ? saveSnap.youjian.arr2.length : 0);
    state.invisible_mailStates = (saveSnap.youjian && saveSnap.youjian.arr1 ? saveSnap.youjian.arr1.map(function (m) { return m && m.state; }) : []);
    state.invisible_kfRows = saveSnap.kfInfo ? Object.keys(saveSnap.kfInfo.objs || {}).length : 0;
    state.invisible_jzttExp = num2(saveSnap.jzttInfo && saveSnap.jzttInfo.exp);
    state.invisible_zhuyanQueue = (saveSnap.infoOt && saveSnap.infoOt.zyArr ? saveSnap.infoOt.zyArr.length : 0);
    state.invisible_members = sr1.length;
    state.invisible_renameNames = sr1.slice(0, 4).map(function (r) { return (r.xing || "") + (r.ming || ""); });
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

/** 功能栏点开某窗口的标准前置步。 */
function openFeature(id, timeout) {
  return [
    { waitFor: exprFeatureReady(id), timeout: timeout || 25000 },
    { eval: exprOpenWin(id) },
    { waitFor: exprWinReady(id), timeout: 20000 },
    { settle: 500 },
  ];
}
/** 窗内按 data-testid 点按钮（比文案匹配稳）。 */
function exprClickTestId(windowId, tid) {
  return "(() => { var root = document.querySelector('[data-testid=\"window-" + windowId + "\"]'); if (!root) return 'NO WINDOW'; var el = root.querySelector('[data-testid=\"" + tid + "\"]'); if (!el) return 'NO ELEMENT'; if (el.disabled) return 'DISABLED'; el.click(); return 'clicked:" + tid + "'; })()";
}
/** 窗内按 nth 个匹配按钮点（用于「领取」这类重复按钮取第一个可用者）。 */
function exprClickNth(windowId, pattern, nth) {
  return "(() => { var root = document.querySelector('[data-testid=\"window-" + windowId + "\"]'); if (!root) return 'NO WINDOW'; var rx = new RegExp(" + JSON.stringify(pattern) + "); var bs = [].slice.call(root.querySelectorAll('button')).filter(function (b) { return !b.disabled && rx.test((b.textContent || '').trim()); }); var b = bs[" + (nth || 0) + "]; if (!b) return 'NO BUTTON'; b.click(); return 'clicked:' + (b.textContent || '').trim().slice(0, 30); })()";
}

// ① 天降神物（事件 33 直开窗；无功能栏入口）
scenarios.push({
  name: "shenwu",
  url: PAGE + "app.html?case=shenwu",
  steps: [
    { waitFor: exprWinReady("shenwu.panel"), timeout: 25000 },
    { settle: 600 },
    { shot: "01-shenwu-before.png" },
    { eval: exprClickNth("shenwu.panel", "^迎请$", 0) },
    { settle: 700 },
    { shot: "02-shenwu-received.png" },
    { eval: exprClickNth("shenwu.panel", "^迎请$", 0) },
    { settle: 700 },
    { shot: "03-shenwu-received-2.png" },
  ],
});

// ② 成就
scenarios.push({
  name: "chengjiu",
  url: PAGE + "app.html?case=chengjiu",
  steps: [
    ...openFeature("chengjiu.panel"),
    { shot: "01-chengjiu-before.png" },
    { eval: exprClickNth("chengjiu.panel", "^领取$", 0) },
    { settle: 600 },
    { shot: "02-chengjiu-claimed.png" },
  ],
});

// ③ 福利（签到）
scenarios.push({
  name: "qiandao",
  url: PAGE + "app.html?case=qiandao",
  steps: [
    ...openFeature("qiandao.panel"),
    { shot: "01-qiandao-before.png" },
    { eval: exprClickTestId("qiandao.panel", "qiandao-claim-1") },
    { settle: 600 },
    { shot: "02-qiandao-claimed.png" },
    { eval: exprClickTestId("qiandao.panel", "qiandao-double-1") },
    { settle: 600 },
    { shot: "03-qiandao-doubled.png" },
  ],
});

// ④ 排名
scenarios.push({
  name: "paiming",
  url: PAGE + "app.html?case=paiming",
  steps: [
    ...openFeature("paiming.panel"),
    { shot: "01-paiming-before.png" },
    { eval: exprClickNth("paiming.panel", "天资", 0) },
    { settle: 500 },
    { shot: "02-paiming-tab-tianz.png" },
    { eval: exprClickTestId("paiming.panel", "paiming-open-member") },
    { settle: 600 },
    { shot: "03-paiming-member.png" },
  ],
});

// ⑤ 邮件（列表 → 详情 → 领附件）
scenarios.push({
  name: "youjian",
  url: PAGE + "app.html?case=youjian",
  steps: [
    ...openFeature("youjian.panel"),
    { shot: "01-youjian-before.png" },
    { eval: exprClickNth("youjian.panel", "族中嘉奖", 0) },
    { waitFor: exprWinReady("youjian.detail"), timeout: 15000 },
    { settle: 500 },
    { shot: "02-youjian-detail.png" },
    { eval: exprClickNth("youjian.detail", "^领取附件$", 0) },
    { settle: 700 },
    { shot: "03-youjian-claimed.png" },
  ],
});

// ⑥ 乾坤宝箱（开箱 → 答题 → 领奖）
scenarios.push({
  name: "qiankun",
  url: PAGE + "app.html?case=qiankun",
  steps: [
    ...openFeature("qiankun.panel"),
    { shot: "01-qiankun-before.png" },
    { eval: exprClickNth("qiankun.panel", "开启宝箱", 0) },
    { settle: 600 },
    { shot: "02-qiankun-question.png" },
    { eval: "(function(){var root=document.querySelector('[data-testid=\"window-qiankun.panel\"]');if(!root)return 'NO WINDOW';var bs=[].slice.call(root.querySelectorAll('button')).filter(function(b){var tx=(b.textContent||'').trim();return !b.disabled&&tx!=='×'&&!/开启宝箱|刷新状态|关闭/.test(tx);});if(!bs.length)return 'NO OPTION';bs[0].click();return 'picked:'+(bs[0].textContent||'').trim().slice(0,20);})()" },
    { settle: 700 },
    { shot: "03-qiankun-answered.png" },
  ],
});

// ⑦ 收口：库房出售 + 图腾供奉
scenarios.push({
  name: "kufang",
  url: PAGE + "app.html?case=kufang",
  steps: [
    ...openFeature("economy.kufang"),
    { shot: "01-kufang-before.png" },
    { eval: exprClickNth("economy.kufang", "^出售 1 件$", 0) },
    { settle: 600 },
    { shot: "02-kufang-sold.png" },
    // P2-C 收口：库房窗新增「去图腾供奉」直达按钮（原本文案承诺供奉但无入口），
    // 这里就走这个按钮进图腾窗，顺带取证该入口可用。
    { eval: exprClickNth("economy.kufang", "^去图腾供奉", 0) },
    { waitFor: exprWinReady("economy.totem"), timeout: 15000 },
    { settle: 500 },
    { shot: "03-totem-before.png" },
    { settle: 400 },
    { eval: exprClickNth("economy.totem", "结算供奉", 0) },
    { settle: 700 },
    { shot: "04-totem-sacrificed.png" },
  ],
});

// ⑧ 收口：驻颜（壳层检测 zyArr 非空自动开窗）
scenarios.push({
  name: "zhuyan",
  url: PAGE + "app.html?case=zhuyan",
  steps: [
    { waitFor: exprWinReady("roster.zhuyan"), timeout: 25000 },
    { settle: 500 },
    { shot: "01-zhuyan-before.png" },
    { eval: exprClickNth("roster.zhuyan", "^驻颜$", 0) },
    { settle: 700 },
    { shot: "02-zhuyan-chosen.png" },
  ],
});

// ⑨ 收口：改名（功能栏直接点开不再是兜底态 → 选人 → 改名）
scenarios.push({
  name: "rename",
  url: PAGE + "app.html?case=rename",
  steps: [
    ...openFeature("roster.rename"),
    { shot: "01-rename-picker.png" },
    { eval: exprClickNth("roster.rename", "王族1", 0) },
    { settle: 500 },
    { shot: "02-rename-form.png" },
    { eval: "(function(){var root=document.querySelector('[data-testid=\"window-roster.rename\"]');if(!root)return 'NO WINDOW';var input=root.querySelector('input[aria-label=\"新名\"]');if(!input)return 'NO INPUT';var setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;setter.call(input,'甲');input.dispatchEvent(new Event('input',{bubbles:true}));return 'typed';})()" },
    { settle: 300 },
    { eval: exprClickNth("roster.rename", "确认改名", 0) },
    { settle: 600 },
    { shot: "03-rename-done.png" },
  ],
});

const only = process.argv[2];
const runList = only ? scenarios.filter(function (s) { return s.name === only; }) : scenarios;
if (runList.length === 0) { console.error("unknown scenario: " + only); process.exit(2); }
const port = 9342;
const profile = (process.env.TEMP || ".") + "\\xxsj-p2c-cdp";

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
