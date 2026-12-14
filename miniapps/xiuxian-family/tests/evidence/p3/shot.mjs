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
const PAGE = "http://127.0.0.1:5207/tests/evidence/p3/";
const OUT = "D:/VibeCoding/MiniApp/修仙家族模拟器/miniapps/xiuxian-family/tests/evidence/p3/";

/**
 * 页面侧读数函数（在浏览器里执行）：只采图上可见文本，并分段标注。
 * - save：图上可见值（顶部资源条五个 chip 的原文 + 当前窗口 innerText 里的关键片段）；
 *   资源 chip 逐个做可见性判定（有盒尺寸 / 中心点在视口内 / 中心点 hit-test 命中自己 / 不被 toast 压住），
 *   不可见的记空串并列入 visible.resourcesHidden —— 窗口把资源条压住时不能把字写成可见读数；
 * - state：图上不可见的后台快照，字段统一 invisible_ 前缀，只作程序核对，不冒充图面读数
 *   （含 invisible_resourceRaw 与 invisible_resourceHiddenReason：记录被遮挡 chip 的原值与原因）。
 */
function readState() {
  var pick = function (sel) { return document.querySelector(sel); };
  var pickAll = function (sel) { return [].slice.call(document.querySelectorAll(sel)); };
  var roots = pickAll('section[data-testid^="window-"]');
  // 允许单帧指定焦点窗口：库房与图腾会同时留在栈上，不能只取 DOM 最后一个。
  var focusTid = (typeof window !== "undefined" && window.__p3FocusTid) || "";
  var win = focusTid
    ? (roots.filter(function (r) { return r.getAttribute("data-testid") === "window-" + focusTid; })[0] || null)
    : (roots.length ? roots[roots.length - 1] : null);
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
  // ---- 资源 chip 的「图面可见」判定（契约 §8.2：读数只写图上可见值）----
  // 模态窗/确认框/提示层压上去时，chip 的 textContent 依旧完整，但图上没有这个字；
  // 三条全过才算可见：有盒尺寸 → 中心点在视口内 → 中心点 hit-test 命中自己、自己的后代或包含自己的祖先
  // （窗口盖上来时命中的是窗内元素，所以第三条正好能把「被窗口压住」挡掉）。
  // 另加双保险：与任一 toast 矩形相交也算不可见。
  var RES_CHIPS = [
    ["gold", "resource-gold"], ["diamond", "resource-diamond"], ["tuiyan", "resource-tuiyan"],
    ["shenyuan", "resource-shenyuan"], ["dazhen", "resource-dazhen"]
  ];
  var coverOf = function (hit) {
    if (!hit) return "命中不到元素";
    if (hit.closest) {
      if (hit.closest('[data-testid="feedback-toast"]')) return "toast 遮挡";
      if (hit.closest('section[data-testid^="window-"]')) return "窗口遮挡";
      // 不透明面板：确认框本体 / 引导气泡本体（整块盖住字）。
      if (hit.closest('.wx-confirm')) return "对话框遮挡";
      if (hit.closest('.wx-guide__bubble')) return "引导气泡遮挡";
      // 全屏半透明遮罩（窗口底遮罩 0.35 / 引导遮罩 0.5 / 确认遮罩 0.42）：只压暗不盖字，交 scrimAlpha 定量。
      if (hit.closest('[data-testid^="window-backdrop-"]') || hit.closest('[data-testid^="guide-mask"]') ||
          hit.closest('[data-testid="feedback-confirm"]') || hit.closest('.wx-guide')) return "遮罩压暗";
    }
    var tid = (hit.getAttribute && hit.getAttribute("data-testid")) || "";
    return "被其它元素遮挡:" + (hit.tagName || "") + (tid ? "[" + tid + "]" : "");
  };
  /** 点 (x,y) 落在哪个窗口面板矩形内（返回 data-testid，未命中返回空串）。 */
  var panelHit = function (x, y) {
    var wins = pickAll('section[data-testid^="window-"]');
    for (var i = 0; i < wins.length; i++) {
      var b = wins[i].getBoundingClientRect();
      if (b.width > 0 && b.height > 0 && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) return wins[i].getAttribute("data-testid") || "";
    }
    return "";
  };
  /**
   * 点 (x,y) 上方叠了几层半透明遮罩的累积不透明度（0..1）。
   * 判据取自实测亮度：单独窗口底遮罩 0.35 时资源条只压暗到原亮度约 65%（仍可辨读）；
   * 窗口遮罩 + 确认遮罩叠到 0.62 时只剩三成多亮度（数字已难辨读）。因此 >=0.6 按不可见处理。
   */
  var SCRIM_SELECTORS = ['[data-testid^="window-backdrop-"]', '[data-testid^="guide-mask"]', '[data-testid="feedback-confirm"]'];
  var scrimAlpha = function (x, y) {
    var rest = 1;
    for (var i = 0; i < SCRIM_SELECTORS.length; i++) {
      var els = pickAll(SCRIM_SELECTORS[i]);
      for (var j = 0; j < els.length; j++) {
        var b = els[j].getBoundingClientRect();
        if (!(b.width > 0 && b.height > 0) || x < b.left || x > b.right || y < b.top || y > b.bottom) continue;
        var bg = getComputedStyle(els[j]).backgroundColor || "";
        var m = bg.match(/rgba?\(([^)]+)\)/);
        var a = 1;
        if (m) { var ps = m[1].split(","); a = ps.length > 3 ? parseFloat(ps[3]) : 1; }
        if (a > 0) rest *= (1 - a);
        break;
      }
    }
    return Math.round((1 - rest) * 100) / 100;
  };
  var chipVis = function (key) {
    var el = pick('[data-testid="resource-' + key + '"]');
    if (!el) return { ok: false, reason: "元素缺失", dim: 0 };
    var r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return { ok: false, reason: "尺寸为0", dim: 0 };
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) return { ok: false, reason: "越出视口", dim: 0 };
    var dim = scrimAlpha(cx, cy);
    var hit = document.elementFromPoint(cx, cy);
    if (!(hit && (hit === el || el.contains(hit) || (hit.contains && hit.contains(el))))) {
      var reason = coverOf(hit);
      if (reason === "遮罩压暗") {
        var pid = panelHit(cx, cy);
        if (pid) return { ok: false, reason: "窗口遮挡:" + pid, dim: dim };
        if (dim >= 0.6) return { ok: false, reason: "遮罩压暗:" + dim.toFixed(2), dim: dim };
        return { ok: true, reason: "", dim: dim };
      }
      return { ok: false, reason: reason, dim: dim };
    }
    var toasts = pickAll('[data-testid="feedback-toast"]');
    for (var i = 0; i < toasts.length; i++) {
      var t = toasts[i].getBoundingClientRect();
      if (t.width > 0 && t.height > 0 && !(t.right <= r.left || t.left >= r.right || t.bottom <= r.top || t.top >= r.bottom)) return { ok: false, reason: "toast 遮挡", dim: dim };
    }
    return { ok: true, reason: "", dim: dim };
  };
  var resRaw = {}, resHidden = [], resReasons = [], resDim = {};
  for (var ri = 0; ri < RES_CHIPS.length; ri++) {
    var rk = RES_CHIPS[ri][0];
    var rel = pick('[data-testid="' + RES_CHIPS[ri][1] + '"]');
    var rv = chipVis(rk);
    resRaw[rk] = rel ? textOf(rel) : "";
    resDim[rk] = typeof rv.dim === "number" ? rv.dim : 0;
    if (!rv.ok) { resHidden.push(rk); resReasons.push(rk + "=" + rv.reason); }
  }
  // 不可见的 chip 一律记空串：宁可缺读数，也不把被窗口盖住的字写成可见值。
  var visVal = function (k) { return resHidden.indexOf(k) >= 0 ? "" : resRaw[k]; };
  var visibleResources = {
    gold: visVal("gold"),
    diamond: visVal("diamond"),
    tuiyan: visVal("tuiyan"),
    shenyuan: visVal("shenyuan"),
    // 历史键名保留 dazhenNum（不改），resourcesHidden 里按 DOM 口径记作 dazhen。
    dazhenNum: visVal("dazhen")
  };
  var grab = function (re) { var m = winText.match(re); return m ? m[0] : ""; };
  // P3 可见读数：战斗飘字/横幅、引导步骤、加速剩余（只取图面可见文本）。
  var battleText = (function () {
    var b = pick('[data-testid="battle-banner"]');
    var d = pick('[data-testid="battle-float-damage"]');
    var h = pick('[data-testid="battle-float-heal"]');
    var r = pick('[data-testid="battle-float-reflect"]');
    var t = pick('[data-testid="battle-float-tags"]');
    var round = pick('[data-testid="battle-round"]');
    return { banner: b ? textOf(b) : "", damage: d ? textOf(d) : "", heal: h ? textOf(h) : "", reflect: r ? textOf(r) : "", tags: t ? textOf(t) : "", round: round ? textOf(round) : "" };
  })();
  var guideText = (function () {
    var layer = pick('[data-testid="guide-layer"]');
    if (!layer) return { active: false };
    return {
      active: true,
      group: layer.getAttribute("data-guide-group") || "",
      step: layer.getAttribute("data-guide-step") || "",
      target: layer.getAttribute("data-guide-target") || "",
      text: textOf(pick('[data-testid="guide-text"]')),
      progress: textOf(pick('[data-testid="guide-progress"]')),
      ring: !!pick('[data-testid="guide-ring"]'),
      maskParts: pickAll('[data-testid^="guide-mask"]').length,
    };
  })();
  var accelText = (function () {
    var btn = pick('[data-testid="btn-accelerate"]');
    var remain = pick('[data-testid="jiasu-remain"]');
    return { button: btn ? textOf(btn) : "", remain: remain ? textOf(remain) : "" };
  })();
  var visible = {
    resources: visibleResources,
    // 被遮挡/越界的资源格 key（全可见为 []），供程序直接核对「哪些格这一帧不成立」。
    resourcesHidden: resHidden,
    window: {
      date: chipText('[data-testid="date-display"]'),
      // 六系统各自的图面关键值（只取图上可见文本）
      shenwuSummary: grab(/本年共 \d+ 件。已迎请 \d+ 件/),
      shenwuAggregates: grab(/本年累积：[^（]{0,80}/),
      shenwuClaimedCount: (win ? (win.innerText.match(/已迎请/g) || []).length : 0),
      chengjiuGroups: (function () { var w = pick('[data-testid="window-chengjiu.panel"]'); if (!w) return ""; var m = (w.innerText || "").match(/[^\n]{0,10}（\d+\/\d+）/); return m ? m[0] : ""; })(),
      chengjiuNew: (win ? (win.innerText.match(/\[新\]/g) || []).length : 0),
      qiandaoProgress: grab(/本轮进度[^\n]{0,30}|第 \d+ 天\/7/),
      qiandaoMsg: grab(/第 \d+ 日[^\n]{0,40}/),
      qiandaoRoundDone: !!pick('[data-testid="qiandao-round-done"]'),
      paimingCounts: grab(/族内成员 \d+ 人，本榜 \d+ 人/),
      paimingTab: (function () { var b = pick('[data-testid="paiming-tab"][aria-selected="true"]'); return b ? (b.textContent || "").trim() : ""; })(),
      youjianTabs: (function () { var bs = pickAll('[role="tab"]'); return bs.map(function (b) { return (b.textContent || "").trim(); }).slice(0, 2); })(),
      youjianRows: pickAll('[data-testid="window-youjian.panel"] button').length,
      youjianDetailTitle: (function () { var h = pick('[data-testid="window-youjian.detail"] h2'); return h ? h.textContent : ""; })(),
      // P3 §6.1：乾坤按当前场景可见字段逐字段提取，不跨场景复用整窗文本。
      // 乾坤逐字段：限定在乾坤窗口作用域内（同 id 元素在其它窗口不误取）。
      qiankunPhase: (function () { var w = pick('[data-testid="window-qiankun.panel"]'); var el = w && w.querySelector('[data-testid="qiankun-phase"]'); return el ? (el.getAttribute("data-phase") || "") : ""; })(),
      qiankunPhaseText: (function () { var w = pick('[data-testid="window-qiankun.panel"]'); var el = w && w.querySelector('[data-testid="qiankun-phase"]'); return el ? textOf(el) : ""; })(),
      qiankunLocked: (function () { var w = pick('[data-testid="window-qiankun.panel"]'); var el = w && w.querySelector('[data-testid="qiankun-lock"]'); return el ? textOf(el) : ""; })(),
      qiankunReady: (function () { var w = pick('[data-testid="window-qiankun.panel"]'); return !!(w && w.querySelector('[data-testid="qiankun-ready"]')); })(),
      qiankunQuestion: (function () { var w = pick('[data-testid="window-qiankun.panel"]'); var el = w && w.querySelector('[data-testid="qiankun-question"]'); return el ? textOf(el).slice(0, 80) : ""; })(),
      qiankunCooling: (function () { var w = pick('[data-testid="window-qiankun.panel"]'); var el = w && w.querySelector('[data-testid="qiankun-cooling"]'); return el ? textOf(el) : ""; })(),
      qiankunAward: (function () { var w = pick('[data-testid="window-qiankun.panel"]'); var el = w && w.querySelector('[data-testid="qiankun-award"]'); return el ? textOf(el) : ""; })(),
      qiankunProgress: (function () { var w = pick('[data-testid="window-qiankun.panel"]'); var el = w && w.querySelector('[data-testid="qiankun-progress"]'); return el ? textOf(el) : ""; })(),
      eventArt: (function () { var p = pick('[data-testid="event-popup"]'); if (!p) return ""; var img = p.querySelector('img'); return img ? (img.getAttribute('src') || img.getAttribute('data-art-key') || "") : ""; })(),
      eventBanner: (function () { var p = pick('[data-testid="event-popup"]'); if (!p) return ""; var b = p.querySelector('.wx-mem-event-banner'); return b ? (b.tagName + ':' + (b.getAttribute('src') || '')) : "none"; })(),
      kufangRows: grab(/现有 \d+ 种库存/),
      totemSelected: grab(/已勾选 \d+ 件/),
      zhuyanName: (function () { var w = pick('[data-testid="window-roster.zhuyan"]'); if (!w) return ""; var ps = w.querySelectorAll("p"); return ps.length > 1 ? (ps[1].textContent || "").trim() : ""; })(),
      renamePicked: grab(/现名：[^\n]{0,10}|已改为「[^」]{0,10}」/)
    },
    scaleValue: (function () { var t = pick('[data-testid="family-scale-toolbar"] [data-testid="scale-value"]'); return t ? (t.textContent || "").trim() : ""; })(),
    // 家谱画布的真实缩放分量（computedStyle.transform 的 matrix a 分量，保留 3 位小数）：
    // 缩放只有 shijiaInfo.sfbl 一个事实源，这里把「图上看到的缩放」变成结构化读数，
    // 不再靠 transform 整串肉眼比对（整串里的 translate 是平移，与缩放无关）。
    mapScale: (function () {
      var el = pick('[data-testid="family-canvas"]');
      if (!el) return null;
      var t = getComputedStyle(el).transform || "";
      if (t === "none") return 1;
      var m = t.match(/^matrix\(([^)]+)\)$/);
      if (!m) return null;
      var a = parseFloat(m[1].split(",")[0]);
      return Number.isFinite(a) ? Math.round(a * 1000) / 1000 : null;
    })(),
    // 截图前那一下的 toast 数量（DOM 实测）：读数为 0 才说明这一帧没有被 toast 压住资源条。
    // 逐帧自检直接扫这个字段，不需要人眼看图判断有没有遮挡。
    toastOnScreen: (function () { return document.querySelectorAll('[data-testid="feedback-toast"]').length; })(),
    // 本次页面加载的身份（app.tsx 在模块加载时写一次）：reload 前后必须不同，
    // 这样「两张一样的图」也能从读数上分出是两次独立加载还是同一画面拍了两次。
    boot: (function () {
      var e = null;
      try { e = performance.getEntriesByType("navigation")[0] || null; } catch (err) { e = null; }
      return {
        id: (typeof window.__p3BootId === "string" ? window.__p3BootId : ""),
        nav: e ? String(e.type || "") : "",
        ready: document.readyState,
      };
    })(),
    battle: battleText,
    guide: guideText,
    accel: accelText,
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
    // 资源遮挡事实（与存档无关，放在这里是为了让「哪一格为什么没读数」可程序核对；
    // 注意：这是 DOM 原值，不是图面读数，不能拿来当可见证据）。
    var reasonSet = [];
    for (var si = 0; si < resReasons.length; si++) {
      var rr = resReasons[si].slice(resReasons[si].indexOf("=") + 1);
      if (reasonSet.indexOf(rr) < 0) reasonSet.push(rr);
    }
    state.invisible_resourceRaw = resRaw;
    state.invisible_resourceHiddenReason = reasonSet.length ? reasonSet.join("/") : "";
    state.invisible_resourceHiddenDetail = resReasons;
    // 每个 chip 中心点上方半透明遮罩的累积不透明度：0=无遮罩，0.35=仅有窗口底遮罩（仍可辨读，值照记），
    // >=0.6 已压到难辨读，按不可见处理（见 chipVis）。这条让「压暗到什么程度」也能程序复核。
    state.invisible_resourceDim = resDim;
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
    // result 只取当前事件窗/焦点窗口内的状态行；曾用全局第一个 role=status，
    // 结果把库房空态（"暂无尸体库存…"）串进了图腾帧。
    result: (function () {
      var pop = pick('[data-testid="event-popup"]');
      var el = pop ? pop.querySelector('[role="status"]') : null;
      if (!el && win) el = win.querySelector('[role="status"]:not(.wx-empty)');
      return el ? el.textContent : "";
    })(),
    // P3 返工⑦：visible=图面可见值；save=独立 localStorage 快照（逐键解析的真实落盘值），禁止 save=visible 假一致。
    visible: visible,
    save: saveSnap,
    state: state
  };
}
const READ_EXPR = "(" + readState.toString() + ")()";

// ---------- 「截图前先清掉一切临时遮挡」的标准动作（cleanShot）用到的页面表达式 ----------
/** toast 原文快照：清场前采，承载结算结果的 toast 靠这段文本留证（图面由窗内完成态证明）。 */
const TOAST_SNAP_EXPR = "(() => { var els = [].slice.call(document.querySelectorAll('[data-testid=\"feedback-toast\"]')); return { count: els.length, texts: els.map(function (e) { var t = e.querySelector('.wx-toast-text'); return ((t ? t.textContent : e.textContent) || '').replace(/\\s+/g, ' ').trim(); }) }; })()";
/** 点掉全部 toast 关闭按钮，返回本次点掉的个数。 */
const TOAST_CLOSE_EXPR = "(() => { var bs = [].slice.call(document.querySelectorAll('[data-testid=\"feedback-toast-close\"]')); bs.forEach(function (b) { b.click(); }); return bs.length; })()";
/** 当前 toast 数量（轮询归零用）。 */
const TOAST_COUNT_EXPR = "(() => document.querySelectorAll('[data-testid=\"feedback-toast\"]').length)()";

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
/** 当前场景的日志数组（reload/快照等公共助手直接把结构化读数写进这一帧的 log）。 */
let activeLog = null;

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
    { fn: async function (api) { await api.cleanShot("02-shenwu-received.png"); } },
    // 神物窗把推演点/神源/黑曜宝玉三格压住：关窗回主界面补一帧，整条资源条 5 格全可见。
    { fn: async function (api) {
      await closeToMainShot(api, "shenwu.panel", "02b-shenwu-received-main.png",
        { gold: 9001000, diamond: 90080, tuiyan: 9000, shenyuan: 9000, dazhenNum: 0 }, "shenwu");
    } },
    // 天降神物没有功能栏入口（lz_open 100012 是 type=0），关窗后玩家没有第二个入口；
    // 由页面把**同一个真实事件包**经同一事件总线再投一次（只重开窗，不重跑年度掷取、不写存档），继续拍第 2 件迎请。
    { fn: async function (api) {
      const r = await api.eval("(() => typeof window.__p3ReopenShenwu === 'function' ? window.__p3ReopenShenwu() : 'NO HOOK')()");
      api.log("shenwu-reopen " + JSON.stringify(r));
      for (let i = 0; i < 60 && !(await api.hasTid("window-shenwu.panel")); i++) await api.sleep(150);
      if (!(await api.hasTid("window-shenwu.panel"))) throw new Error("shenwu: 关窗后重开神物窗失败（" + JSON.stringify(r) + "）");
      await api.sleep(500);
    } },
    { eval: exprClickNth("shenwu.panel", "^迎请$", 0) },
    { settle: 700 },
    { fn: async function (api) { await api.cleanShot("03-shenwu-received-2.png"); } },
  ],
});


// ================= P3 新增场景 =================

/** win 选择器就绪表达式（复用既有 exprWinReady 风格）。 */
function exprWinReady2(id) { return exprWinReady(id); }


// 主界面四视口
const P3_VIEWPORTS = [
  { name: "main-360", file: "10-main-360.png", w: 360, h: 800 },
  { name: "main-390", file: "11-main-390.png", w: 390, h: 844 },
  { name: "main-768", file: "12-main-768.png", w: 768, h: 1024 },
  { name: "main-1440", file: "13-main-1440.png", w: 1440, h: 900 },
];

for (const vp of P3_VIEWPORTS) {
  scenarios.push({
    name: vp.name, url: PAGE + "app.html?case=main", viewport: vp,
    steps: [
      { waitFor: exprFeatureReady("cultivation.gongfa"), timeout: 25000 },
      { settle: 700 },
      { shot: vp.file },
    ],
  });
}


// 战斗：开战后出手帧 → 2× 加速 → 跳过 → 终局横幅
scenarios.push({
  name: "battle", url: PAGE + "app.html?case=battle",
  steps: [
    { waitFor: exprWinReady2("battle.zhandou"), timeout: 25000 },
    { settle: 600 },
    { eval: exprClickNth("battle.zhandou", "^开战$", 0) },
    { settle: 2600 },
    { shot: "20-battle-mid.png" },
    { eval: "(() => { var b = document.querySelector('[data-testid=\\'battle-speed\\']'); if (!b) return 'NO SPEED'; b.click(); return 'speed'; })()" },
    { settle: 1500 },
    { shot: "21-battle-late.png" },
    { eval: "(() => { var b = document.querySelector('[data-testid=\\'battle-skip\\']'); if (!b) return 'NO SKIP'; b.click(); return 'skipped'; })()" },
    { settle: 900 },
    { waitFor: "(() => /我方[胜负]/.test(document.body.innerText) || !!document.querySelector('[data-testid=\\'battle-skip\\']') === false && !!document.querySelector('[data-testid=\\'battle.zhandou\\']'))()", timeout: 8000 },
    { shot: "22-battle-done.png" },
  ],
});


scenarios.push({
  name: "battle-win", url: PAGE + "app.html?case=battle-win",
  steps: [
    { waitFor: exprWinReady2("battle.zhandou"), timeout: 25000 },
    { settle: 600 },
    { eval: exprClickNth("battle.zhandou", "^开战$", 0) },
    { settle: 800 },
    { eval: "(() => { var b = document.querySelector('[data-testid=\\'battle-skip\\']'); if (!b) return 'NO SKIP'; b.click(); return 'skipped'; })()" },
    { settle: 600 },
    { shot: "23-battle-win.png" },
  ],
});


// 引导代表步（种子 case=guide：guideId=1）
scenarios.push({
  name: "guide", url: PAGE + "app.html?case=guide",
  steps: [
    { waitFor: "(() => !!document.querySelector('[data-testid=\\'guide-layer\\']'))()", timeout: 25000 },
    { settle: 600 },
    { shot: "30-guide-step1.png" },
    { eval: "(() => { var b = document.querySelector('[data-testid=\\'guide-next\\']'); if (!b) return 'NO NEXT'; b.click(); return 'next'; })()" },
    { settle: 500 },
    { shot: "31-guide-step2.png" },
  ],
});


// 离线窗（case=offline：seed 把 config.outTime 播到 130 分钟前）
// 与 offline-idem（65 分钟）刻意取不同时长：offlineAward 是 elapsedMinutes 的纯函数
// （src/core/settlement.ts:838-847：floor(min/60*15)、floor(min/60*30)），
// 130 分 → 神源 32／仙晶 65，65 分 → 神源 16／仙晶 32，两帧读数一眼可分，不是同一帧拍两次。
const EXPR_OFFLINE_NOW = function () { return "(() => { var w=document.querySelector('[data-testid=\"offline-window\"]'); var t=function(id){var e=w?w.querySelector('[data-testid=\"'+id+'\"]'):null;return e?(e.textContent||'').trim():'';}; var o=" + EXPR_SAVE + "; return JSON.stringify({count:document.querySelectorAll('[data-testid=\"offline-window\"]').length,shenyuan:t('offline-shenyuan'),diamond:t('offline-diamond'),note:t('offline-double-note'),text:(w?(w.textContent||''):'').replace(/\\s+/g,' ').trim(),saveSy:o.base.shenyuan,saveDiamond:o.base.diamond,outTime:o.config.outTime}); })()"; };
scenarios.push({
  name: "offline", url: PAGE + "app.html?case=offline",
  steps: [
    { waitFor: "(() => !!document.querySelector('[data-testid=\"offline-window\"]'))()", timeout: 25000 },
    { settle: 900 },
    { fn: async function (api) {
      const st = JSON.parse(await api.eval(EXPR_OFFLINE_NOW()));
      api.log("offline-40 " + JSON.stringify(st));
      if (st.count !== 1) throw new Error("offline-40: 离线窗数量不是 1: " + st.count);
      // 130 分钟档的确定性读数：floor(130/60*15)=32、floor(130/60*30)=65
      if (Number(st.shenyuan) !== 32) throw new Error("offline-40: 图面神源不是 32（130 分钟档）: " + JSON.stringify(st.shenyuan));
      if (Number(st.diamond) !== 65) throw new Error("offline-40: 图面仙晶不是 65（130 分钟档）: " + JSON.stringify(st.diamond));
      if (Number(st.saveSy) !== 0 && Number(st.saveSy) === 32) throw new Error("offline-40: 还没领取，存档神源不应该已是 32: " + st.saveSy);
      const res = await api.cleanShot("40-offline.png");
      const vis = (res.read && res.read.visible) || {};
      api.log("offline-40-frame toast=" + JSON.stringify(res.toastText) + " boot=" + JSON.stringify(vis.boot) + " win=" + JSON.stringify(res.read && res.read.windowTestId));
      if (!vis.boot || !vis.boot.id) throw new Error("offline-40: 帧读数没有 bootId");
    } },
  ],
});


// 加速窗（种子 case=jiasu：qTime 进行中）
scenarios.push({
  name: "jiasu", url: PAGE + "app.html?case=jiasu",
  steps: [
    ...openFeature("shell.jiasu"),
    { shot: "50-jiasu.png" },
  ],
});


// 设置三开关
scenarios.push({
  name: "settings", url: PAGE + "app.html?case=main",
  steps: [
    ...openFeature("shell.settings"),
    { shot: "60-settings.png" },
  ],
});



// P3 补拍：家谱缩放、成员详情、宝物装备、图腾供奉、事件插图、邮件删除确认、乾坤答题
scenarios.push({
  name: "family", url: PAGE + "app.html?case=main",
  steps: [
    { waitFor: exprFeatureReady("cultivation.gongfa"), timeout: 25000 },
    { settle: 700 },
    { eval: "(() => { var b = document.querySelector('[data-testid=\\'family-zoom-in\\']') || document.querySelector('[aria-label*=\\'放大\\']'); if (b) { b.click(); return 'zoomed'; } var s = document.querySelector('input[type=range]'); if (s) { s.value = '180'; s.dispatchEvent(new Event('input', { bubbles: true })); return 'slided'; } return 'NO ZOOM'; })()" },
    { settle: 600 },
    // 缩放上限是 100：先把滑杆拉到 40，再点「＋」，否则 + 按钮被夹在 100 成为空动作，截出来的仍是默认画面。
    { eval: "(() => { var s = document.querySelector('[data-testid=\\'scale-slider\\']'); if (!s) return 'NO SLIDER'; var set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(s, '40'); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return 'set-40'; })()" },
    { settle: 500 },
    { eval: "(() => { var b = document.querySelector('[data-testid=\\'scale-plus\\']') || document.querySelector('[aria-label*=\\'放大\\']'); if (!b) return 'NO PLUS'; b.click(); return 'plus-clicked'; })()" },
    { settle: 600 },
    { fn: async function (api) {
      // ＋ 入口：40 → 42，scale-value 必须是 42，画布 scale 应约 0.71（0.5 + 42/100*0.5）。
      const res = await api.cleanShot("70-family-zoomed.png");
      const v = res.read.visible;
      const sfbl = Number(res.read.save && res.read.save.shijiaInfo && res.read.save.shijiaInfo.sfbl);
      api.log("family-plus scaleValue=" + JSON.stringify(v.scaleValue) + " mapScale=" + JSON.stringify(v.mapScale) + " sfbl=" + JSON.stringify(sfbl));
      if (v.scaleValue !== "42") throw new Error("family: ＋ 按钮后 scale-value 不是 42: " + v.scaleValue);
      if (Math.abs(Number(v.mapScale) - 0.71) > 0.01) throw new Error("family: 42 档画布 scale 应约 0.71，实测 " + v.mapScale);
      if (sfbl !== 42) throw new Error("family: 存档 sfbl 不是 42: " + sfbl);
    } },
    { eval: "(() => { var els = [].slice.call(document.querySelectorAll('*')).filter(function(e){ return e.children.length===0 && /王启元/.test(e.textContent||''); }); var t = els[0]; if (!t) return 'NO NODE'; var p = t; for (var i=0;i<6 && p;i++){ if (p.tagName==='BUTTON' || p.onclick || p.getAttribute('role')==='button' || p.style.cursor==='pointer') break; p = p.parentElement; } (p||t).click(); return 'clicked-node'; })()" },
    { waitFor: exprWinReady("roster.memberDetail"), timeout: 15000 },
    { settle: 600 },
    { shot: "71-member-detail.png" },
  ],
});


scenarios.push({
  name: "baowu", url: PAGE + "app.html?case=main",
  steps: [
    ...openFeature("baowu.baowu"),
    { shot: "72-baowu.png" },
  ],
});


scenarios.push({
  name: "totem", url: PAGE + "app.html?case=main",
  steps: [
    ...openFeature("economy.totem"),
    { shot: "73-totem.png" },
  ],
});


// 历练窗：终验阻断项（底部说明的移植口径）与「关窗不保留名单」的玩家口径取证。
// 整窗撑满窗体内高后，正文滚动区吃剩余高度，底部说明与关闭按钮同屏可见，无需滚动即可核对。
scenarios.push({
  name: "lilian", url: PAGE + "app.html?case=main",
  steps: [
    ...openFeature("lilian.panel"),
    { shot: "74-lilian-window.png" },
  ],
});


scenarios.push({
  name: "youjian-del", url: PAGE + "app.html?case=youjian",
  steps: [
    ...openFeature("youjian.panel"),
    { eval: exprClickNth("youjian.panel", "族中嘉奖", 0) },
    { waitFor: exprWinReady("youjian.detail"), timeout: 15000 },
    { settle: 500 },
    { eval: exprClickNth("youjian.detail", "删除", 0) },
    { settle: 800 },
    { shot: "74-youjian-delete-confirm.png" },
  ],
});



// 事件插图：投递一个带 img=512 的机缘事件包，由真实壳打开事件窗（事件插图横幅按 lz_event_rate 回查）。
scenarios.push({
  name: "event-illust", url: PAGE + "app.html?case=event",
  steps: [
    { waitFor: "(() => !!document.querySelector('[data-testid=\\'event-popup\\']'))()", timeout: 25000 },
    { settle: 700 },
    { shot: "83-event-illust.png" },
  ],
});



// 失败取证：敌方碾压，终局横幅应为我方负；
// 布局修复后还必须能看清「敌方名称完整」与「-8999 飘字有可见像素」（旧帧只剩一个「兽」、飘字被裁掉）。
const EXPR_BATTLE_LAYOUT = "(() => { var root=document.querySelector('[data-testid=\"window-battle.zhandou\"]'); if(!root) return {err:'NO WINDOW'}; var stage=root.querySelector('.wx-battle-stage'); var sr=stage?stage.getBoundingClientRect():null; var names=[].slice.call(root.querySelectorAll('.wx-battle-name')); var floats=[].slice.call(root.querySelectorAll('.wx-battle-float')); return { stage: sr?{x:Math.round(sr.x),y:Math.round(sr.y),w:Math.round(sr.width),h:Math.round(sr.height)}:null, names: names.map(function(n){ var r=n.getBoundingClientRect(); return {text:(n.textContent||'').trim(), w:Math.round(r.width), h:Math.round(r.height), clipped:n.scrollWidth>n.clientWidth+1, opacity:getComputedStyle(n).opacity}; }), floats: floats.map(function(f){ var r=f.getBoundingClientRect(); var cs=getComputedStyle(f); return {text:(f.textContent||'').trim(), x:Math.round(r.x), y:Math.round(r.y), w:Math.round(r.width), h:Math.round(r.height), opacity:cs.opacity, visibility:cs.visibility, inStage: sr?(r.left>=sr.left-1 && r.right<=sr.right+1 && r.top>=sr.top-1 && r.bottom<=sr.bottom+1):null, inViewport:(r.x>=0 && r.y>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1)}; }) }; })()";
scenarios.push({
  name: "battle-lose", url: PAGE + "app.html?case=battle-lose",
  steps: [
    { waitFor: exprWinReady2("battle.zhandou"), timeout: 25000 },
    { settle: 600 },
    { eval: exprClickNth("battle.zhandou", "^开战$", 0) },
    { settle: 1200 },
    { eval: "(() => { var b = document.querySelector('[data-testid=\\'battle-skip\\']'); if (!b) return 'NO SKIP'; b.click(); return 'skipped'; })()" },
    { settle: 600 },
    { fn: async function (api) {
      const rawLay = await api.eval(EXPR_BATTLE_LAYOUT);
      const lay = typeof rawLay === "string" ? JSON.parse(rawLay) : rawLay;
      api.log("battle-lose-layout names=" + JSON.stringify(lay.names) + " floats=" + JSON.stringify(lay.floats) + " stage=" + JSON.stringify(lay.stage));
      if (lay.err) throw new Error("battle-lose: 战斗窗不在: " + lay.err);
      // 敌方名称完整：每个名字都有字、有盒尺寸、没被裁（旧布局只剩一个「兽」/被压成 0 宽）。
      if (!lay.names.length) throw new Error("battle-lose: 战斗窗里读不到任何单位名（.wx-bat-name）");
      for (const n of lay.names) {
        if (!n.text) throw new Error("battle-lose: 有单位名为空: " + JSON.stringify(n));
        if (n.w < 12 || n.h < 10) throw new Error("battle-lose: 单位名盒子过小（挤没了）: " + JSON.stringify(n));
        if (n.clipped) throw new Error("battle-lose: 单位名被裁掉（scrollWidth > clientWidth）: " + JSON.stringify(n));
        if (Number(n.opacity) < 0.1) throw new Error("battle-lose: 单位名不可见（opacity）: " + JSON.stringify(n));
      }
      const enemy = lay.names.filter(function (n) { return n.text.indexOf("·") >= 0; });
      api.log("battle-lose-enemy " + JSON.stringify(enemy));
      if (!enemy.length) throw new Error("battle-lose: 读不到敌方名称（含「·」的完整名）: " + JSON.stringify(lay.names));
      // 飘字可见：盒子非零、不透明、在舞台内、在视口内且有数字文本。
      const floats = lay.floats.filter(function (f) { return /^-\d+$/.test(f.text) && Number(f.opacity) > 0.05 && f.visibility !== "hidden"; });
      api.log("battle-lose-floats-visible " + JSON.stringify(floats));
      if (!floats.length) throw new Error("battle-lose: 没有可见的伤害飘字（-N）: " + JSON.stringify(lay.floats));
      for (const f of floats) {
        if (f.w < 8 || f.h < 8) throw new Error("battle-lose: 飘字盒子过小（无可见像素）: " + JSON.stringify(f));
        if (f.inStage === false) throw new Error("battle-lose: 飘字被裁到舞台外: " + JSON.stringify(f));
        if (f.inViewport === false) throw new Error("battle-lose: 飘字在视口外（截图看不见）: " + JSON.stringify(f));
      }
      const big = floats.filter(function (f) { return f.text === "-8999"; });
      api.log("battle-lose-8999 " + JSON.stringify(big));
      if (!big.length) throw new Error("battle-lose: 找不到 -8999 飘字（本次可见飘字=" + JSON.stringify(floats.map(function (f) { return f.text; })) + "）");
      await api.cleanShot("24-battle-lose.png");
    } },
  ],
});


// ② 成就
scenarios.push({
  name: "chengjiu",
  url: PAGE + "app.html?case=chengjiu",
  steps: [
    ...openFeature("chengjiu.panel"),
    { fn: async function (api) { await api.cleanShot("01-chengjiu-before.png"); } },
    // 领取成功 toast 承载的正是「本条证据要证的结果」：先把它当读数记下来（cleanShot 的 toastText），
    // 再清场截图；同时用存档前后差额断言资源真的入账（图上资源条第 4 格同步变化）。
    { fn: async function (api) {
      const SNAP = "(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({ sy:o.base.shenyuan, tj:o.base.tuiyan, d:o.base.diamond, g:o.base.gold, cj:(o.cjInfo.stateCj||[]).length }); })()";
      const before = JSON.parse(await api.eval(SNAP));
      api.log("claim " + (await api.eval(exprClickNth("chengjiu.panel", "^领取$", 0))));
      await api.sleep(600);
      const after = JSON.parse(await api.eval(SNAP));
      const gain = { shenyuan: after.sy - before.sy, tuiyan: after.tj - before.tj, diamond: after.d - before.d, gold: after.g - before.g };
      api.log("claim-before " + JSON.stringify(before) + " after " + JSON.stringify(after) + " gain=" + JSON.stringify(gain));
      if (!(gain.shenyuan > 0 || gain.tuiyan > 0 || gain.diamond > 0 || gain.gold > 0)) throw new Error("chengjiu: 领取后资源没有增加 " + JSON.stringify(gain));
      if (!(after.cj > before.cj)) throw new Error("chengjiu: stateCj 没有新增已领取项 " + before.cj + "->" + after.cj);
      const res = await api.cleanShot("02-chengjiu-claimed.png");
      if (!/已领取/.test(res.toastText)) throw new Error("chengjiu: 领取 toast 缺失/不含「已领取」: " + JSON.stringify(res.toastText));
      // 关掉 toast 之后窗内必须另有可读完成态（成就行的按钮/状态已变「已领取」），否则这帧仍不成立。
      const winText = String((res.read && res.read.windowText) || "");
      if (!/已领取/.test(winText)) throw new Error("chengjiu: 关掉 toast 后窗内没有可读的完成态「已领取」");
      api.log("chengjiu-window-claimed-times=" + (winText.match(/已领取/g) || []).length);
    } },
    // 成就窗（满高）把第 4 格神源压住：关窗回主界面补一帧，神源 9,030 在图上才读得到。
    { fn: async function (api) {
      await closeToMainShot(api, "chengjiu.panel", "02b-chengjiu-claimed-main.png",
        { shenyuan: 9030, diamond: 90100, gold: 9001000, tuiyan: 9000, dazhenNum: 0 }, "chengjiu");
    } },
  ],
});

// ③ 福利（签到）
scenarios.push({
  name: "qiandao",
  url: PAGE + "app.html?case=qiandao",
  steps: [
    ...openFeature("qiandao.panel"),
    { fn: async function (api) { await api.cleanShot("01-qiandao-before.png"); } },
    { eval: exprClickTestId("qiandao.panel", "qiandao-claim-1") },
    { settle: 600 },
    { fn: async function (api) {
      const res = await api.cleanShot("02-qiandao-claimed.png");
      api.log("qiandao-claim-toast=" + JSON.stringify(res.toastText));
    } },
    // 签到窗把神源压住：关窗回主界面补一帧（仙晶 90,200、神源 9,050 两格都要能在图上读）。
    { fn: async function (api) {
      await closeToMainShot(api, "qiandao.panel", "02b-qiandao-claimed-main.png",
        { diamond: 90200, shenyuan: 9050, gold: 9001000, tuiyan: 9000, dazhenNum: 0 }, "qiandao-claim");
    } },
    // 拍完主界面帧要接着拍「双倍领取」：签到窗有功能栏入口，按真实路径再从功能栏点开。
    ...openFeature("qiandao.panel"),
    { fn: async function (api) {
      const st = await api.eval("(() => document.querySelector('[data-testid=\"window-qiandao.panel\"] [data-testid=\"qiandao-double-1\"]') ? 'DOUBLE-BTN-OK' : 'NO DOUBLE BTN')()");
      api.log("qiandao-reopened " + JSON.stringify(st));
      if (st !== "DOUBLE-BTN-OK") throw new Error("qiandao: 关窗重开后窗内找不到「双倍」按钮");
    } },
    { eval: exprClickTestId("qiandao.panel", "qiandao-double-1") },
    { settle: 600 },
    { fn: async function (api) {
      const res = await api.cleanShot("03-qiandao-doubled.png");
      api.log("qiandao-double-toast=" + JSON.stringify(res.toastText));
      // 双倍领取的完成态：窗内本轮进度/已领取标记必须仍在图上可读，不能只剩一条 toast 被关掉后的空窗。
      const winText = String((res.read && res.read.windowText) || "");
      if (!/第 \d+ 日|本轮进度/.test(winText)) throw new Error("qiandao: 关掉 toast 后窗内没有可读的签到进度: " + winText.slice(0, 120));
    } },
    // 双倍后同样是关窗回主界面：仙晶 90,300、神源 9,100。
    { fn: async function (api) {
      await closeToMainShot(api, "qiandao.panel", "03b-qiandao-doubled-main.png",
        { diamond: 90300, shenyuan: 9100, gold: 9001000, tuiyan: 9000, dazhenNum: 0 }, "qiandao-double");
    } },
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
    { fn: async function (api) {
      const SNAP = "(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({ g:o.base.gold, d:o.base.diamond, sy:o.base.shenyuan }); })()";
      const after = JSON.parse(await api.eval(SNAP));
      const res = await api.cleanShot("03-youjian-claimed.png");
      api.log("youjian-claimed-toast=" + JSON.stringify(res.toastText) + " res=" + JSON.stringify(after));
      if (!res.toastText) throw new Error("youjian: 领取附件后没有 toast，无法留存领取结果原文");
      if (!/附件|领取|灵石|仙晶/.test(res.toastText)) throw new Error("youjian: toast 文案与领取附件无关: " + JSON.stringify(res.toastText));
    } },
  ],
});

// ⑥ 乾坤宝箱——职责分离（原来 qiankun 与 qiankun-flow 是同构场景跑同一条确定性链，
// 80/81/82 与 01/02/03 四张图两两相同，等于同一件事拍两遍）：
// - qiankun（case=main）：只证「逐字段阶段」——ready → question → cooling 各一帧，逐帧断言 data-phase。
// - qiankun-flow（case=qiankun-persist）：只证「刷新后阶段保持」——答完后 reload，**首次开窗那一帧**就拍 83：
//   阶段仍停在 cooling、奖励仍在档里、首帧冷却即真实值（约 7200 秒，不是 endTime/1000 的哨兵）；
//   随后再点「刷新状态」用墙钟重算一次，剩余只能更小或相等（第二条断言）。
// 原来的 01/02/03 三帧已删除（与 80/81/82 同图，无独立信息量）。
const EXPR_QK_PHASE = "(() => { var w=document.querySelector('[data-testid=\"window-qiankun.panel\"]'); if(!w) return 'NO WINDOW'; var p=w.querySelector('[data-testid=\"qiankun-phase\"]'); var cool=w.querySelector('[data-testid=\"qiankun-cooling\"]'); var aw=w.querySelector('[data-testid=\"qiankun-award\"]'); var q=w.querySelector('[data-testid=\"qiankun-question\"]'); return JSON.stringify({ phase:p?(p.getAttribute('data-phase')||''):'', phaseText:p?(p.textContent||'').trim():'', cooling:cool?(cool.textContent||'').trim():'', award:aw?(aw.textContent||'').trim():'', question:q?(q.textContent||'').trim():'' }); })()";
/** 冷却剩余秒（图面原文里的数字）→ 便于比对刷新前后。 */
function coolingSecOf(text) {
  const m = String(text || "").match(/(\d+)\s*秒/);
  return m ? Number(m[1]) : null;
}

scenarios.push({
  name: "qiankun", url: PAGE + "app.html?case=main",
  steps: [
    ...openFeature("qiankun.panel"),
    { fn: async function (api) {
      const st = JSON.parse(await api.eval(EXPR_QK_PHASE));
      api.log("qk-ready " + JSON.stringify(st));
      if (st.phase !== "ready") throw new Error("qiankun: 开窗后阶段不是 ready: " + st.phase);
      const res = await api.cleanShot("80-qiankun-ready.png");
      const w = (res.read.visible && res.read.visible.window) || {};
      if (w.qiankunPhase !== "ready") throw new Error("qiankun-80: 帧读数 data-phase 不是 ready: " + w.qiankunPhase);
      if (!w.qiankunReady) throw new Error("qiankun-80: 帧里没有待开箱文案（qiankun-ready）");
      if (!/待开箱/.test(String(w.qiankunPhaseText))) throw new Error("qiankun-80: 阶段文案不是「待开箱」: " + w.qiankunPhaseText);
    } },
    { fn: async function (api) {
      const clicked = await realPointerClick(api, '[data-testid="qiankun-open"]', "qk-open");
      if (String(clicked.text).indexOf("开启宝箱") < 0) throw new Error("qiankun-81: 点到的不是「开启宝箱」: " + JSON.stringify(clicked.text));
      await api.sleep(700);
      const st = JSON.parse(await api.eval(EXPR_QK_PHASE));
      api.log("qk-question " + JSON.stringify(st));
      if (st.phase !== "question") throw new Error("qiankun: 开箱后阶段不是 question: " + st.phase);
      if (!st.question) throw new Error("qiankun: 答题态读不到题面");
      const res = await api.cleanShot("81-qiankun-question.png");
      const w = (res.read.visible && res.read.visible.window) || {};
      if (w.qiankunPhase !== "question") throw new Error("qiankun-81: 帧读数 data-phase 不是 question: " + w.qiankunPhase);
      if (!w.qiankunQuestion) throw new Error("qiankun-81: 帧里读不到题面原文");
      if (!/答题中/.test(String(w.qiankunPhaseText))) throw new Error("qiankun-81: 阶段文案不是「答题中」: " + w.qiankunPhaseText);
    } },
    { fn: async function (api) {
      // 答对才进冷却：先点选项一，仍停在 question 就点选项二（答错不消耗、可重选）。
      let st = null;
      for (const tid of ["qiankun-answer-1", "qiankun-answer-2"]) {
        const clicked = await realPointerClick(api, '[data-testid="' + tid + '"]', "qk-" + tid);
        if (!clicked.hit) throw new Error("qiankun-82: 选项按钮点不到: " + tid);
        await api.sleep(700);
        st = JSON.parse(await api.eval(EXPR_QK_PHASE));
        api.log("qk-after-" + tid + " " + JSON.stringify(st));
        if (st.phase !== "question") break;
      }
      if (!st || st.phase !== "cooling") throw new Error("qiankun: 答题后阶段不是 cooling（两个选项都没答对）: " + JSON.stringify(st));
      if (!st.award) throw new Error("qiankun: 冷却态读不到最近一次奖品");
      const res = await api.cleanShot("82-qiankun-answered.png");
      const w = (res.read.visible && res.read.visible.window) || {};
      api.log("qk-82-toast=" + JSON.stringify(res.toastText) + " award=" + JSON.stringify(w.qiankunAward) + " cooling=" + JSON.stringify(w.qiankunCooling));
      if (w.qiankunPhase !== "cooling") throw new Error("qiankun-82: 帧读数 data-phase 不是 cooling: " + w.qiankunPhase);
      if (!w.qiankunAward || w.qiankunAward.indexOf("暂无") >= 0) throw new Error("qiankun-82: 帧里读不到已发放的奖品: " + w.qiankunAward);
      if (!/冷却/.test(String(w.qiankunCooling))) throw new Error("qiankun-82: 帧里读不到冷却剩余: " + w.qiankunCooling);
      if (coolingSecOf(w.qiankunCooling) === null) throw new Error("qiankun-82: 冷却剩余不是数字: " + w.qiankunCooling);
    } },
  ],
});

// 乾坤「刷新后阶段保持」：answered（cooling）后 reload，阶段必须仍是 cooling、奖品还在、冷却只是略减。
scenarios.push({
  name: "qiankun-flow",
  url: PAGE + "app.html?case=qiankun-persist",
  steps: [
    ...openFeature("qiankun.panel"),
    { fn: async function (api) {
      // 先在窗口里把流程走到 cooling（不拍帧），记下奖品串与冷却剩余。
      await realPointerClick(api, '[data-testid="qiankun-open"]', "qkf-open");
      await api.sleep(700);
      let st = null;
      for (const tid of ["qiankun-answer-1", "qiankun-answer-2"]) {
        await realPointerClick(api, '[data-testid="' + tid + '"]', "qkf-" + tid);
        await api.sleep(700);
        st = JSON.parse(await api.eval(EXPR_QK_PHASE));
        if (st.phase !== "question") break;
      }
      if (!st || st.phase !== "cooling") throw new Error("qiankun-flow: 答题后没有进入 cooling: " + JSON.stringify(st));
      const rest = coolingSecOf(st.cooling);
      if (rest === null) throw new Error("qiankun-flow: 冷却剩余读不到数字: " + st.cooling);
      const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({state:o.teXing.state, award:o.teXing.award, endTime:o.teXing.endTime, gold:o.base.gold, diamond:o.base.diamond}); })()"));
      api.log("qkf-before-reload phase=" + st.phase + " award=" + JSON.stringify(save.award) + " rest=" + rest + " save=" + JSON.stringify(save));
      if (save.state !== 2) throw new Error("qiankun-flow: 答题后存档 teXing.state 不是 2: " + save.state);
      // 刷新：cooling 必须还在（不重播种），奖品入账不能丢，冷却剩余只能略减（墙钟继续走）。
      const reload = await api.reload("qkf");
      for (let i = 0; i < 120; i++) {
        if (await api.hasTid("feature-qiankun.panel")) break;
        await api.sleep(150);
      }
      await api.sleep(800);
      const opened = await realPointerClick(api, '[data-testid="feature-qiankun.panel"]', "qkf-reopen");
      api.log("qkf-reopen " + JSON.stringify({ text: opened.text, hitTag: opened.hit && opened.hit.tag }));
      for (let i = 0; i < 60 && !(await api.hasTid("window-qiankun.panel")); i++) await api.sleep(150);
      await api.sleep(600);
      const st2 = JSON.parse(await api.eval(EXPR_QK_PHASE));
      const save2 = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({state:o.teXing.state, award:o.teXing.award, endTime:o.teXing.endTime, gold:o.base.gold, diamond:o.base.diamond}); })()"));
      // 产品行为（2026-12-14 修复 QiankunWindow 首帧冷却缺陷后的口径）：
      // 浏览器首帧即真实冷却——QiankunWindow 的 renderNow 在浏览器侧惰性初始化时取 Date.now()，
      // 所以 reload 后**第一次开窗那一帧**的「剩余冷却」就是约 7200 秒的真实值（随 reload 耗时略减）；
      // SSR 首帧才是 0 哨兵（本脚本跑的是真浏览器，拿不到哨兵）。
      // 旧路径「先记录 endTime/1000 的哨兵（实测 1797209779），点刷新才变真值」随缺陷修复已失效，现改为：
      // 首帧必须直接是「剩余冷却 N 秒」，且 N 在 7200 秒档的合理区间（宽上界 < 10000，绝不允许 7 位数以上）。
      const firstRest = coolingSecOf(st2.cooling);
      api.log("qkf-after-reload-first-render phase=" + st2.phase + " coolingRaw=" + JSON.stringify(st2.cooling) + " rest=" + firstRest + " save=" + JSON.stringify(save2) + " boot=" + reload.before.id + "->" + reload.after.id);
      if (st2.phase !== "cooling") throw new Error("qiankun-flow: 刷新后阶段不是 cooling（阶段没保持）: " + st2.phase);
      if (save2.award !== save.award) throw new Error("qiankun-flow: 刷新后奖品串变了: " + save.award + " -> " + save2.award);
      if (save2.endTime !== save.endTime) throw new Error("qiankun-flow: 刷新后冷却终点变了: " + save.endTime + " -> " + save2.endTime);
      if (!(save2.gold >= save.gold) || !(save2.diamond >= save.diamond)) throw new Error("qiankun-flow: 刷新后奖励丢失: " + JSON.stringify({ before: save, after: save2 }));
      if (rest <= 0) throw new Error("qiankun-flow: 刷新前冷却剩余已归零，没法证明「保持」: " + rest);
      // ---- 第一条断言：reload 后首帧（未点刷新）即真实冷却 ----
      if (!/剩余冷却\s*\d+\s*秒/.test(String(st2.cooling))) throw new Error("qiankun-flow: 刷新后首帧冷却文案不是「剩余冷却 N 秒」: " + JSON.stringify(st2.cooling));
      if (firstRest === null) throw new Error("qiankun-flow: 刷新后首帧读不到冷却秒数: " + JSON.stringify(st2.cooling));
      if (!(firstRest < 10000)) throw new Error("qiankun-flow: 刷新后首帧冷却秒数是哨兵量级（>=10000，即旧的 endTime/1000）: " + firstRest);
      if (!(firstRest > 6000)) throw new Error("qiankun-flow: 刷新后首帧冷却秒数过小，不是同一档冷却: " + firstRest);
      if (firstRest > rest) throw new Error("qiankun-flow: 刷新后首帧冷却剩余反而变多（" + rest + " -> " + firstRest + "）");
      const res = await api.cleanShot("83-qiankun-after-reload.png");
      const w = (res.read.visible && res.read.visible.window) || {};
      const boot = (res.read.visible && res.read.visible.boot) || {};
      const shotRest = coolingSecOf(w.qiankunCooling);
      api.log("qkf-frame phase=" + w.qiankunPhase + " award=" + JSON.stringify(w.qiankunAward) + " cooling=" + JSON.stringify(w.qiankunCooling) + " rest=" + shotRest + " boot=" + boot.id + " nav=" + boot.nav);
      if (w.qiankunPhase !== "cooling") throw new Error("qiankun-flow-83: 帧 data-phase 不是 cooling: " + w.qiankunPhase);
      if (!w.qiankunAward || w.qiankunAward.indexOf("暂无") >= 0) throw new Error("qiankun-flow-83: 帧里读不到已入账的奖品: " + w.qiankunAward);
      if (!/剩余冷却\s*\d+\s*秒/.test(String(w.qiankunCooling))) throw new Error("qiankun-flow-83: 图面冷却文案不是「剩余冷却 N 秒」: " + JSON.stringify(w.qiankunCooling));
      if (shotRest === null) throw new Error("qiankun-flow-83: 帧里读不到冷却剩余秒数");
      if (!(shotRest < 10000)) throw new Error("qiankun-flow-83: 图面冷却剩余是哨兵量级（>=10000）: " + shotRest);
      if (shotRest > firstRest) throw new Error("qiankun-flow-83: 图面冷却剩余大于首帧读数（" + firstRest + " -> " + shotRest + "）");
      if (!boot.id || boot.id !== reload.after.id || boot.nav !== "reload") throw new Error("qiankun-flow-83: 帧不是 reload 后的新加载: " + JSON.stringify(boot));
      // ---- 第二条断言：点「刷新状态」用真实墙钟重算，剩余只能更小或相等（保留精确值口径）----
      const refreshed = await realPointerClick(api, '[data-testid="qiankun-refresh"]', "qkf-refresh");
      api.log("qkf-refresh-click " + JSON.stringify({ text: refreshed.text, hitTag: refreshed.hit && refreshed.hit.tag }));
      if (!refreshed.hit) throw new Error("qiankun-flow: 点不到「刷新状态」");
      await api.sleep(700);
      const st3 = JSON.parse(await api.eval(EXPR_QK_PHASE));
      const rest3 = coolingSecOf(st3.cooling);
      api.log("qkf-after-reload-refreshed phase=" + st3.phase + " coolingRaw=" + JSON.stringify(st3.cooling) + " rest=" + rest3);
      api.log("qkf-cooling-text 首帧原文=" + JSON.stringify(st2.cooling) + "（" + firstRest + " 秒）  刷新后原文=" + JSON.stringify(st3.cooling) + "（" + rest3 + " 秒）");
      if (st3.phase !== "cooling") throw new Error("qiankun-flow: 刷新状态后阶段变了: " + st3.phase);
      if (rest3 === null) throw new Error("qiankun-flow: 刷新后读不到冷却剩余");
      if (rest3 > firstRest) throw new Error("qiankun-flow: 刷新后冷却剩余反而变多（" + firstRest + " -> " + rest3 + "）");
      if (firstRest - rest3 > 120) throw new Error("qiankun-flow: 冷却剩余掉了太多（" + firstRest + " -> " + rest3 + "），不是同一档冷却");
      if (!st3.award || st3.award.indexOf("暂无") >= 0) throw new Error("qiankun-flow: 刷新状态后奖品读不到: " + st3.award);
    } },
  ],
});

// ⑦ 收口：库房出售 + 图腾供奉
scenarios.push({
  name: "kufang",
  url: PAGE + "app.html?case=kufang",
  steps: [
    ...openFeature("economy.kufang"),
    { fn: async function (api) {
      // 真实用户路径：出售 → 确认框点「出售」→ 核对库存与资源真的变了 → 关掉确认层 → 走库房内的图腾入口。
      // 上一版停在确认框就截图，02/03/04 的存档完全相同，而且 DOM 直点绕过遮罩把图腾窗盖在确认框后面。
      const SAVE = "(() => { var o={}; for (var i=0;i<localStorage.length;i++){ var k=localStorage.key(i)||''; if(k.indexOf('xxsj_')===0){ try{ o[k.slice(5)]=JSON.parse(localStorage.getItem(k)); }catch(e){} } } return o; })()";
      const snap = async function () {
        return JSON.parse(await api.eval("(() => { var o=" + SAVE + "; var rows={}; Object.keys(o.kfInfo.objs).forEach(function(k){ rows[k]=o.kfInfo.objs[k].num; }); return JSON.stringify({rows:rows,tuiyan:o.base.tuiyan,diamond:o.base.diamond,gold:o.base.gold}); })()"));
      };
      const before = await snap();
      api.log("before " + JSON.stringify(before));
      await api.shot("01-kufang-before.png");
      api.log("sell-click " + (await api.clickText("出售 1 件")));
      for (let i = 0; i < 40 && !(await api.hasTid("feedback-confirm")); i++) await api.sleep(150);
      if (!(await api.hasTid("feedback-confirm"))) throw new Error("kufang: confirm dialog missing");
      await api.sleep(300);
      await api.shot("01b-kufang-sell-confirm.png");
      api.log("confirm " + (await api.clickTid("feedback-confirm-ok")));
      for (let i = 0; i < 40 && (await api.hasTid("feedback-confirm")); i++) await api.sleep(150);
      if (await api.hasTid("feedback-confirm")) throw new Error("kufang: confirm dialog did not close");
      await api.sleep(600);
      const after = await snap();
      api.log("after " + JSON.stringify(after));
      const sold = Object.keys(before.rows).filter(function (k) { return after.rows[k] === before.rows[k] - 1; });
      const gain = { tuiyan: after.tuiyan - before.tuiyan, diamond: after.diamond - before.diamond, gold: after.gold - before.gold };
      api.log("sold=" + JSON.stringify(sold) + " gain=" + JSON.stringify(gain));
      if (sold.length !== 1) throw new Error("kufang: expected exactly one row -1, got " + JSON.stringify(sold));
      if (!(gain.tuiyan > 0 || gain.diamond > 0 || gain.gold > 0)) throw new Error("kufang: no resource gain");
      // 出售成功的 toast 正是「出售后资源到账」的结算原文：先当读数留下（cleanShot 的 toastText），
      // 再清场截图；资源条数字与库房行数同时是图面证据。
      const soldShot = await api.cleanShot("02-kufang-sold.png");
      api.log("kufang-sold-toast=" + JSON.stringify(soldShot.toastText));
      if (!soldShot.toastText) throw new Error("kufang: 出售后没有 toast，无法留存结算原文");
      if (!/出售|仙晶|灵石|推演/.test(soldShot.toastText)) throw new Error("kufang: 出售 toast 文案无关: " + JSON.stringify(soldShot.toastText));
      // 出售成功 toast 是页面反馈，不属于图腾窗：进图腾前先关掉，避免 03/04 顶部残留。
      api.log("toasts-closed " + (await api.closeToasts()));
      await api.sleep(250);
      api.log("totem-entry " + (await api.clickText("去图腾供奉")));
      for (let i = 0; i < 40 && !(await api.hasTid("window-economy.totem")); i++) await api.sleep(150);
      if (!(await api.hasTid("window-economy.totem"))) throw new Error("kufang: totem window missing");
      await api.sleep(500);
      await api.shot("03-totem-before.png", "economy.totem");
      api.log("sacrifice " + (await api.clickText("结算供奉")));
      await api.sleep(700);
      // 奇物祭完成 toast 承载「推演点×60、图腾经验+4」这条结果：先留 toastText，再清场；
      // 关掉 toast 后必须仍能在图上读到「推演点 9,060」（资源条第 3 格）与「当前经验 4」（图腾窗内）。
      const totemShot = await api.cleanShot("04-totem-sacrificed.png", "economy.totem");
      api.log("totem-sacrifice-toast=" + JSON.stringify(totemShot.toastText));
      if (!totemShot.toastText) throw new Error("totem: 结算供奉后没有 toast，无法留存结算原文");
      if (!/推演点|图腾|经验|奇物/.test(totemShot.toastText)) throw new Error("totem: 供奉 toast 文案无关: " + JSON.stringify(totemShot.toastText));
      const totemSave = JSON.parse(await api.eval("(() => { var o=" + SAVE + "; return JSON.stringify({ tuiyan:o.base.tuiyan, exp:o.jzttInfo.exp }); })()"));
      const digitsOnly = function (s) { return String(s || "").replace(/[^0-9]/g, ""); };
      const chipTuiyan = String((totemShot.read.visible.resources || {}).tuiyan || "");
      if (digitsOnly(chipTuiyan) !== String(totemSave.tuiyan)) throw new Error("totem: 资源条推演点读不到/与存档不一致 chip=" + JSON.stringify(chipTuiyan) + " save=" + totemSave.tuiyan);
      const totemWinText = String(totemShot.read.windowText || "");
      const expHit = totemWinText.match(/当前经验\s*(\d+)/);
      if (!expHit) throw new Error("totem: 关掉 toast 后图腾窗内读不到「当前经验」: " + totemWinText.slice(0, 160));
      if (Number(expHit[1]) !== totemSave.exp) throw new Error("totem: 窗内当前经验与存档不一致 图=" + expHit[1] + " save=" + totemSave.exp);
      api.log("totem-visible tuiyan=" + JSON.stringify(chipTuiyan) + " exp=" + JSON.stringify(expHit[0]) + " save=" + JSON.stringify(totemSave));
    } },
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
    { fn: async function (api) {
      const res = await api.cleanShot("02-zhuyan-chosen.png");
      api.log("zhuyan-toast=" + JSON.stringify(res.toastText));
      if (!/驻颜/.test(res.toastText)) throw new Error("zhuyan: 驻颜 toast 缺失: " + JSON.stringify(res.toastText));
    } },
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
    { fn: async function (api) {
      const res = await api.cleanShot("03-rename-done.png");
      api.log("rename-toast=" + JSON.stringify(res.toastText));
      if (!/改名/.test(res.toastText)) throw new Error("rename: 改名成功 toast 缺失: " + JSON.stringify(res.toastText));
      // 关掉 toast 后窗内的完成态（现名「甲」）：有的实现确认后会关窗，故只记录不硬断言，图面由本帧截图核对。
      api.log("rename-window=" + JSON.stringify(String(res.read.windowText || "").slice(0, 120)));
    } },
  ],
});
// ================= 返工：真实入口证据（阻断①②③④⑥⑦⑧⑨） =================
/** 读取当前页面存档快照（独立 localStorage 原值，不做别名）。 */
const EXPR_SAVE = "(() => { var o={}; for (var i=0;i<localStorage.length;i++){ var k=localStorage.key(i)||''; if(k.indexOf('xxsj_')===0){ try{ o[k.slice(5)]=JSON.parse(localStorage.getItem(k)); }catch(e){} } } return o; })()";
const EXPR_GUIDE_INFO = "(() => { var l=document.querySelector('[data-testid=\"guide-layer\"]'); if(!l) return {active:false}; var t=document.querySelector('[data-testid=\"guide-text\"]'); var p=document.querySelector('[data-testid=\"guide-progress\"]'); return {active:true, group:l.getAttribute('data-guide-group'), step:l.getAttribute('data-guide-step'), target:l.getAttribute('data-guide-target')||'', text:t?t.textContent:'', progress:p?(p.textContent||'').replace(/\\s+/g,' ').trim():'', ring:!!document.querySelector('[data-testid=\"guide-ring\"]'), masks:document.querySelectorAll('[data-testid^=\"guide-mask\"]').length}; })()";
const EXPR_GUIDE_READY = "(() => !!document.querySelector('[data-testid=\"guide-layer\"]'))()";
const EXPR_NEXT = "(() => { var b=document.querySelector('[data-testid=\"guide-next\"]'); if(!b) return 'NO NEXT'; b.click(); return 'next'; })()";

/**
 * 引导目标的「看得见 / 被盖住」核对（只读）：复刻 GuideLayer.measureGuideTarget 的判定口径
 * （src/ui/guide/GuideLayer.tsx：取目标矩形中心点、在元素栈里跳过引导层自身 .wx-guide 之后的
 * 第一个命中元素，是目标自身/祖先/后代才算可见，否则 measureGuideTarget 返回 null）。
 * 同时取回目标矩形、环矩形、气泡矩形与遮罩片数，供断言核对「这一步为什么该圈选 / 该退化」。
 */
const EXPR_GUIDE_GEOM = "(() => { var l=document.querySelector('[data-testid=\"guide-layer\"]'); if(!l) return {active:false}; var tg=l.getAttribute('data-guide-target')||''; var el=null; if(tg){ try{ el=document.querySelector('[data-guide-id=\"'+tg+'\"]'); }catch(e){ el=null; } } var box=function(e){ if(!e) return null; var r=e.getBoundingClientRect(); return {x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}; }; var covered=null, hitTag='', hitTestid='', reason=''; if(!tg){ reason='target 为空（target=null 的收尾步）'; } else if(!el){ covered=true; reason='锚点不存在'; } else { var r=el.getBoundingClientRect(); if(!(r.width>0)||!(r.height>0)){ covered=true; reason='尺寸为0'; } else { var cx=r.left+r.width/2, cy=r.top+r.height/2; var stack=[]; try{ stack=(document.elementsFromPoint?document.elementsFromPoint(cx,cy):[document.elementFromPoint(cx,cy)])||[]; }catch(e){ stack=[]; } var hit=null; for(var i=0;i<stack.length;i++){ var n=stack[i]; if(n&&n.closest&&n.closest('.wx-guide')) continue; hit=n; break; } if(!hit){ covered=false; reason='无命中（按可见处理）'; } else { var ok=(hit===el)||el.contains(hit)||(hit.contains&&hit.contains(el)); covered=!ok; hitTag=hit.tagName||''; hitTestid=(hit.getAttribute&&hit.getAttribute('data-testid'))||''; reason=ok?'命中目标自身/祖先/后代（可见）':'命中别的元素（被盖住）'; } } } return {active:true, target:tg, targetBox:box(el), ringBox:box(document.querySelector('[data-testid=\"guide-ring\"]')), bubbleBox:box(document.querySelector('[data-testid=\"guide-bubble\"]')), masks:document.querySelectorAll('[data-testid^=\"guide-mask\"]').length, covered:covered, hitTag:hitTag, hitTestid:hitTestid, reason:reason, vw:innerWidth, vh:innerHeight}; })()";

/**
 * 引导态的两种形态各自写死断言（不放宽，只换成新语义）：
 * - mode="ring"（目标可见：在窗内或未被遮）→ ring=true 且 masks=4，且环必须贴着目标矩形（RING_PAD=6）；
 * - mode="degraded"（目标被别的面板/弹窗盖住）→ ring=false 且 masks=1（居中气泡 + 整屏遮罩），
 *   气泡仍在视口内且水平居中，文案与进度都得有字（退化只改定位，不吞字）。
 * 两种形态都要求「产品实测形态」与「遮挡核对结论」自洽：可见却退化 / 被盖却画环 都算失败。
 * 每一步都把 ring/masks/target/气泡文案/命中元素写进 log，报告可直接引用「为什么这一步是退化的」。
 */
async function assertGuide(api, label, expect) {
  const mode = expect && expect.mode;
  if (mode !== "ring" && mode !== "degraded") throw new Error(label + ": assertGuide 必须显式给 mode（ring/degraded），拒绝放行");
  const guide = await api.eval(EXPR_GUIDE_INFO);
  const geom = await api.eval(EXPR_GUIDE_GEOM);
  api.log(label + " 引导态 " + JSON.stringify({
    target: guide && guide.target,
    ring: guide && guide.ring,
    masks: guide && guide.masks,
    progress: (guide && guide.progress) || "",
    气泡文案: String((guide && guide.text) || ""),
    遮挡核对: geom && { covered: geom.covered, 命中: String(geom.hitTag || "") + "/" + String(geom.hitTestid || ""), 原因: geom.reason },
    环矩形: geom && geom.ringBox,
    气泡矩形: geom && geom.bubbleBox,
  }));
  if (!guide || !guide.active) throw new Error(label + ": 引导层不在: " + JSON.stringify(guide));
  if (expect.target && guide.target !== expect.target) throw new Error(label + ": 引导目标不是 " + expect.target + "（实测 " + JSON.stringify(guide.target) + "）");
  if (!String(guide.text || "").trim()) throw new Error(label + ": 气泡文案是空的（退化态也不许吞字）");
  if (!String(guide.progress || "").trim()) throw new Error(label + ": 气泡进度是空的");
  if (mode === "ring") {
    if (geom.covered !== false) throw new Error(label + ": 遮挡核对说目标没被看见，不成立为圈选态: " + JSON.stringify({ covered: geom.covered, why: geom.reason, 命中: geom.hitTag + "/" + geom.hitTestid }));
    if (guide.ring !== true) throw new Error(label + ": 目标可见却没有圈选环（ring=false）");
    if (guide.masks !== 4) throw new Error(label + ": 圈选态遮罩应为 4 片（挖洞式），实测 " + guide.masks);
    if (geom.masks !== guide.masks) throw new Error(label + ": 两次读数遮罩片数不一致 " + guide.masks + " vs " + geom.masks);
    const t = geom.targetBox, r = geom.ringBox;
    if (!t || !r) throw new Error(label + ": 目标或圈选环矩形读不到: " + JSON.stringify({ targetBox: t, ringBox: r }));
    const padOk = Math.abs(r.x - Math.max(0, t.x - 6)) <= 2 && Math.abs(r.y - Math.max(0, t.y - 6)) <= 2 &&
      Math.abs(r.w - (t.w + 12)) <= 2 && Math.abs(r.h - (t.h + 12)) <= 2;
    if (!padOk) throw new Error(label + ": 圈选环没贴着目标矩形（RING_PAD=6），环指到了别处: 目标 " + JSON.stringify(t) + " 环 " + JSON.stringify(r));
    if (r.x < -1 || r.y < -1 || r.x + r.w > geom.vw + 1 || r.y + r.h > geom.vh + 1) throw new Error(label + ": 圈选环越出视口: " + JSON.stringify(r));
  } else {
    if (geom.covered !== true) throw new Error(label + ": 目标其实看得见（" + geom.reason + "），退化态是误判: " + JSON.stringify({ target: guide.target, 命中: geom.hitTag + "/" + geom.hitTestid }));
    if (guide.ring !== false) throw new Error(label + ": 目标被覆盖却仍画了指向错误位置的圈选环（ring=true）:" + JSON.stringify(guide.target));
    if (guide.masks !== 1) throw new Error(label + ": 退化态应是 1 片整屏遮罩，实测 " + guide.masks);
    const b = geom.bubbleBox;
    if (!b) throw new Error(label + ": 退化态读不到气泡矩形");
    if (Math.abs((b.x + b.w / 2) - geom.vw / 2) > 2) throw new Error(label + ": 退化态气泡没水平居中: 气泡 " + JSON.stringify(b) + "（视口宽 " + geom.vw + "）");
    if (b.x < -1 || b.y < -1 || b.x + b.w > geom.vw + 1 || b.y + b.h > geom.vh + 1) throw new Error(label + ": 退化态气泡越出视口: " + JSON.stringify(b));
  }
  return { guide: guide, geom: geom };
}

/**
 * 事件选项的长文案版面自检（对应 member-cultivation.css 的 .wx-mem-event-option 改动）：
 * 1) 文字没被垂直/水平裁掉（scrollHeight ≤ clientHeight、scrollWidth ≤ clientWidth）——否定「压边框」；
 * 2) 仍是 flex + align-items:flex-start + padding 14px 16px —— 本轮修复的事实源，被改回就报错；
 * 3) 按钮高度 ≥ 触控高度 44px（长进来只会变高，不会被压扁）。
 * 结果态（选项已收起）时 required=false 只记录不抛错。
 */
const EXPR_EVENT_OPTION_FIT = "(() => { var p=document.querySelector('[data-testid=\"event-popup\"]'); if(!p) return {open:false}; var bs=[].slice.call(p.querySelectorAll('.wx-mem-event-option')); return {open:true, vw:innerWidth, vh:innerHeight, n:bs.length, opts:bs.map(function(b){ var r=b.getBoundingClientRect(); var cs=getComputedStyle(b); return {label:(b.textContent||'').trim(), x:Math.round(r.left), y:Math.round(r.top), w:Math.round(r.width), h:Math.round(r.height), scrollH:b.scrollHeight, clientH:b.clientHeight, scrollW:b.scrollWidth, clientW:b.clientWidth, display:cs.display, alignItems:cs.alignItems, padTop:cs.paddingTop, padRight:cs.paddingRight, padBottom:cs.paddingBottom, padLeft:cs.paddingLeft, lineH:cs.lineHeight}; }) }; })()";

async function assertEventOptions(api, label, required) {
  const fit = await api.eval(EXPR_EVENT_OPTION_FIT);
  if (!fit || !fit.open) {
    if (required === false) { api.log(label + " 选项版面：事件窗不在，跳过"); return fit; }
    throw new Error(label + ": 事件窗不在，读不到选项版面: " + JSON.stringify(fit));
  }
  if (!fit.n) {
    if (required === false) { api.log(label + " 选项版面：当前是结果态，没有 .wx-mem-event-option，跳过"); return fit; }
    throw new Error(label + ": 事件窗里没有 .wx-mem-event-option 选项");
  }
  api.log(label + " 选项版面 " + JSON.stringify(fit.opts.map(function (o) {
    return { 文案: o.label, 高: o.h, 宽: o.w, scrollH: o.scrollH, clientH: o.clientH, scrollW: o.scrollW, clientW: o.clientW, 内边距: o.padTop + "/" + o.padBottom, align: o.alignItems, 行高: o.lineH, y: o.y };
  })));
  for (let i = 0; i < fit.opts.length; i++) {
    const o = fit.opts[i];
    if (o.scrollH > o.clientH + 1) throw new Error(label + ": 选项文字被垂直裁掉（scrollH=" + o.scrollH + " > clientH=" + o.clientH + "），文字会压上下边框: " + o.label);
    if (o.scrollW > o.clientW + 1) throw new Error(label + ": 选项文字被水平裁掉（scrollW=" + o.scrollW + " > clientW=" + o.clientW + "）: " + o.label);
    // Chrome 的 computed 值会把 align-items:flex-start 规整成 flow-start（等价写法），两种都认。
    if (o.display !== "flex" || !/^(flex-start|flow-start)$/.test(String(o.alignItems))) throw new Error(label + ": 选项不是 flex + align-items:flex-start（长文案修复丢失）: " + JSON.stringify({ display: o.display, alignItems: o.alignItems }) + " " + o.label);
    if (o.padTop !== "14px" || o.padBottom !== "14px" || o.padLeft !== "16px" || o.padRight !== "16px") throw new Error(label + ": 选项内边距不是 14px 上下 / 16px 左右: " + JSON.stringify({ t: o.padTop, r: o.padRight, b: o.padBottom, l: o.padLeft }) + " " + o.label);
    if (!(o.h >= 44)) throw new Error(label + ": 选项高度不足触控高度 44px（被压扁）: " + JSON.stringify({ h: o.h }) + " " + o.label);
  }
  return fit;
}
const EXPR_NEXT_FEW = "(() => { for (var i=0;i<8;i++){ var b=document.querySelector('[data-testid=\"guide-next\"]'); if(!b) break; b.click(); } return 'advanced'; })()";

// ================= 360 产业窗几何读数探针（独立复验补漏） =================
// 14-complex-360-estate.png 原来只能靠「读 CSS + 组件结构」推断三件事：
//   ① 工具条三钮（一键取消安排/一键安排/关闭）都在正文内、没被裁掉；
//   ②「入岗」按钮全部在页面流里直接可见，不是被固定高度截断后靠内部滚动；
//   ③ 岗3/4 这类「未解锁」文字与「扩建（仙晶 N）」按钮不压字。
// 那张图当时 read.visible 里没有对应读数（visible.window 全是文本类字段），属于构造性证据。
// 这里把三件事变成同一渲染状态下的 DOM 几何读数（rect / clientXxx / scrollXxx），
// 挂到该帧 read.visible.layoutProbe 上（只新增字段，不动任何既有一帧一字段的语义），
// 断言在 Node 侧 throw —— 读数只记事实，「不算重叠、不判断越界」留给断言。
function estateLayoutProbe() {
  var n1 = function (v) { return Math.round(v * 10) / 10; };
  var R = function (el) {
    if (!el) return null;
    var b = el.getBoundingClientRect();
    return { left: n1(b.left), top: n1(b.top), right: n1(b.right), bottom: n1(b.bottom), w: n1(b.width), h: n1(b.height) };
  };
  var T = function (el) { return el ? (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40) : ""; };
  var cls = function (el) { return el ? String(el.className || "") : ""; };
  var frame = document.querySelector('[data-testid="window-economy.estate"]');
  if (!frame) return { missing: "window-economy.estate" };
  // 正文容器：优先 .wx-shell-window-body（窗口框架自带的正文滚动容器），没有就退回窗框本身。
  var body = frame.querySelector(".wx-shell-window-body") || frame;
  var scroll = frame.querySelector('[data-testid="estate-scroll"]') || frame.querySelector(".wx-eco-scroll");
  var out = {
    probe: "estateLayoutProbe",
    viewport: { w: window.innerWidth, h: window.innerHeight },
    body: {
      selector: body === frame ? '[data-testid="window-economy.estate"]' : ".wx-shell-window-body",
      className: cls(body),
      rect: R(body),
      clientWidth: body.clientWidth, clientHeight: body.clientHeight,
      scrollWidth: body.scrollWidth, scrollHeight: body.scrollHeight,
      scrollTop: body.scrollTop, scrollLeft: body.scrollLeft,
    },
    scrollRegion: scroll ? {
      selector: scroll.getAttribute("data-testid") ? '[data-testid="' + scroll.getAttribute("data-testid") + '"]' : ".wx-eco-scroll",
      rect: R(scroll),
      clientWidth: scroll.clientWidth, clientHeight: scroll.clientHeight,
      scrollWidth: scroll.scrollWidth, scrollHeight: scroll.scrollHeight,
      scrollTop: scroll.scrollTop,
    } : null,
    toolbar: null,
    candidates: { containers: [], buttons: { total: 0, visible: 0 } },
    slotRows: [],
  };
  // ① 工具条：三钮各自 rect + 文字 + 工具条 rect + 工具条父容器（正文 section）rect。
  var tb = frame.querySelector(".wx-eco-toolbar");
  if (tb) {
    var tbtns = [].slice.call(tb.querySelectorAll(".wx-btn"));
    out.toolbar = {
      selector: ".wx-eco-toolbar",
      className: cls(tb),
      rect: R(tb),
      parent: {
        tag: tb.parentElement ? tb.parentElement.tagName : "",
        className: cls(tb.parentElement),
        testId: tb.parentElement ? (tb.parentElement.getAttribute("data-testid") || "") : "",
        rect: R(tb.parentElement),
      },
      buttons: tbtns.map(function (b) { return { text: T(b), rect: R(b) }; }),
    };
  }
  // ② 候选成员区（.wx-eco-candidates / .wx-eco-slot-cands）：容器自身 client/scroll 高度，
  //    以及「入岗」按钮的可见数/总数。可见 = offsetParent 非空且 rect 有面积（真渲染进流的按钮）。
  var cands = [].slice.call(frame.querySelectorAll(".wx-eco-candidates"));
  if (cands.length === 0) cands = [].slice.call(frame.querySelectorAll(".wx-eco-slot-cands"));
  var allCandBtns = [];
  for (var ci = 0; ci < cands.length; ci++) {
    var cEl = cands[ci];
    var cBtns = [].slice.call(cEl.querySelectorAll(".wx-btn"));
    var cVis = 0;
    for (var bj = 0; bj < cBtns.length; bj++) {
      var br = cBtns[bj].getBoundingClientRect();
      if (cBtns[bj].offsetParent !== null && br.width > 0 && br.height > 0) cVis++;
      if (allCandBtns.indexOf(cBtns[bj]) < 0) allCandBtns.push(cBtns[bj]);
    }
    out.candidates.containers.push({
      index: ci,
      className: cls(cEl),
      rect: R(cEl),
      clientWidth: cEl.clientWidth, clientHeight: cEl.clientHeight,
      scrollWidth: cEl.scrollWidth, scrollHeight: cEl.scrollHeight,
      buttons: { total: cBtns.length, visible: cVis },
    });
  }
  var visAll = 0;
  for (var bk = 0; bk < allCandBtns.length; bk++) {
    var arr = allCandBtns[bk].getBoundingClientRect();
    if (allCandBtns[bk].offsetParent !== null && arr.width > 0 && arr.height > 0) visAll++;
  }
  out.candidates.buttons = { total: allCandBtns.length, visible: visAll };
  // ③ 岗位行：每行的「岗N：未解锁/空位/在岗」文本与「扩建（仙晶 N）」按钮 rect；
  //    重叠判定原样记下来（overlap 布尔值来自矩形相交计算，不是人工判断）；
  //    360 下多数行不在首屏，rect 仍按视口坐标取，标 offScreen 但不跳过断言。
  var rows = [].slice.call(frame.querySelectorAll("li.wx-eco-slot"));
  for (var ri = 0; ri < rows.length; ri++) {
    var row = rows[ri];
    var labelEl = row.querySelector(".wx-eco-slot-label");
    var labelRect = R(labelEl);
    var actBtns = [].slice.call(row.querySelectorAll(".wx-btn")).filter(function (b) { return T(b).indexOf("扩建") >= 0; });
    var action = actBtns.length ? actBtns[0] : null;
    var actionRect = R(action);
    var overlap = false;
    if (labelRect && actionRect) {
      var ow = Math.min(labelRect.right, actionRect.right) - Math.max(labelRect.left, actionRect.left);
      var oh = Math.min(labelRect.bottom, actionRect.bottom) - Math.max(labelRect.top, actionRect.top);
      overlap = (ow > 0.5) && (oh > 0.5);
    }
    var card = row.closest ? row.closest("[data-testid^='estate-card-']") : null;
    var rowRect = R(row);
    var offScreen = !!(rowRect && (rowRect.bottom <= 0 || rowRect.top >= window.innerHeight));
    out.slotRows.push({
      index: ri,
      card: card ? (card.getAttribute("data-testid") || "") : "",
      label: T(labelEl),
      labelRect: labelRect,
      actionText: T(action),
      actionRect: actionRect,
      overlap: overlap,
      offScreen: offScreen,
    });
  }
  return out;
}
// 断言只跑「读数成立与否」，与 fitCheck 一样失败即 throw：不为通过让步。
function assertEstateLayoutProbe(probe) {
  if (!probe) throw new Error("estate layoutProbe 缺失：14-complex-360-estate.png 没有几何读数");
  if (probe.missing) throw new Error("estate layoutProbe：窗口元素找不到（" + probe.missing + "）");
  var b = probe.body;
  if (!b || !(b.clientWidth > 0) || !(b.clientHeight > 0)) throw new Error("estate layoutProbe：正文容器尺寸为 0 " + JSON.stringify(b));
  // 断言 1：正文无横向溢出。
  if (!(b.scrollWidth <= b.clientWidth + 1)) throw new Error("正文横向溢出：scrollWidth=" + b.scrollWidth + " > clientWidth=" + b.clientWidth);
  var bLeft = b.rect.left, bRight = b.rect.right, bTop = b.rect.top, bBottom = b.rect.bottom;
  // 断言 2：工具条三钮全部落在正文左/右边界内，且底边不越过正文底边（没有被裁掉）。
  var tb = probe.toolbar;
  if (!tb || !tb.buttons || tb.buttons.length !== 3) throw new Error("estate layoutProbe：工具条按钮数不是 3 → " + JSON.stringify(tb && tb.buttons && tb.buttons.length));
  var texts = tb.buttons.map(function (x) { return x.text; }).join("/");
  if (texts.indexOf("一键取消安排") < 0 || texts.indexOf("一键安排") < 0 || texts.indexOf("关闭") < 0) throw new Error("estate layoutProbe：工具条按钮文案不符 → " + texts);
  for (var i = 0; i < tb.buttons.length; i++) {
    var bt = tb.buttons[i], r = bt.rect;
    if (!r || !(r.w > 0 && r.h > 0)) throw new Error("estate layoutProbe：工具条按钮尺寸为 0 → " + bt.text);
    if (r.left < bLeft - 1) throw new Error("工具条按钮越出正文左边界：" + bt.text + " left=" + r.left + " < " + bLeft);
    if (r.right > bRight + 1) throw new Error("工具条按钮越出正文右边界：" + bt.text + " right=" + r.right + " > " + bRight);
    if (r.top < bTop - 1) throw new Error("工具条按钮越出正文上边界：" + bt.text + " top=" + r.top + " < " + bTop);
    if (r.bottom > bBottom + 1) throw new Error("工具条按钮越出正文下边界（被裁掉）：" + bt.text + " bottom=" + r.bottom + " > " + bBottom);
  }
  // 断言 3：候选区没有被固定高度截断（scrollHeight ≈ clientHeight），且「入岗」按钮全数渲染进流。
  var cs = probe.candidates;
  if (!cs || !cs.containers || cs.containers.length === 0) throw new Error("estate layoutProbe：没有找到候选成员区（.wx-eco-candidates）");
  for (var k = 0; k < cs.containers.length; k++) {
    var cc = cs.containers[k];
    if (!(cc.scrollHeight <= cc.clientHeight + 1)) throw new Error("候选区被固定高度截断：第 " + k + " 个容器 scrollHeight=" + cc.scrollHeight + " > clientHeight=" + cc.clientHeight);
    if (!(cc.scrollWidth <= cc.clientWidth + 1)) throw new Error("候选区横向溢出：第 " + k + " 个容器 scrollWidth=" + cc.scrollWidth + " > clientWidth=" + cc.clientWidth);
    if (cc.buttons.visible !== cc.buttons.total) throw new Error("候选区有按钮没进流：第 " + k + " 个容器 visible=" + cc.buttons.visible + " / total=" + cc.buttons.total);
  }
  if (!(cs.buttons.total > 0)) throw new Error("estate layoutProbe：入岗按钮总数为 0");
  if (cs.buttons.visible !== cs.buttons.total) throw new Error("入岗按钮有没进流的：visible=" + cs.buttons.visible + " / total=" + cs.buttons.total);
  // 断言 4：每行「未解锁」文字与「扩建」按钮矩形不相交，且「扩建」按钮不越出正文右边界。
  if (!probe.slotRows || probe.slotRows.length === 0) throw new Error("estate layoutProbe：没有取到岗位行（li.wx-eco-slot）");
  var withAction = 0;
  for (var j = 0; j < probe.slotRows.length; j++) {
    var rw = probe.slotRows[j];
    if (!rw.actionRect) continue;
    withAction++;
    if (rw.overlap) throw new Error("岗位行文字与「扩建」按钮重叠：" + (rw.card || "") + " " + rw.label + " label=" + JSON.stringify(rw.labelRect) + " action=" + JSON.stringify(rw.actionRect));
    if (rw.actionRect.right > bRight + 1) throw new Error("「扩建」按钮越出正文右边界：" + rw.label + " right=" + rw.actionRect.right + " > " + bRight);
  }
  if (withAction === 0) throw new Error("estate layoutProbe：没有任何「扩建」按钮行，未解锁行重叠断言没有被真正执行");
  return { toolbarButtons: tb.buttons.length, candidateContainers: cs.containers.length, candidateButtons: cs.buttons.total, slotRows: probe.slotRows.length, rowsWithExpand: withAction };
}
const EXPR_ESTATE_LAYOUT_PROBE = "(" + estateLayoutProbe.toString() + ")()";

// ================= P3 §8.2：多视口复杂窗口 + 手机真实触控 =================
// 此前 100 张里 96 张是 1264×805 桌面视口。这里给 360/390/768/1440 各补一张真实复杂窗口，
// 并补手机家谱捏合拖动、手机引导点按、手机开战和桌面窄高度——手机步骤走 CDP 触摸事件，
// 不是只改设备尺寸。每张图仍由 shot() 在同一次渲染里先取 DOM 读数再截图。

scenarios.push({
  name: "cx-360-estate", url: PAGE + "app.html?case=main",
  viewport: { w: 360, h: 800, touch: true },
  steps: [
    { waitFor: exprFeatureReady("cultivation.gongfa"), timeout: 25000 },
    { settle: 800 },
    { fn: async function (api) {
      api.log("touch-open " + (await api.tapTid("feature-economy.estate")));
      for (let i = 0; i < 50 && !(await api.hasTid("window-economy.estate")); i++) await api.sleep(150);
      await api.sleep(500);
      api.log("fit " + JSON.stringify(await api.fitCheck("window-economy.estate")));
      // 几何读数与截图在同一次 Runtime.evaluate 里取（先读后截），写进这一帧的 read.visible.layoutProbe；
      // 断言失败即 throw（场景记 error），不把「看 CSS 推断」当成这一帧的图面证据。
      const probe = await api.shotProbe("14-complex-360-estate.png", EXPR_ESTATE_LAYOUT_PROBE);
      const summary = assertEstateLayoutProbe(probe);
      api.log("layoutProbe summary " + JSON.stringify(summary));
    } },
  ],
});

scenarios.push({
  name: "cx-390-qiankun", url: PAGE + "app.html?case=main",
  viewport: { w: 390, h: 844, touch: true },
  steps: [
    { waitFor: exprFeatureReady("cultivation.gongfa"), timeout: 25000 },
    { settle: 800 },
    { fn: async function (api) {
      api.log("touch-open " + (await api.tapTid("feature-qiankun.panel")));
      for (let i = 0; i < 50 && !(await api.hasTid("window-qiankun.panel")); i++) await api.sleep(150);
      await api.sleep(500);
      api.log("fit " + JSON.stringify(await api.fitCheck("window-qiankun.panel")));
      await api.shot("15-complex-390-qiankun.png");
    } },
  ],
});

scenarios.push({
  name: "cx-768-youjian", url: PAGE + "app.html?case=youjian",
  viewport: { w: 768, h: 1024 },
  steps: [
    { waitFor: exprFeatureReady("youjian.panel"), timeout: 25000 },
    { settle: 700 },
    { fn: async function (api) {
      api.log("open " + (await api.clickTid("feature-youjian.panel")));
      for (let i = 0; i < 50 && !(await api.hasTid("window-youjian.panel")); i++) await api.sleep(150);
      await api.sleep(400);
      api.log("row " + (await api.clickText("族中嘉奖")));
      for (let i = 0; i < 50 && !(await api.hasTid("window-youjian.detail")); i++) await api.sleep(150);
      await api.sleep(500);
      api.log("fit " + JSON.stringify(await api.fitCheck("window-youjian.detail")));
      await api.shot("16-complex-768-youjian.png");
    } },
  ],
});

scenarios.push({
  name: "cx-1440-member", url: PAGE + "app.html?case=main",
  viewport: { w: 1440, h: 900 },
  steps: [
    { waitFor: exprFeatureReady("cultivation.gongfa"), timeout: 25000 },
    { settle: 900 },
    { fn: async function (api) {
      api.log("node " + (await api.clickText("王启元")));
      for (let i = 0; i < 50 && !(await api.hasTid("window-roster.memberDetail")); i++) await api.sleep(150);
      await api.sleep(500);
      api.log("fit " + JSON.stringify(await api.fitCheck("window-roster.memberDetail")));
      await api.shot("17-complex-1440-member.png");
    } },
  ],
});

scenarios.push({
  name: "mobile-family-touch", url: PAGE + "app.html?case=mobile-family",
  viewport: { w: 360, h: 800, touch: true },
  steps: [
    { waitFor: exprFeatureReady("cultivation.gongfa"), timeout: 25000 },
    { settle: 900 },
    { fn: async function (api) {
      // 缩放的事实源只有一个：存档 shijiaInfo.sfbl（0–100）→ 节点 scale 0.5..1.0。
      // 本场景拍三件事：捏合缩小（18/18a 一对）、平移（18c，单独一帧，避免平移掩盖缩放）、
      // 刷新后保持（18b：reload 读回 localStorage 再拍，读数值必须与刷新前一致）。
      const SAVE = "(() => { var o={}; for (var i=0;i<localStorage.length;i++){ var k=localStorage.key(i)||''; if(k.indexOf('xxsj_')===0){ try{ o[k.slice(5)]=JSON.parse(localStorage.getItem(k)); }catch(e){} } } return o; })()";
      const map = async function () {
        const r = await api.eval("(() => { var el=document.querySelector('[data-testid=\"family-canvas\"]'); var sv=document.querySelector('[data-testid=\"family-scale-toolbar\"] [data-testid=\"scale-value\"]'); var o=" + SAVE + "; var t=el?getComputedStyle(el).transform:''; var m=t.match(/^matrix\\(([^)]+)\\)$/); var nums=m?m[1].split(',').map(Number):[]; return JSON.stringify({ transform:t, scale:nums.length===6?Math.round(nums[0]*1000)/1000:null, tx:nums.length===6?Math.round(nums[4]*10)/10:null, ty:nums.length===6?Math.round(nums[5]*10)/10:null, scaleText: sv?sv.textContent.trim():'', sfbl:(o.shijiaInfo&&typeof o.shijiaInfo.sfbl==='number')?o.shijiaInfo.sfbl:null }); })()");
        return typeof r === "string" ? JSON.parse(r) : r;
      };
      const expectScaleOfSfbl = function (sfbl) { return Math.round((0.5 + (Number(sfbl) || 0) / 100 * 0.5) * 1000) / 1000; };

      const before = await map();
      api.log("family-before " + JSON.stringify(before));
      if (before.scaleText !== "100") throw new Error("family-before: scale-value 不是默认 100: " + before.scaleText);
      if (Math.abs(before.scale - 1) > 0.001) throw new Error("family-before: 画布 scale 不是 1.0: " + before.scale);
      if (before.sfbl !== 100) throw new Error("family-before: 存档 sfbl 不是 100: " + before.sfbl);
      const beforeShot = await api.cleanShot("18a-mobile-family-before.png");
      const beforeVisible = beforeShot.read.visible;
      api.log("family-before-shot scaleValue=" + JSON.stringify(beforeVisible.scaleValue) + " mapScale=" + JSON.stringify(beforeVisible.mapScale));
      if (beforeVisible.scaleValue !== "100") throw new Error("family-before: 帧读数里 scale-value 不是 100: " + beforeVisible.scaleValue);
      if (beforeVisible.mapScale === null || Math.abs(beforeVisible.mapScale - 1) > 0.001) throw new Error("family-before: 帧读数里画布 scale 不是 1.0: " + beforeVisible.mapScale);

      await api.fitCheck("family-map");
      await api.eval("(() => { window.__p3Touch=[]; ['touchstart','touchmove','touchend','pointerdown','pointermove','pointerup','pointercancel'].forEach(function(t){ document.addEventListener(t,function(e){ window.__p3Touch.push(t+':'+((e.target&&e.target.tagName)||'')); },true); }); return 'armed'; })()");
      // 只校验「双指按下」那一刻的两个落点都在背景上：按下后 pointer capture 会跟随。
      // 空白带宽取 110（＝起捏时两指间距），保证 x±55 两个触点都落在视口内且都在背景上；
      // 否则起捏的第一个 touchStart 就有一个点在视口外，Chrome 只派发单指，捏合会退化成拖动。
      const span = await api.emptySpan("family-map", 110);
      api.log("empty-span " + JSON.stringify(span));
      if (!span) throw new Error("no empty span for pinch");
      // 方向必须是从 100 档捏小：缩放域上限是 1.0（sfbl=100），从 50 放大到 110 只会被判为已到顶、画面不动。
      // 收指到 90（而不是 60）：捏合落点 = 90/110 ≈ 0.818 档（sfbl≈64），与 18e 的 9 档错开，
      // 否则 18/18d/18e 会是同一个缩放、同一个平移的同一张图，三张一样的图反而增加同哈希组。
      api.log(await api.pinchAt(span.x, span.y, 110, 90, 8));
      await api.sleep(400);
      api.log("touchlog " + JSON.stringify(await api.eval("window.__p3Touch.slice(0,24)")));
      const after = await map();
      api.log("family-after-pinch " + JSON.stringify(after));
      if (!(after.scale < before.scale - 0.05)) throw new Error("family: 捏合没有把画布 scale 捏小（" + before.scale + " -> " + after.scale + "）");
      if (after.scaleText === before.scaleText) throw new Error("family: 捏合后 scale-value 没跟着变（仍是 " + after.scaleText + "）");
      if (Number(after.scaleText) !== after.sfbl) throw new Error("family: 手势结束没有一次性落盘 sfbl：scale-value=" + after.scaleText + " sfbl=" + after.sfbl);
      if (Math.abs(after.scale - expectScaleOfSfbl(after.sfbl)) > 0.01) throw new Error("family: 画布 scale 与 sfbl 映射不一致 scale=" + after.scale + " sfbl=" + after.sfbl + " 期望=" + expectScaleOfSfbl(after.sfbl));
      const pinchShot = await api.cleanShot("18-mobile-family-touch.png");
      api.log("family-pinch-shot mapScale=" + JSON.stringify(pinchShot.read.visible.mapScale) + " scaleValue=" + JSON.stringify(pinchShot.read.visible.scaleValue));
      if (Math.abs(Number(pinchShot.read.visible.mapScale) - expectScaleOfSfbl(after.sfbl)) > 0.01) throw new Error("family: 截图帧的画布 scale 与捏合结果不一致: " + pinchShot.read.visible.mapScale + " vs " + after.scale);

      // 平移单独一帧：只比 translate 分量，scale/scale-value/sfbl 必须原地不动（平移不落盘）。
      const panSpan = await api.emptySpan("family-map", 40);
      if (!panSpan) throw new Error("no empty span for drag");
      api.log(await api.dragAt(panSpan.x, panSpan.y, 30, -46, 6));
      await api.sleep(350);
      const panned = await map();
      api.log("family-after-pan " + JSON.stringify(panned));
      if (Math.abs(panned.scale - after.scale) > 0.001) throw new Error("family-pan: 平移不应改变缩放 scale=" + panned.scale + "（缩放帧为 " + after.scale + "）");
      if (panned.scaleText !== after.scaleText) throw new Error("family-pan: 平移不应改变 scale-value " + panned.scaleText);
      if (panned.sfbl !== after.sfbl) throw new Error("family-pan: 平移不应改变存档 sfbl " + panned.sfbl);
      if (panned.tx === after.tx && panned.ty === after.ty) throw new Error("family-pan: 拖动后画布没有平移（tx/ty 未变）");
      const panShot = await api.cleanShot("18c-mobile-family-pan.png");
      api.log("family-pan-shot mapScale=" + JSON.stringify(panShot.read.visible.mapScale) + " scaleValue=" + JSON.stringify(panShot.read.visible.scaleValue));

      // ===== A. reload 的「同图自证」修正 =====
      // 旧做法是 Page.reload().catch(function(){}) + 轮询某个元素在不在：reload 失败时元素本来就在，
      // 于是 18 与 18b 字节完全相同，两张一样的图谁也证明不了「刷新过」。
      // 新做法三条判据：bootId 变化 + navigationType=reload + 43 键存档逐键 diff 只允许时间戳差异。
      const snapA = await api.snapshotSave();
      api.log("18d-save-keys-before " + Object.keys(snapA).length);
      const reload1 = await api.reload("18d");
      for (let i = 0; i < 120; i++) {
        if (await api.hasTid("feature-cultivation.gongfa")) break;
        await api.sleep(150);
      }
      await api.sleep(900);
      const snapB = await api.snapshotSave();
      const diff = api.diffSave(snapA, snapB);
      api.log("18d-save-diff " + JSON.stringify({ keys: diff.keys, changed: diff.changed, timestampOnly: diff.timestampOnly, violations: diff.violations }));
      if (diff.keys !== 43) throw new Error("18d: localStorage 分键不是 43 个，实测 " + diff.keys);
      if (diff.violations.length) throw new Error("18d: reload 前后存档出现非时间戳差异（不允许）: " + JSON.stringify(diff.violations));
      const reloaded = await map();
      api.log("family-after-reload-18d " + JSON.stringify(reloaded) + " panBefore=" + JSON.stringify({ tx: panned.tx, ty: panned.ty }));
      if (reloaded.scaleText !== after.scaleText) throw new Error("18d: 刷新后 scale-value 变了 " + after.scaleText + " -> " + reloaded.scaleText);
      if (Math.abs(reloaded.scale - after.scale) > 0.001) throw new Error("18d: 刷新后画布 scale 变了 " + after.scale + " -> " + reloaded.scale);
      if (reloaded.sfbl !== after.sfbl) throw new Error("18d: 刷新后存档 sfbl 变了 " + after.sfbl + " -> " + reloaded.sfbl);
      if (reloaded.tx !== 16 || reloaded.ty !== 12) throw new Error("18d: 刷新后平移没有回落默认 (16,12)，实测 " + JSON.stringify({ tx: reloaded.tx, ty: reloaded.ty }));
      const s18d = await api.cleanShot("18d-reload-boot.png");
      const r18d = s18d.read;
      const boot18d = (r18d.visible && r18d.visible.boot) || null;
      api.log("18d-boot " + JSON.stringify({ before: reload1.before.id, after: reload1.after.id, frame: boot18d, ms: reload1.ms, nav: boot18d && boot18d.nav }));
      if (!boot18d || boot18d.id !== reload1.after.id) throw new Error("18d: 帧读数的 bootId 不是 reload 后的新 bootId: " + JSON.stringify(boot18d) + " vs " + reload1.after.id);
      if (boot18d.nav !== "reload") throw new Error("18d: navigationType 不是 reload: " + boot18d.nav);
      if (boot18d.id === reload1.before.id) throw new Error("18d: reload 前后 bootId 相同，reload 没有真正发生");

      // ===== A-18e 反向验证：只在内存里把缩放改成 60（绝不写存档）→ reload 必须回到存档值 =====
      // 先把存档改成 9（真实滑杆路径：input 事件 → onScaleChange → 写 shijiaInfo.sfbl），
      // 再绕过存档把画布 scale 顶到 0.8（60 档）。若 reload 只是「同一画面再截一次」，
      // 刷新后就会是 0.8；只有真的重新读档才会回到 9。
      api.log("18e-slider " + JSON.stringify(await api.eval("(() => { var el=document.querySelector('[data-testid=\\\"scale-slider\\\"]'); if(!el) return 'NO SLIDER'; var d=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value'); d.set.call(el,'9'); el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); return 'set 9'; })()")));
      await api.sleep(500);
      const savedTo9 = await map();
      api.log("18e-saved-9 " + JSON.stringify(savedTo9));
      if (savedTo9.sfbl !== 9) throw new Error("18e: 滑杆没有把存档 sfbl 写成 9，实测 " + savedTo9.sfbl);
      if (savedTo9.scaleText !== "9") throw new Error("18e: scale-value 不是 9，实测 " + savedTo9.scaleText);
      const forced = await api.eval("window.__p3ForceScaleLocal(60)");
      await api.sleep(400);
      const forcedRead = await map();
      api.log("18e-forced-local " + JSON.stringify(forced) + " read=" + JSON.stringify(forcedRead));
      if (Math.abs(forcedRead.scale - expectScaleOfSfbl(60)) > 0.01) throw new Error("18e: 内存强制 60 档没有生效（画布 scale=" + forcedRead.scale + "）");
      if (forcedRead.sfbl !== 9) throw new Error("18e: 强制内存缩放时把存档改了（sfbl=" + forcedRead.sfbl + "），负控前提不成立");
      const reload2 = await api.reload("18e");
      for (let i = 0; i < 120; i++) {
        if (await api.hasTid("feature-cultivation.gongfa")) break;
        await api.sleep(150);
      }
      await api.sleep(900);
      const backTo9 = await map();
      api.log("18e-after-reload " + JSON.stringify(backTo9) + " reloadBoot=" + reload2.before.id + "->" + reload2.after.id);
      if (backTo9.sfbl !== 9) throw new Error("18e: reload 后存档 sfbl 不是 9（" + backTo9.sfbl + "）");
      if (backTo9.scaleText !== "9") throw new Error("18e: reload 后 scale-value 不是 9（" + backTo9.scaleText + "）");
      if (Math.abs(backTo9.scale - 0.545) > 0.001) throw new Error("18e: reload 后画布 scale 不是 0.545（" + backTo9.scale + "）——内存强制值被带过了刷新");
      const s18e = await api.cleanShot("18e-reload-negctl.png");
      const r18e = s18e.read;
      const vis18e = r18e.visible || {};
      const sfbl18e = Number(r18e.save && r18e.save.shijiaInfo && r18e.save.shijiaInfo.sfbl);
      api.log("18e-triple " + JSON.stringify({ scaleValue: vis18e.scaleValue, mapScale: vis18e.mapScale, sfbl: sfbl18e, boot: vis18e.boot && vis18e.boot.id }));
      if (vis18e.scaleValue !== "9") throw new Error("18e: 帧读数 scale-value 不是 9（" + vis18e.scaleValue + "）");
      if (Math.abs(Number(vis18e.mapScale) - 0.545) > 0.001) throw new Error("18e: 帧读数 mapScale 不是 0.545（" + vis18e.mapScale + "）");
      if (sfbl18e !== 9) throw new Error("18e: 帧读数 save.shijiaInfo.sfbl 不是 9（" + sfbl18e + "）");
      if (!vis18e.boot || vis18e.boot.id !== reload2.after.id) throw new Error("18e: 帧 bootId 不是第二次 reload 后的新值");

      // ===== A-18f 平移复位：reload 前 tx/ty 非默认，reload 后回落 (16,12) =====
      // 先点「＋」把档位抬到 11（真实指针），使这一帧与 18d/18e 的图面可区分（9 档 vs 11 档）。
      const plusHit = await realPointerClick(api, '[data-testid="scale-plus"]', "18f-plus");
      api.log("18f-plus-hit " + JSON.stringify(plusHit));
      await api.sleep(450);
      const plusRead = await map();
      api.log("18f-after-plus " + JSON.stringify(plusRead));
      if (plusRead.sfbl !== 11) throw new Error("18f: 点「＋」后 sfbl 不是 11（" + plusRead.sfbl + "）");
      const panSpan2 = await api.emptySpan("family-map", 40);
      if (!panSpan2) throw new Error("18f: no empty span for drag");
      api.log(await api.dragAt(panSpan2.x, panSpan2.y, -34, 40, 6));
      await api.sleep(350);
      const panned2 = await map();
      api.log("18f-panned-before-reload " + JSON.stringify({ tx: panned2.tx, ty: panned2.ty, scale: panned2.scale, sfbl: panned2.sfbl }));
      if (panned2.tx === 16 && panned2.ty === 12) throw new Error("18f: reload 前平移没有生效，tx/ty 仍是默认 (16,12)");
      const reload3 = await api.reload("18f");
      for (let i = 0; i < 120; i++) {
        if (await api.hasTid("feature-cultivation.gongfa")) break;
        await api.sleep(150);
      }
      await api.sleep(900);
      const pannedReset = await map();
      api.log("18f-after-reload " + JSON.stringify(pannedReset) + " panBefore=" + JSON.stringify({ tx: panned2.tx, ty: panned2.ty }) + " boot=" + reload3.before.id + "->" + reload3.after.id);
      if (pannedReset.tx !== 16 || pannedReset.ty !== 12) throw new Error("18f: reload 后 tx/ty 没有回落默认 (16,12)，实测 " + JSON.stringify({ tx: pannedReset.tx, ty: pannedReset.ty }));
      if (pannedReset.scaleText !== "11" || pannedReset.sfbl !== 11) throw new Error("18f: reload 后缩放档位不是 11（scale-value=" + pannedReset.scaleText + " sfbl=" + pannedReset.sfbl + "）");
      const s18f = await api.cleanShot("18f-reload-pan-reset.png");
      const r18f = s18f.read;
      const vis18f = r18f.visible || {};
      api.log("18f-triple " + JSON.stringify({ scaleValue: vis18f.scaleValue, mapScale: vis18f.mapScale, sfbl: Number(r18f.save && r18f.save.shijiaInfo && r18f.save.shijiaInfo.sfbl), boot: vis18f.boot && vis18f.boot.id, nav: vis18f.boot && vis18f.boot.nav }));
      if (vis18f.scaleValue !== String(Number(r18f.save && r18f.save.shijiaInfo && r18f.save.shijiaInfo.sfbl))) throw new Error("18f: scale-value 与存档 sfbl 不一致");
      if (Math.round((Number(vis18f.mapScale) - 0.5) * 200) !== Number(r18f.save && r18f.save.shijiaInfo && r18f.save.shijiaInfo.sfbl)) throw new Error("18f: mapScale 与存档 sfbl 不一致");
      if (!vis18f.boot || vis18f.boot.id !== reload3.after.id || vis18f.boot.nav !== "reload") throw new Error("18f: 帧 bootId/nav 不是第三次 reload 后的新值");
    } },
  ],
});

// ===== B. 桌面滚轮与「减号」的运行期证据 =====
// 之前只有 FamilyMap 的组件/布局单测，没有「跑起来点一下」的证据。三帧一条链：
// 18g 落点在背景上且三值同为 100 档 → 18h 真派 mouseWheel 后三值同时变且互相一致 →
// 18i 真实指针点减号后 scale-value 与存档 sfbl 同步 −2（FamilyMap 的 step=2）。
scenarios.push({
  name: "desktop-zoom", url: PAGE + "app.html?case=main",
  viewport: { w: 1280, h: 800 },
  steps: [
    { waitFor: exprFeatureReady("cultivation.gongfa"), timeout: 25000 },
    { settle: 900 },
    { fn: async function (api) {
      // 三值必须互相一致：图面 scale-value === 存档 sfbl，画布 scale === 0.5 + sfbl/200。
      const triple = async function () {
        const r = await api.eval("(() => { var el=document.querySelector('[data-testid=\"family-canvas\"]'); var sv=document.querySelector('[data-testid=\"family-scale-toolbar\"] [data-testid=\"scale-value\"]'); var o=" + EXPR_SAVE + "; var t=el?getComputedStyle(el).transform:''; var m=t.match(/^matrix\\(([^)]+)\\)$/); var n=m?m[1].split(',').map(Number):[]; return JSON.stringify({ scaleValue: sv?sv.textContent.trim():'', mapScale: n.length===6?Math.round(n[0]*1000)/1000:null, tx: n.length===6?Math.round(n[4]*10)/10:null, ty: n.length===6?Math.round(n[5]*10)/10:null, sfbl:(o.shijiaInfo&&typeof o.shijiaInfo.sfbl==='number')?o.shijiaInfo.sfbl:null }); })()");
        return typeof r === "string" ? JSON.parse(r) : r;
      };
      const assertTriple = function (v, label) {
        if (v.scaleValue !== String(v.sfbl)) throw new Error(label + ": scale-value(" + v.scaleValue + ") !== 存档 sfbl(" + v.sfbl + ")");
        if (Math.round((Number(v.mapScale) - 0.5) * 200) !== Number(v.sfbl)) throw new Error(label + ": mapScale(" + v.mapScale + ") 与 sfbl(" + v.sfbl + ") 映射不一致");
      };
      const span = await api.emptySpan("family-map", 40);
      if (!span) throw new Error("desktop-zoom: 家谱画布上找不到落在背景的落点");
      // 落点必须在背景上：落在按钮/输入上时滚轮被控件吞掉，测的就不是地图缩放。
      const land = await api.eval("(() => { var el=document.elementFromPoint(" + Math.round(span.x) + "," + Math.round(span.y) + "); if(!el) return 'NONE'; return (el.tagName||'') + (el.closest('button')?' IN-BUTTON':'') + (el.closest('input')?' IN-INPUT':''); })()");
      api.log("18g-landing " + JSON.stringify({ x: Math.round(span.x), y: Math.round(span.y), hit: land }));
      if (/IN-BUTTON|IN-INPUT|NONE/.test(String(land))) throw new Error("desktop-zoom: 滚轮落点不在背景上: " + land);
      await api.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(span.x), y: Math.round(span.y), button: "none", buttons: 0 });
      await api.sleep(250);
      const b0 = await triple();
      api.log("18g-before " + JSON.stringify(b0));
      assertTriple(b0, "18g-before");
      const s18g = await api.cleanShot("18g-wheel-before.png");
      const v18g = s18g.read.visible;
      const sfbl18g = Number(s18g.read.save && s18g.read.save.shijiaInfo && s18g.read.save.shijiaInfo.sfbl);
      api.log("18g-frame " + JSON.stringify({ scaleValue: v18g.scaleValue, mapScale: v18g.mapScale, sfbl: sfbl18g }));
      if (v18g.scaleValue !== "100") throw new Error("18g: 落点帧 scale-value 不是 100（" + v18g.scaleValue + "）");
      if (Math.abs(Number(v18g.mapScale) - 1) > 0.001) throw new Error("18g: 落点帧 mapScale 不是 1.0（" + v18g.mapScale + "）");
      if (sfbl18g !== 100) throw new Error("18g: 落点帧存档 sfbl 不是 100（" + sfbl18g + "）");

      // 滚轮：真派一次 wheel（deltaY=200 → 拉远），等过提交定时器（≥600ms）再读。
      await api.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: Math.round(span.x), y: Math.round(span.y), deltaX: 0, deltaY: 200 });
      await api.sleep(900);
      const b1 = await triple();
      api.log("18h-after-wheel " + JSON.stringify(b1));
      if (b1.sfbl === b0.sfbl) throw new Error("18h: 滚轮没有改变存档 sfbl（仍 " + b1.sfbl + "）");
      if (b1.scaleValue === b0.scaleValue) throw new Error("18h: 滚轮没有改变图面 scale-value（仍 " + b1.scaleValue + "）");
      if (b1.mapScale === b0.mapScale) throw new Error("18h: 滚轮没有改变画布 scale（仍 " + b1.mapScale + "）");
      assertTriple(b1, "18h-after-wheel");
      const s18h = await api.cleanShot("18h-wheel-after.png");
      const v18h = s18h.read.visible;
      const sfbl18h = Number(s18h.read.save && s18h.read.save.shijiaInfo && s18h.read.save.shijiaInfo.sfbl);
      api.log("18h-frame " + JSON.stringify({ scaleValue: v18h.scaleValue, mapScale: v18h.mapScale, sfbl: sfbl18h }));
      assertTriple({ scaleValue: v18h.scaleValue, mapScale: v18h.mapScale, sfbl: sfbl18h }, "18h-frame");

      // 减号：真实指针点（hitTag 必须是 BUTTON），一次 −2。
      const hit = await realPointerClick(api, '[data-testid="scale-minus"]', "18i-minus");
      api.log("18i-minus-hit hitTag=" + (hit && hit.hit ? hit.hit.tag : "?") + " rect=" + JSON.stringify(hit && hit.rect));
      if (!hit || !hit.hit || hit.hit.tag !== "BUTTON") throw new Error("18i: 点减号的落点不是 BUTTON: " + JSON.stringify(hit));
      await api.sleep(500);
      const b2 = await triple();
      api.log("18i-minus-after " + JSON.stringify(b2) + " before=" + JSON.stringify(b1));
      if (b2.sfbl !== b1.sfbl - 2) throw new Error("18i: 存档 sfbl 不是点击前 −2（" + b1.sfbl + " -> " + b2.sfbl + "）");
      if (b2.scaleValue !== String(b2.sfbl)) throw new Error("18i: 图面 scale-value(" + b2.scaleValue + ") 与存档 sfbl(" + b2.sfbl + ") 不一致");
      assertTriple(b2, "18i-minus-after");
      const s18i = await api.cleanShot("18i-minus-after.png");
      const v18i = s18i.read.visible;
      const sfbl18i = Number(s18i.read.save && s18i.read.save.shijiaInfo && s18i.read.save.shijiaInfo.sfbl);
      api.log("18i-frame " + JSON.stringify({ scaleValue: v18i.scaleValue, mapScale: v18i.mapScale, sfbl: sfbl18i }));
      if (sfbl18i !== b1.sfbl - 2) throw new Error("18i: 帧存档 sfbl 不是点击前 −2（" + sfbl18i + "）");
      if (v18i.scaleValue !== String(sfbl18i)) throw new Error("18i: 帧 scale-value 与存档 sfbl 不一致");
      if (Math.round((Number(v18i.mapScale) - 0.5) * 200) !== sfbl18i) throw new Error("18i: 帧 mapScale 与存档 sfbl 不一致");
    } },
  ],
});

scenarios.push({
  name: "mobile-guide", url: PAGE + "app.html?case=guide",
  viewport: { w: 360, h: 800, touch: true },
  steps: [
    { waitFor: EXPR_GUIDE_READY, timeout: 25000 },
    { settle: 800 },
    { fn: async function (api) {
      api.log("guide1 " + JSON.stringify(await api.eval(EXPR_GUIDE_INFO)));
      api.log("fit " + JSON.stringify(await api.fitCheck("guide-text")));
      await api.shot("19-mobile-guide-step1.png");
    } },
    { fn: async function (api) {
      api.log(await api.tapTid("guide-next"));
      await api.sleep(700);
      api.log("guide2 " + JSON.stringify(await api.eval(EXPR_GUIDE_INFO)));
      await api.shot("19b-mobile-guide-step2.png");
    } },
  ],
});

scenarios.push({
  name: "mobile-battle", url: PAGE + "app.html?case=battle",
  viewport: { w: 360, h: 800, touch: true },
  steps: [
    { waitFor: exprWinReady("battle.zhandou"), timeout: 25000 },
    { settle: 700 },
    { fn: async function (api) {
      api.log(await api.tapText("开战"));
      await api.sleep(2600);
      api.log("fit " + JSON.stringify(await api.fitCheck("window-battle.zhandou")));
      if (await api.hasTid("battle-banner")) api.log("banner " + JSON.stringify(await api.fitCheck("battle-banner")));
      await api.stableShot("20b-mobile-battle.png");
    } },
  ],
});

scenarios.push({
  name: "desktop-short", url: PAGE + "app.html?case=main",
  viewport: { w: 1280, h: 620 },
  steps: [
    { waitFor: exprFeatureReady("cultivation.gongfa"), timeout: 25000 },
    { settle: 800 },
    { fn: async function (api) {
      api.log("fit " + JSON.stringify(await api.fitCheck("family-map")));
      await api.shot("13b-main-1280x620.png");
    } },
    { fn: async function (api) {
      api.log("open " + (await api.clickTid("feature-economy.estate")));
      for (let i = 0; i < 50 && !(await api.hasTid("window-economy.estate")); i++) await api.sleep(150);
      await api.sleep(400);
      api.log("fit " + JSON.stringify(await api.fitCheck("window-economy.estate")));
      await api.shot("13c-estate-1280x620.png");
    } },
  ],
});

// ---- 组2：真实缘分事件窗（真实 handler 产包 → 真实总线 → 真实窗）+ 真实婚礼结算 + 刷新保持 ----
scenarios.push({ name: "guide2-real", url: PAGE + "app.html?case=guide2-real", steps: [
  { waitFor: exprWinReady("events.popup"), timeout: 30000 },
  { waitFor: EXPR_GUIDE_READY, timeout: 15000 },
  { settle: 700 },
  { shot: "32-real-guide2-step1.png" },
  { fn: async function (api) {
    // 第1步目标 event-marriage-choice 就在事件窗内（窗本身是它的祖先），遮挡核对必须给「可见」→ 圈选态。
    await assertGuide(api, "g2-step1", { mode: "ring", target: "event-marriage-choice" });
    await assertEventOptions(api, "g2-step1", true);
  } },
  // 第1步目标就是事件选项：按真实包 correct 点相遇正确项 → 切到婚礼档位窗
  { eval: "(() => { var i=(window.__p3LastEvent && window.__p3LastEvent.correct)||1; var p=document.querySelector('[data-testid=\"event-popup\"]'); if(!p) return 'NO POPUP'; var all=[].slice.call(p.querySelectorAll('button')).filter(function(b){return !b.disabled;}); var opts=all.filter(function(b){var t=(b.textContent||'').trim(); return t!=='关闭' && t!=='×' && !/跳过本组|下一步/.test(t);}); var pick=opts[i-1]||opts[0]; if(!pick) return 'NO OPT'; pick.click(); return 'meet:'+(pick.textContent||'').slice(0,14); })()" },
  { settle: 900 },
  { eval: EXPR_NEXT },
  { settle: 700 },
  { shot: "32b-real-guide2-step2.png" },
  { fn: async function (api) {
    // 第2步目标「大宴宾朋」在事件窗内 → 可见 → 圈选态；同时校验长文案选项的版面（本轮第二处产品改动）。
    const st = await assertGuide(api, "g2-step2", { mode: "ring", target: "marriage-hold" });
    if (!/第 2 \/ 3 步/.test(String(st.guide.progress))) throw new Error("g2-step2: 气泡进度不是「第 2 / 3 步」: " + JSON.stringify(st.guide.progress));
    await assertEventOptions(api, "g2-step2", true);
  } },
  // 免单前读数：引导期应只剩盛大档一个选项（原文 yindao2<=2 隐藏 btn_1/btn_2）
  { eval: "(() => { var o=" + EXPR_SAVE + "; window.__p3Gold0=o.base.gold; window.__p3Dia0=o.base.diamond; var p=document.querySelector('[data-testid=\"event-popup\"]'); var opts=[].slice.call((p||document).querySelectorAll('button')).filter(function(b){var t=(b.textContent||'').trim(); return t!=='关闭' && t!=='×' && !/跳过本组|下一步/.test(t);}); return JSON.stringify({goldBefore:window.__p3Gold0, diaBefore:window.__p3Dia0, wedOptions:opts.map(function(b){return (b.textContent||'').trim().slice(0,28);})}); })()" },
  // 第2步目标：真实点盛大档 → 引导期 0 仙晶结算落盘（配偶入籍）。
  // 锚点已下移到「大宴宾朋」按钮本身，真实指针点它；产品会经 guideAction 自动推进到第 3 步。
  { fn: async function (api) {
    const clicked = await realPointerClick(api, '[data-guide-id="marriage-hold"]', "g2-wedding");
    if (String(clicked.text).indexOf("大宴宾朋") < 0) throw new Error("g2-wedding: 点到的不是「大宴宾朋」: " + JSON.stringify(clicked.text));
    await api.sleep(1000);
  } },
  { eval: "(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({goldBefore:window.__p3Gold0, goldAfter:o.base.gold, diaBefore:window.__p3Dia0, diaAfter:o.base.diamond, charged:window.__p3Gold0-o.base.gold, diaCharged:window.__p3Dia0-o.base.diamond, y2:o.yindao.yindao2}); })()" },
  { fn: async function (api) {
    // 第 3 步就是「婚礼完成，关闭窗口继续」：产品在点完「大宴宾朋」后自动推进到第 3 步，
    // 所以这里不再点气泡「下一步」（旧脚本多点一次会把进度顶到 99、气泡消失）。
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y2:o.yindao.yindao2}); })()"));
    api.log("g2-step3-auto guide=" + JSON.stringify(guide) + " y2=" + save.y2);
    const res = await api.cleanShot("32c-real-guide2-step3.png");
    api.log("g2-step3-toast=" + JSON.stringify(res.toastText));
    if (!guide || !guide.active) throw new Error("g2-step3: 引导层没在第 3 步展示: " + JSON.stringify(guide));
    if (guide.group !== "2") throw new Error("g2-step3: 第3步不在组2: " + JSON.stringify(guide));
    if (!/第 3 \/ 3 步/.test(String(guide.progress))) throw new Error("g2-step3: 气泡进度不是「第 3 / 3 步」: " + JSON.stringify(guide.progress));
    if (guide.target !== "marriage-close") throw new Error("g2-step3: 第 3 步圈选目标不是关闭按钮（marriage-close）: " + guide.target);
    if (save.y2 !== 3) throw new Error("g2-step3: 点完婚礼后 yindao2 没有自动到 3: " + save.y2);
    // 第3步目标是窗内关闭钮 → 可见 → 圈选态（ring=true 且 masks=4，不许退化成整屏遮罩）。
    await assertGuide(api, "g2-step3", { mode: "ring", target: "marriage-close" });
    // 结果态的选项可能已收起：required=false，只记录不抛错。
    await assertEventOptions(api, "g2-step3", false);
  } },
  { fn: async function (api) {
    // 真实玩家路径：气泡让关窗，玩家就直接点窗内「关闭」（真实指针点击，走壳层 closeInstance），不再点「下一步」。
    const yBefore = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y2:o.yindao.yindao2}); })()")).y2;
    const clicked = await realPointerClick(api, '[data-guide-id="marriage-close"]', "g2-close");
    if (String(clicked.text) !== "关闭") throw new Error("g2-done: 点到的不是窗内「关闭」按钮: " + JSON.stringify(clicked.text));
    if (!clicked.hit || clicked.hit.tag !== "BUTTON") throw new Error("g2-done: 关窗命中的不是 BUTTON: " + JSON.stringify(clicked));
    await api.sleep(800);
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y2:o.yindao.yindao2}); })()"));
    api.log("g2-done 关窗前 y2=" + yBefore + " 关窗后 y2=" + save.y2 + "（99=完成，一次关窗收口）guide=" + JSON.stringify(guide) + " hitTag=" + (clicked.hit ? clicked.hit.tag : "none"));
    if (guide && guide.active) throw new Error("guide2: 真实关窗后引导层仍在（关窗推进没生效）: " + JSON.stringify(guide));
    if (save.y2 !== 99) throw new Error("guide2: 真实关窗后 yindao2 不是 99（关窗推进没生效）: " + save.y2);
    const gone = await api.eval("(() => !document.querySelector('[data-testid=\"event-popup\"]'))()");
    if (gone !== true) throw new Error("guide2: 婚礼事件窗没关掉");
    const res = await api.cleanShot("32d-real-guide2-done.png");
    api.log("g2-done-toast=" + JSON.stringify(res.toastText));
  } },
  { eval: "(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y2:o.yindao.yindao2, spouses:Object.keys(o.roleInfo1.objs).filter(function(k){return (o.roleInfo1.objs[k].peiou||0)>0;}).length, members:Object.keys(o.roleInfo1.objs).length}); })()" },
  { fn: async function (api) {
    // ---- 32f：组2 收口（y2=99）后进入下一组（组3）----
    // 关窗后控件栈为空，组3 的激活条件 guideWindowReady(3)=宝物窗打开 不满足，所以先把「关窗后会不会
    // 自动显示组3」这个事实如实记下来（direct 读数），再用真实玩家路径点功能栏宝物入口把组3 激活。
    const direct = await api.eval(EXPR_GUIDE_INFO);
    const before = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y2:o.yindao.yindao2, y3:o.yindao.yindao3}); })()"));
    api.log("g2f-direct-after-close guide=" + JSON.stringify(direct) + " save=" + JSON.stringify(before));
    const clicked = await realPointerClick(api, '[data-guide-id="feature-baowu"]', "g2f-open-baowu");
    api.log("g2f-open-baowu " + JSON.stringify({ text: clicked.text, hitTag: clicked.hit && clicked.hit.tag }));
    for (let i = 0; i < 60 && !(await api.hasTid("window-baowu.baowu")); i++) await api.sleep(150);
    if (!(await api.hasTid("window-baowu.baowu"))) throw new Error("g2f: 点功能栏宝物入口没打开宝物窗");
    for (let i = 0; i < 60 && !(await api.hasTid("guide-layer")); i++) await api.sleep(150);
    await api.sleep(600);
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y2:o.yindao.yindao2, y3:o.yindao.yindao3}); })()"));
    api.log("g2f guide=" + JSON.stringify(guide) + " save=" + JSON.stringify(save));
    if (!guide || !guide.active) throw new Error("g2f: 组2 收口后组3 没有激活（引导层不在）: " + JSON.stringify(guide));
    if (guide.group !== "3") throw new Error("g2f: 收口后进入的不是组3: " + JSON.stringify(guide));
    if (guide.step !== "1") throw new Error("g2f: 组3 不是停在第1步: " + guide.step);
    if (guide.target !== "feature-baowu") throw new Error("g2f: 组3 第1步圈选目标不是 feature-baowu: " + guide.target);
    if (save.y2 !== 99) throw new Error("g2f: 组2 没有收口（yindao2=" + save.y2 + "）");
    if (save.y3 !== 1) throw new Error("g2f: 组3 进度没有置 1（yindao3=" + save.y3 + "）");
    // 组3 第1步的 target=feature-baowu 挂在底部功能栏，而宝物窗已经打开、正好把功能栏那块盖住：
    // 产品侧加了遮挡检测后 measureGuideTarget 返回 null → 退化成居中气泡 + 整屏遮罩（ring=false, masks=1）。
    await assertGuide(api, "g2f", { mode: "degraded", target: "feature-baowu" });
    await api.cleanShot("32f-g2-closed-next-group.png");
  } },
  { reload: true },
  { waitFor: exprFeatureReady("cultivation.gongfa"), timeout: 25000 },
  { settle: 1000 },
  { shot: "32e-real-guide2-after-reload.png" },
  { eval: "(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y2:o.yindao.yindao2, guide:!!document.querySelector('[data-testid=\"guide-layer\"]'), members:Object.keys(o.roleInfo1.objs).length}); })()" },
]});

// ---- 组3：真实宝物窗触发 → 一键分配 → 真实关窗一次连推两步到 99 → 刷新保持 ----
// BaowuWindow 的「关闭」已挂 guideId="baowu-assign-close"，第 3 步不再退化成「居中气泡 + 整屏遮罩」，
// 故本场景改回真实玩家路径：真实指针点窗内「关闭」→ 壳层 closeInstance → advanceGuideOnWindowClose
// 一次把 3→4（-close 步）再 →99（第 4 步 target=null 收尾）连推两步。
const G3_CLOSE = '[data-guide-id="baowu-assign-close"]';
/** 复刻 measureGuideTarget：锚点存在且矩形非零才返回矩形（引导层据此决定圈选还是整屏遮罩）。 */
const EXPR_MEASURE_G3_CLOSE = "(() => { var el=document.querySelector('[data-guide-id=\"baowu-assign-close\"]'); if(!el) return null; var r=el.getBoundingClientRect(); if(!(r.width>0)||!(r.height>0)) return null; return {left:Math.round(r.left),top:Math.round(r.top),width:Math.round(r.width),height:Math.round(r.height),tag:el.tagName,text:(el.textContent||'').trim().slice(0,8)}; })()";

scenarios.push({ name: "guide3-real", url: PAGE + "app.html?case=guide3-real", steps: [
  ...openFeature("baowu.baowu"),
  { waitFor: EXPR_GUIDE_READY, timeout: 15000 },
  { settle: 600 },
  { fn: async function (api) {
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y3:o.yindao.yindao3}); })()"));
    api.log("g3-step1 guide=" + JSON.stringify(guide) + " y3=" + save.y3);
    if (!guide || !guide.active) throw new Error("g3-step1: 引导层没在第 1 步展示: " + JSON.stringify(guide));
    if (guide.group !== "3" || guide.step !== "1") throw new Error("g3-step1: 引导不在组3 第1步: " + JSON.stringify(guide));
    if (guide.target !== "feature-baowu") throw new Error("g3-step1: 第1步圈选目标不是功能栏宝物入口（feature-baowu）: " + guide.target);
    if (save.y3 !== 1) throw new Error("g3-step1: yindao3 不是 1: " + save.y3);
    // 第1步 target=feature-baowu 在底部功能栏上，宝物窗已打开并盖住该处 → 遮挡检测生效，退化为居中气泡。
    await assertGuide(api, "g3-step1", { mode: "degraded", target: "feature-baowu" });
    await api.cleanShot("33-real-guide3-step1.png");
  } },
  { fn: async function (api) {
    // 第1步是功能栏入口（非关闭类），真实指针点气泡「下一步」落到第2步。
    const clicked = await realPointerClick(api, '[data-testid="guide-next"]', "g3-next-step2");
    if (String(clicked.text).indexOf("下一步") < 0) throw new Error("g3-step2: 点到的不是气泡「下一步」: " + JSON.stringify(clicked.text));
    await api.sleep(700);
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y3:o.yindao.yindao3}); })()"));
    api.log("g3-step2 guide=" + JSON.stringify(guide) + " y3=" + save.y3);
    if (!guide || !guide.active) throw new Error("g3-step2: 点「下一步」后引导层消失了: " + JSON.stringify(guide));
    if (!/第 2 \/ 4 步/.test(String(guide.progress))) throw new Error("g3-step2: 气泡进度不是「第 2 / 4 步」: " + JSON.stringify(guide.progress));
    if (guide.target !== "baowu-auto-assign") throw new Error("g3-step2: 第2步圈选目标不是一键分配（baowu-auto-assign）: " + guide.target);
    if (save.y3 !== 2) throw new Error("g3-step2: yindao3 不是 2: " + save.y3);
    await api.cleanShot("33b-real-guide3-step2.png");
  } },
  { fn: async function (api) {
    // 第2步动作：真实指针点「一键分配」。产品已接线 guideAction → 动作完成会自动推进到第 3 步，
    // 所以不再靠气泡「下一步」跨到第3步（旧脚本连点「下一步」，在已推进的进度上会多点一步）。
    const before = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; var rows=Object.values(o.baowuInfo.objs||{}); return JSON.stringify({y3:o.yindao.yindao3, rows:rows.map(function(r){return {id:r.id,num:r.num,owned:(r.roleid||[]).length};})}); })()"));
    if (before.y3 !== 2) throw new Error("g3-auto-assign: 点「一键分配」前进度不是 2: " + before.y3);
    const clicked = await realPointerClick(api, '[data-guide-id="baowu-auto-assign"]', "g3-auto-assign");
    if (String(clicked.text).indexOf("一键分配") < 0) throw new Error("g3-auto-assign: 点到的不是「一键分配」: " + JSON.stringify(clicked.text));
    if (!clicked.hit || clicked.hit.tag !== "BUTTON") throw new Error("g3-auto-assign: 命中的不是 BUTTON: " + JSON.stringify(clicked));
    await api.sleep(900);
    const after = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; var rows=Object.values(o.baowuInfo.objs||{}); return JSON.stringify({y3:o.yindao.yindao3, rows:rows.map(function(r){return {id:r.id,num:r.num,owned:(r.roleid||[]).length};})}); })()"));
    const sumOwned = function (s) { return (s.rows || []).reduce(function (n, r) { return n + Number(r.owned || 0); }, 0); };
    api.log("g3-auto-assign before=" + JSON.stringify(before) + " after=" + JSON.stringify(after) + " owned " + sumOwned(before) + "->" + sumOwned(after));
    if (!(sumOwned(after) > sumOwned(before))) throw new Error("g3-auto-assign: 一键分配后没有任何宝物分配到成员: " + JSON.stringify(after));
    // 关键：动作步自己把进度推到 3（旧行为是「动作不推进、靠下一步」，已修）。
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const measured = await api.eval(EXPR_MEASURE_G3_CLOSE);
    const probe = await pointerProbe(api, G3_CLOSE);
    api.log("g3-step3-auto guide=" + JSON.stringify(guide) + " y3=" + after.y3 + " measure=" + JSON.stringify(measured) + " hit=" + JSON.stringify(probe.hit));
    if (after.y3 !== 3) throw new Error("g3-step3: 点完「一键分配」后 yindao3 没有自动到 3: " + after.y3);
    if (!guide || !guide.active) throw new Error("g3-step3: 自动推进后引导层消失了: " + JSON.stringify(guide));
    if (guide.group !== "3" || guide.step !== "3") throw new Error("g3-step3: 引导不在组3 第3步: " + JSON.stringify(guide));
    if (!/第 3 \/ 4 步/.test(String(guide.progress))) throw new Error("g3-step3: 气泡进度不是「第 3 / 4 步」: " + JSON.stringify(guide.progress));
    if (guide.target !== "baowu-assign-close") throw new Error("g3-step3: 第3步圈选目标不是 baowu-assign-close: " + guide.target);
    // 四条前置断言：锚点在、圈选环在、不是整屏遮罩、命中元素是没被拦住的 BUTTON。
    if (!measured) throw new Error("g3-step3: measureGuideTarget 为空——[data-guide-id=baowu-assign-close] 查不到或矩形为 0，第3步会退化成整屏遮罩");
    if (measured.tag !== "BUTTON") throw new Error("g3-step3: 关闭锚点不是 BUTTON: " + JSON.stringify(measured));
    // 关闭钮在宝物窗内 → 目标可见 → 必须仍是圈选态（ring=true 且 masks=4，不是退化态）。
    await assertGuide(api, "g3-step3", { mode: "ring", target: "baowu-assign-close" });
    if (!probe.hit) throw new Error("g3-step3: 关闭钮被遮挡，玩家点不到: " + JSON.stringify(probe));
    if (probe.hit.tag !== "BUTTON") throw new Error("g3-step3: 命中关闭钮的元素不是 BUTTON: " + JSON.stringify(probe.hit));
    if (probe.atCenter.tag !== "BUTTON") throw new Error("g3-step3: 关闭钮矩形中心处不是 BUTTON（被遮罩/气泡挡住）: " + JSON.stringify(probe.atCenter));
    const res = await api.cleanShot("33c-real-guide3-step3.png");
    api.log("g3-step3-toast=" + JSON.stringify(res.toastText));
  } },
  { fn: async function (api) {
    // 第3步真实关窗：关窗前把四项证据再读一遍，然后真实指针点圈选到的「关闭」。
    const yBefore = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y3:o.yindao.yindao3}); })()")).y3;
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const measured = await api.eval(EXPR_MEASURE_G3_CLOSE);
    const probe = await pointerProbe(api, G3_CLOSE);
    api.log("g3-close-before 关窗前 y3=" + yBefore + " guide=" + JSON.stringify(guide) + " measure=" + JSON.stringify(measured) + " hit=" + JSON.stringify(probe.hit));
    if (yBefore !== 3) throw new Error("g3-close: 关窗前进度不是 3: " + yBefore);
    if (!measured) throw new Error("g3-close: measureGuideTarget 为空（锚点缺失或尺寸为 0）");
    // 关窗前同样的圈选态断言：窗内关闭钮可见 → ring=true 且 masks=4。
    await assertGuide(api, "g3-close-before", { mode: "ring", target: "baowu-assign-close" });
    if (!probe.hit || probe.hit.tag !== "BUTTON") throw new Error("g3-close: 关闭钮被遮挡或命中元素不是 BUTTON: " + JSON.stringify(probe));
    const clicked = await realPointerClick(api, G3_CLOSE, "g3-close");
    if (String(clicked.text) !== "关闭") throw new Error("g3-closed: 点到的不是宝物窗「关闭」按钮: " + JSON.stringify(clicked.text));
    await api.sleep(900);
    const guideAfter = await api.eval(EXPR_GUIDE_INFO);
    const yAfter = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y3:o.yindao.yindao3}); })()")).y3;
    const gone = await api.eval("(() => !document.querySelector('[data-testid=\"window-baowu.baowu\"]'))()");
    // 「关窗即推进」单测级读数：一次关窗把第3步（-close）与第4步（target=null 收尾）一起收掉。
    api.log("g3-close-after 关窗前 y3=" + yBefore + " 关窗后 y3=" + yAfter + "（3→99 收口，等价连推第3、第4 两步）guide=" + JSON.stringify(guideAfter) + " windowGone=" + gone);
    if (guideAfter && guideAfter.active) throw new Error("guide3: 真实关窗后引导层仍在（关窗推进没生效）: " + JSON.stringify(guideAfter));
    if (yAfter !== 99) throw new Error("guide3: 真实关窗后 yindao3 不是 99（关窗推进没生效）: " + yAfter);
    if (gone !== true) throw new Error("guide3: 宝物窗没关掉");
    const res = await api.cleanShot("33d-real-guide3-closed.png");
    api.log("g3-closed-toast=" + JSON.stringify(res.toastText));
  } },
  { fn: async function (api) {
    // ---- 组3 收口 → 组4 起点（只留读数，不再单独出帧：W11 遗留的 33g 与 34-real 同图已按方案乙删除）----
    // 组4 的激活受它的真实入口窗门控（guideWindowReady(4)：events.popup + type=3），
    // 所以「关窗后进入下一组」必须在该组的真实入口出现时才成立：这里用页面的真实事件 handler
    // 再投一次孕育事件（同一事件总线，不写存档），组4 随即激活到第 1 步。
    // 为什么删帧：产品渲染是确定性的，组4 第1步的画面（事件窗 + 第1步气泡 + 圈选在 linggen-strengthen）
    // 与 34-real-guide4-step1.png 逐字节相同，单独留一帧不增加任何图面信息；
    // 而能改变图面的改法都不成立（1280 下功能栏已折行、横滚会裁掉首按钮而违反「按钮不裁切」；
    // 34-real 的页面并没有宝物窗，无处做「有无宝物窗」对比）。故接续改由「33d 关窗后 + 34 组4 起点」
    // 两帧 + 本条 y 值链读数证明，读数仍对组4 激活做全量断言。
    const before = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y3:o.yindao.yindao3, y4:o.yindao.yindao4}); })()"));
    api.log("g3g-before-emit " + JSON.stringify(before));
    const emit = await api.eval("(() => typeof window.__p3EmitBirth === 'function' ? window.__p3EmitBirth() : 'NO HOOK')()");
    api.log("g3g-emit " + JSON.stringify(emit));
    if (String(emit) === "NO HOOK") throw new Error("g3g: 页面没有 __p3EmitBirth（EMIT_HOOK_CASES 未含 guide3-real）");
    for (let i = 0; i < 80 && !(await api.hasTid("event-popup")); i++) await api.sleep(150);
    if (!(await api.hasTid("event-popup"))) throw new Error("g3g: 孕育事件窗没有打开: " + JSON.stringify(emit));
    for (let i = 0; i < 60 && !(await api.hasTid("guide-layer")); i++) await api.sleep(150);
    await api.sleep(500);
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y2:o.yindao.yindao2, y3:o.yindao.yindao3, y4:o.yindao.yindao4}); })()"));
    api.log("g3g guide=" + JSON.stringify(guide) + " save=" + JSON.stringify(save));
    if (!guide || !guide.active) throw new Error("g3g: 组3 收口后组4 没有激活（引导层不在）: " + JSON.stringify(guide));
    if (guide.group !== "4") throw new Error("g3g: 关窗后进入的不是组4: " + JSON.stringify(guide));
    if (guide.step !== "1") throw new Error("g3g: 组4 不是停在第1步: " + guide.step);
    if (guide.target !== "linggen-strengthen") throw new Error("g3g: 组4 第1步圈选目标不是 linggen-strengthen: " + guide.target);
    if (save.y3 !== 99) throw new Error("g3g: 组3 没有收口（yindao3=" + save.y3 + "）");
    if (save.y4 !== 1) throw new Error("g3g: 组4 进度没有置 1（yindao4=" + save.y4 + "）");
    // 组4 第1步目标 linggen-strengthen 在事件窗内 → 可见 → 圈选态（与 34-real 同态）。
    await assertGuide(api, "g3g", { mode: "ring", target: "linggen-strengthen" });
    // y 值链：组3 关窗收口 y3=3→99 与组4 起点 y4=0→1 发生在同一次页面加载（bootId 不变）。
    api.log("g3g-y-chain 33d 关窗后 y3=99 → 本次加载内组4 激活 y4=" + save.y4 + "（y2=" + save.y2 + "/y3=" + save.y3 + "/y4=" + save.y4 + "，bootId=" + (await api.bootId()) + "，未 reload）；组4 起点的图面由 34-real-guide4-step1.png 承担，本场景不再重复出帧");
  } },
  { fn: async function (api) {
    // 33f：刷新后「组3 已收口」保持；同时用 bootId 证明这一次是**新的页面加载**（旧 33d/33f 同图，无独立证据）。
    const bootBefore = await api.bootId();
    const reload = await api.reload("33f");
    for (let i = 0; i < 120; i++) {
      if (await api.hasTid("feature-cultivation.gongfa")) break;
      await api.sleep(150);
    }
    await api.sleep(800);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y3:o.yindao.yindao3, guide:!!document.querySelector('[data-testid=\"guide-layer\"]')}); })()"));
    const res = await api.cleanShot("33f-real-guide3-after-reload.png");
    const bootAfter = (res.read.visible && res.read.visible.boot) || {};
    api.log("g3-after-reload " + JSON.stringify(save) + " boot " + String(bootBefore).slice(0, 8) + "->" + String(bootAfter.id).slice(0, 8) + " nav=" + bootAfter.nav + " ms=" + reload.ms);
    if (save.y3 !== 99) throw new Error("g3-after-reload: 刷新后 yindao3 不是 99: " + save.y3);
    if (save.guide) throw new Error("g3-after-reload: 刷新后引导层又出现了（组3 已收 99）");
    if (!bootAfter.id || bootAfter.id === bootBefore) throw new Error("g3-after-reload: bootId 没有变化，33f 不是刷新后的新加载: " + bootBefore + " -> " + bootAfter.id);
    if (bootAfter.nav !== "reload") throw new Error("g3-after-reload: navigationType 不是 reload: " + bootAfter.nav);
  } },
]});

// ---- 组4：真实孕育事件窗（真实 handler 产包）→ 第1步遮罩+圈选 → 完成 ----
scenarios.push({ name: "guide4-real", url: PAGE + "app.html?case=guide4-real", steps: [
  { waitFor: exprWinReady("events.popup"), timeout: 30000 },
  { waitFor: EXPR_GUIDE_READY, timeout: 15000 },
  { settle: 700 },
  { fn: async function (api) {
    // 组4 起点的存档读数：与 guide3-real 的 g3g-y-chain 是同一条接续链的两端（那边 y3=99 → 这边 y4=1）。
    // 本场景是独立加载，组3 进度按真实入口场景种成 0（seed.ts REAL_GUIDE_CASES），组4 靠真实事件窗激活到 1。
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y3:o.yindao.yindao3, y4:o.yindao.yindao4, guide:!!document.querySelector('[data-testid=\"guide-layer\"]')}); })()"));
    api.log("g4r-step1-save " + JSON.stringify(save) + " boot=" + (await api.bootId()));
    if (!save.guide) throw new Error("g4r-step1: 组4 起点引导层不在: " + JSON.stringify(save));
    if (save.y3 !== 0) throw new Error("g4r-step1: 组4 起点 yindao3 应为 0（独立加载，组3 未参与）: " + save.y3);
    if (save.y4 !== 1) throw new Error("g4r-step1: 组4 起点 yindao4 不是 1: " + save.y4);
  } },
  { shot: "34-real-guide4-step1.png" },
  { fn: async function (api) {
    // 第1步目标 linggen-strengthen 是事件窗内的选项按钮 → 可见 → 圈选态；
    // 同时校验「祈求更好的根基」这条长文案选项的版面（不压上下边框）。
    await assertGuide(api, "g4r-step1", { mode: "ring", target: "linggen-strengthen" });
    await assertEventOptions(api, "g4r-step1", true);
  } },
  { eval: "(() => { var o=" + EXPR_SAVE + "; window.__p3Sy0=o.base.shenyuan; window.__p3Tn0=((document.querySelector('[data-testid=\"event-popup\"]')||{}).innerText||'').match(/天资 (\\d+)~(\\d+)/); var p=document.querySelector('[data-testid=\"event-popup\"]'); var rb=[].slice.call((p||document).querySelectorAll('button')).filter(function(b){return (b.textContent||'').indexOf('祈求更好的根基')>=0;})[0]; return JSON.stringify({syBefore:window.__p3Sy0, tianzBefore:window.__p3Tn0?window.__p3Tn0[1]+'~'+window.__p3Tn0[2]:'', refreshLabel:rb?(rb.textContent||'').trim().slice(0,40):'', refreshDisabled:rb?!!rb.disabled:null}); })()" },
  { fn: async function (api) {
    // 第1步动作：真实指针点「祈求更好的根基」（锚点已下移到该选项按钮本身）。
    const clicked = await realPointerClick(api, '[data-guide-id="linggen-strengthen"]', "g4r-strengthen");
    if (String(clicked.text).indexOf("祈求更好的根基") < 0) throw new Error("g4r-strengthen: 点到的不是「祈求更好的根基」: " + JSON.stringify(clicked.text));
    await api.sleep(1000);
  } },
  { eval: "(() => { var o=" + EXPR_SAVE + "; var p=document.querySelector('[data-testid=\"event-popup\"]'); var t=(p?p.innerText:'').match(/天资 (\\d+)~(\\d+)/); return JSON.stringify({syBefore:window.__p3Sy0, syAfter:o.base.shenyuan, charged:window.__p3Sy0-o.base.shenyuan, tianzBefore:(window.__p3Tn0?window.__p3Tn0[1]+'~'+window.__p3Tn0[2]:''), tianzAfter:t?t[1]+'~'+t[2]:'', hasRefresh:!!(p&&p.innerText.indexOf('祈求更好的根基')>=0), y4:o.yindao.yindao4}); })()" },
  { fn: async function (api) {
    // 第1步动作完成后产品会自动推进到第2步（guideAction 接线），故这里不再点气泡「下一步」。
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y4:o.yindao.yindao4, shenyuan:o.base.shenyuan}); })()"));
    const probe = await pointerProbe(api, '[data-guide-id="linggen-close"]');
    api.log("g4r-step2-auto guide=" + JSON.stringify(guide) + " save=" + JSON.stringify(save) + " closeHit=" + JSON.stringify(probe.hit));
    if (!guide || !guide.active) throw new Error("guide4: 点完「祈求更好的根基」后引导层消失了");
    if (guide.group !== "4") throw new Error("guide4: 第2步不在组4: " + JSON.stringify(guide));
    if (!/第 2 \/ 2 步/.test(String(guide.progress))) throw new Error("guide4: 气泡进度不是「第 2 / 2 步」: " + JSON.stringify(guide.progress));
    if (guide.target !== "linggen-close") throw new Error("guide4: 第 2 步圈选目标不是关闭按钮（linggen-close）: " + guide.target);
    if (save.y4 !== 2) throw new Error("guide4: 动作步完成后 yindao4 没有自动到 2: " + save.y4);
    // 第2步目标是窗内关闭钮 → 可见 → 圈选态（ring=true 且 masks=4）。
    await assertGuide(api, "g4r-step2", { mode: "ring", target: "linggen-close" });
    if (!probe.hit || probe.hit.tag !== "BUTTON") throw new Error("guide4: 第2步关闭钮被遮挡或命中不是 BUTTON: " + JSON.stringify(probe));
    await api.cleanShot("34b-real-guide4-step2.png");
    await assertEventOptions(api, "g4r-step2", false);
  } },
  { fn: async function (api) {
    // 真实玩家路径：第 2 步圈的是窗内「关闭」，玩家直接关窗（走壳层 closeInstance 的关窗推进）。
    const yBefore = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y4:o.yindao.yindao4}); })()")).y4;
    const clicked = await realPointerClick(api, '[data-guide-id="linggen-close"]', "g4r-close");
    if (String(clicked.text) !== "关闭") throw new Error("g4-done: 点到的不是窗内「关闭」按钮: " + JSON.stringify(clicked.text));
    if (!clicked.hit || clicked.hit.tag !== "BUTTON") throw new Error("g4-done: 关窗命中的不是 BUTTON: " + JSON.stringify(clicked));
    await api.sleep(700);
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y4:o.yindao.yindao4}); })()"));
    api.log("g4r-done 关窗前 y4=" + yBefore + " 关窗后 y4=" + save.y4 + "（99=完成，一次关窗收口）guide=" + JSON.stringify(guide) + " hitTag=" + (clicked.hit ? clicked.hit.tag : "none"));
    if (guide && guide.active) throw new Error("guide4: 真实关窗后引导层仍在（关窗推进没生效）: " + JSON.stringify(guide));
    if (save.y4 !== 99) throw new Error("guide4: 真实关窗后组 4 进度不是 99（关窗推进没生效）: " + save.y4);
    const gone = await api.eval("(() => !document.querySelector('[data-testid=\"event-popup\"]'))()");
    if (gone !== true) throw new Error("guide4: 事件窗没关掉");
    // 原 34c-real-guide4-done.png 与组3 的 33d 同图（都是「关窗后的主界面」），无独立信息量，
    // 故删掉该帧：组4 关窗读数进 log，图面由下一步的组4→组5 交接帧承担。
    api.log("g4r-done 34c 已并入户5交接帧（33d 同图，删冗余）");
  } },
  { fn: async function (api) {
    // ---- 34d：组4 收口（y4=99）后进入下一组（组5）----
    // 组5 同样受真实入口窗门控（guideWindowReady(5)：economy.totem），所以用真实指针点功能栏图腾入口，
    // 窗一开、组5 激活，引导立刻落到第1步（target=feature-totem）。
    const clicked = await realPointerClick(api, '[data-guide-id="feature-totem"]', "g4d-open-totem");
    api.log("g4d-open-totem " + JSON.stringify({ text: clicked.text, hitTag: clicked.hit && clicked.hit.tag }));
    for (let i = 0; i < 60 && !(await api.hasTid("window-economy.totem")); i++) await api.sleep(150);
    if (!(await api.hasTid("window-economy.totem"))) throw new Error("g4d: 点功能栏图腾入口没打开图腾窗");
    for (let i = 0; i < 60 && !(await api.hasTid("guide-layer")); i++) await api.sleep(150);
    await api.sleep(600);
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y4:o.yindao.yindao4, y5:o.yindao.yindao5}); })()"));
    api.log("g4d guide=" + JSON.stringify(guide) + " save=" + JSON.stringify(save));
    if (!guide || !guide.active) throw new Error("g4d: 组4 收口后组5 没有激活（引导层不在）: " + JSON.stringify(guide));
    if (guide.group !== "5") throw new Error("g4d: 收口后进入的不是组5: " + JSON.stringify(guide));
    if (guide.step !== "1") throw new Error("g4d: 组5 不是停在第1步: " + guide.step);
    if (guide.target !== "feature-totem") throw new Error("g4d: 组5 第1步圈选目标不是 feature-totem: " + guide.target);
    if (save.y4 !== 99) throw new Error("g4d: 组4 没有收口（yindao4=" + save.y4 + "）");
    if (save.y5 !== 1) throw new Error("g4d: 组5 进度没有置 1（yindao5=" + save.y5 + "）");
    // 组5 第1步的 target=feature-totem 在底部功能栏上，而图腾窗已打开盖住该处：
    // 产品加了遮挡检测后必须退化成居中气泡 + 整屏遮罩（ring=false, masks=1），不再把环画进窗里。
    await assertGuide(api, "g4d", { mode: "degraded", target: "feature-totem" });
    await api.cleanShot("34d-g4-closed-next-group.png");
  } },
]});


// ---- 零余额实证：引导期免单在资源为 0 时仍放行（原作用 useConst([n,0])） ----
// 事件窗选项探针：label / disabled / title（禁用原因挂在 title 上，见 WxButton 的 disabledReason）。
const EXPR_EVENT_BTNS = "(() => { var p=document.querySelector('[data-testid=\"event-popup\"]'); if(!p) return JSON.stringify({open:false}); var all=[].slice.call(p.querySelectorAll('button')); var opts=all.filter(function(b){var t=(b.textContent||'').trim(); return t!=='关闭' && t!=='×' && !/跳过本组|下一步/.test(t);}); return JSON.stringify({open:true, options:opts.map(function(b){return {label:(b.textContent||'').trim(), disabled:!!b.disabled, reason:b.getAttribute('title')||''};}), hasClose:all.some(function(b){return (b.textContent||'').trim()==='关闭';})}); })()";
// 孕育窗可见区间：天资 a~b、灵根档、刷新按钮价目（图上原文）。
const EXPR_EVENT_INTERVALS = "(() => { var p=document.querySelector('[data-testid=\"event-popup\"]'); if(!p) return JSON.stringify({open:false}); var tx=p.innerText||''; var t=tx.match(/天资 (\\d+)~(\\d+)/); var l=tx.match(/灵根 ([^，\\n]{1,40})/); var rb=[].slice.call(p.querySelectorAll('button')).filter(function(b){return ((b.textContent||'').indexOf('祈求更好的根基')>=0);})[0]; return JSON.stringify({open:true, tianz:t?t[1]+'~'+t[2]:'', linggen:l?l[1].trim():'', refreshLabel:rb?(rb.textContent||'').trim():'', refreshVisible:!!rb}); })()";
const EXPR_SAVE_CORE = "(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({gold:o.base.gold, diamond:o.base.diamond, shenyuan:o.base.shenyuan, tuiyan:o.base.tuiyan, y2:o.yindao.yindao2, y4:o.yindao.yindao4, paired:Object.keys(o.roleInfo1.objs).filter(function(k){return (o.roleInfo1.objs[k].peiou||0)>0;}).length}); })()";
const EXPR_CLICK_WED = "(() => { var p=document.querySelector('[data-testid=\"event-popup\"]'); if(!p) return 'NO POPUP'; var b=[].slice.call(p.querySelectorAll('button')).filter(function(x){return (x.textContent||'').indexOf('大宴宾朋')>=0 && !x.disabled;})[0]; if(!b) return 'NO WED'; b.click(); return 'wed-zero'; })()";
const EXPR_CLICK_REFRESH = "(() => { var p=document.querySelector('[data-testid=\"event-popup\"]'); if(!p) return 'NO POPUP'; var b=[].slice.call(p.querySelectorAll('button')).filter(function(x){return (x.textContent||'').indexOf('祈求更好的根基')>=0 && !x.disabled;})[0]; if(!b) return 'NO STRENGTHEN'; b.click(); return 'strengthen:'+(b.textContent||'').trim().slice(0,30); })()";
const EXPR_CLOSE_EVENT = "(() => { var p=document.querySelector('[data-testid=\"event-popup\"]'); if(!p) return 'NO POPUP'; var c=[].slice.call(p.querySelectorAll('button')).filter(function(b){return (b.textContent||'').trim()==='关闭';})[0]; if(!c) return 'NO CLOSE'; c.click(); return 'closed'; })()";

/**
 * 命中探测：某个选择器指向的元素，玩家能不能真的点到（引导遮罩会不会盖住它）。
 * 返回 {missing|zero|…, text, rect, hit, atCenter:{tag,testid,cls,text}}；不抛错，由调用方决定怎么用。
 */
async function pointerProbe(api, selector) {
  return await api.evaluate(
    "(() => { var el=document.querySelector(" + JSON.stringify(selector) + "); if(!el) return {missing:true};" +
    " el.scrollIntoView({block:'center',inline:'center'});" +
    " var r=el.getBoundingClientRect(); if(!(r.width>0)||!(r.height>0)) return {zero:true, w:r.width, h:r.height};" +
    " var offs=[[0,0],[-0.2,0],[0.2,0],[0,-0.25],[0,0.25],[-0.25,-0.25],[0.25,0.25],[0.25,-0.25],[-0.25,0.25]];" +
    " var hit=null;" +
    " for (var i=0;i<offs.length;i++){ var x=r.left+r.width/2+offs[i][0]*r.width, y=r.top+r.height/2+offs[i][1]*r.height;" +
    "   var t=document.elementFromPoint(x,y); if(t && (t===el || el.contains(t))){ hit={x:x,y:y,tag:t.tagName}; break; } }" +
    " var cx=r.left+r.width/2, cy=r.top+r.height/2; var at=document.elementFromPoint(cx,cy);" +
    " return {text:(el.textContent||'').trim().slice(0,24), tag:el.tagName, disabled:!!el.disabled," +
    "   rect:{x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}," +
    "   hit:hit, atCenter:{tag:at?at.tagName:'none', testid:at?(at.getAttribute('data-testid')||''):''," +
    "     cls:at?(at.className||'').toString().slice(0,40):'', text:at?(at.textContent||'').trim().slice(0,24):''}}; })()"
  ).then(function (r) { return r.value || {}; });
}

/**
 * 真实指针关窗（不是 el.click()）：玩家真去点圈选到的关闭按钮，才走得到壳层 closeInstance 那条路。
 * 先命中测试——点必须落在目标元素上（或其后代里），否则说明目标被引导气泡/遮罩挡住、玩家点不到；
 * 命中后派发 mouseMoved → mousePressed → mouseReleased，由浏览器派发真正的 click。
 * 返回 { text, tag, hit } 供调用方断言点到的到底是哪个按钮。
 */
async function realPointerClick(api, selector, label) {
  const probe = await pointerProbe(api, selector);
  if (probe.missing) throw new Error(label + ": 找不到要点的元素 " + selector);
  if (probe.zero) throw new Error(label + ": 要点的元素尺寸为 0 " + JSON.stringify(probe));
  if (probe.disabled) throw new Error(label + ": 要点的按钮是禁用态，点不动 " + JSON.stringify(probe));
  if (!probe.hit) throw new Error(label + ": 目标被遮挡，玩家点不到（矩形中心处是 " + JSON.stringify(probe.atCenter) + "）: " + selector);
  const x = Math.round(probe.hit.x);
  const y = Math.round(probe.hit.y);
  await api.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x, y: y, button: "none", buttons: 0 });
  await api.sleep(80);
  await api.call("Input.dispatchMouseEvent", { type: "mousePressed", x: x, y: y, button: "left", buttons: 1, clickCount: 1 });
  await api.sleep(60);
  await api.call("Input.dispatchMouseEvent", { type: "mouseReleased", x: x, y: y, button: "left", buttons: 0, clickCount: 1 });
  await api.sleep(220);
  api.log("realClick " + label + " " + selector + " text=" + JSON.stringify(probe.text) + " rect=" + JSON.stringify(probe.rect) + " at=" + x + "," + y + " hitTag=" + probe.hit.tag);
  return probe;
}

/**
 * 本次页面加载的身份读数（app.tsx 模块加载时写一次 window.__p3BootId）。
 * nav 取自 performance navigation entry：首屏是 navigate，刷新是 reload。
 */
const EXPR_BOOT = "(() => { var e = null; try { e = performance.getEntriesByType('navigation')[0] || null; } catch (err) { e = null; } return { id: (typeof window.__p3BootId === 'string' ? window.__p3BootId : ''), nav: e ? String(e.type || '') : '', ready: document.readyState }; })()";

/** 每帧 log 末尾挂上「这帧是哪一次页面加载拍的」，同图也能从 log 分出独立执行。 */
function bootTag(value) {
  const b = (value && value.visible && value.visible.boot) || null;
  if (!b) return "";
  return " boot=" + String(b.id || "").slice(0, 8) + " nav=" + String(b.nav || "");
}

/**
 * 真 reload（替换原来 `Page.reload().catch(function(){})` 的吞错写法）。
 * 判据不是「某个元素还在不在」（reload 失败时元素本来就在，没有区分力），而是：
 * 1) Page.reload 不被 catch —— 失败必须抛出；
 * 2) __p3BootId 变成另一个值 **且** document.readyState === 'complete'（最多 15s）；
 * 3) 前/后 bootId 与耗时写进 rec.log，供报告直接引用。
 * 返回 { before, after, ms, line }，调用方可继续把 43 键 diff 与关键读数接在后面。
 */
async function reloadPage(api, label) {
  const before = ((await api.evaluate(EXPR_BOOT)).value) || {};
  const t0 = Date.now();
  await api.call("Page.reload", { ignoreCache: false });
  let after = null;
  for (let i = 0; i < 150; i++) {
    const r = await api.evaluate(EXPR_BOOT);
    const v = r.value || {};
    if (v.id && v.id !== before.id && v.ready === "complete") { after = v; break; }
    await api.sleep(100);
  }
  const ms = Date.now() - t0;
  if (!after) throw new Error(label + ": reload 后 15s 内没有拿到新的 bootId/readyState=complete（reload 未生效）before=" + JSON.stringify(before));
  if (after.nav !== "reload") throw new Error(label + ": reload 后 navigationType 不是 reload: " + after.nav);
  const line = "reload[" + label + "] boot=" + String(before.id).slice(0, 8) + " -> " + String(after.id).slice(0, 8) + " nav=" + after.nav + " ready=" + after.ready + " ms=" + ms;
  if (activeLog) activeLog.push(line);
  return { before, after, ms, line };
}

/**
 * 43 键全量快照：**直接读 localStorage**（不是 read.save 别名，也不是窗口内 render 的派生视图）。
 * 逐键 JSON 解析后交给下面的 diff 比对。
 */
async function snapshotSave(api) {
  const r = await api.evaluate(EXPR_SAVE);
  const snap = r.value;
  if (!snap || typeof snap !== "object") throw new Error("snapshotSave: localStorage 没有读到 xxsj_* 分键");
  return snap;
}

/** 允许在 reload 前后变化的字段（时间戳类）：其余差异一律算「存档被改写」。 */
const TS_FIELDS = new Set(["outTime", "create_time"]);

function sanitizeTs(value) {
  if (Array.isArray(value)) return value.map(sanitizeTs);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value)) out[k] = TS_FIELDS.has(k) ? 0 : sanitizeTs(value[k]);
    return out;
  }
  return value;
}

/**
 * 43 键逐键 diff：只允许 config.outTime 与 youjian.*.create_time 这类时间戳差异。
 * 返回 { keys, changed, timestampOnly, violations }，调用方对 violations 写死断言。
 */
function diffSave(before, after) {
  const keys = Array.from(new Set(Object.keys(before).concat(Object.keys(after)))).sort();
  const changed = [];
  const timestampOnly = [];
  const violations = [];
  for (const k of keys) {
    const ra = JSON.stringify(before[k]);
    const rb = JSON.stringify(after[k]);
    if (ra === rb) continue;
    changed.push(k);
    const sa = JSON.stringify(sanitizeTs(before[k]));
    const sb = JSON.stringify(sanitizeTs(after[k]));
    if (sa === sb) timestampOnly.push(k);
    else violations.push({ key: k, before: String(ra).slice(0, 160), after: String(rb).slice(0, 160) });
  }
  return { keys: keys.length, changed: changed, timestampOnly: timestampOnly, violations: violations };
}

/**
 * 关窗回主界面的替代证据帧（补「窗口把资源条压住、关键变动在窗内帧读不到」的 4 个场景）。
 * 为什么需要：窗口/遮罩压住顶部资源条时，readState 会把被压住的格子记成空串并列入
 * visible.resourcesHidden（见 chipVis）。窗口一关，整条资源条（5 格）才完整可读——
 * 这一帧就是「关键数值确实入账」的图面证据，与窗内帧（toast + 窗内完成态）互为补充。
 *
 * 关窗走真实玩家路径：真实指针点标题栏「×」（window-close-<id>，走壳层 ctx.close），
 * 然后复用 cleanShot 的机制（关 toast → 指针移到 (1,1) → 连续两次读数一致才落盘）。
 * 落盘前后写死断言（失败即抛错，不留「图上有值但读不到」的帧）：
 * 1) 关窗后最上层没有残留窗口、引导层不在；
 * 2) visible.resourcesHidden 必须是 []（5 格全可见）、每格都有字、toastOnScreen=0；
 * 3) expect 里每格的图面数值（去掉千分位）=== 期望值，且 === 存档同名基值（图=档）。
 * @param {string} winId 要关的窗口 id（shenwu.panel / chengjiu.panel / qiandao.panel）
 * @param {string} file 新帧文件名
 * @param {Record<string, number>} expect 资源格 key（gold/diamond/tuiyan/shenyuan/dazhenNum）→ 期望值
 * @param {string} label 日志与报错前缀
 */
async function closeToMainShot(api, winId, file, expect, label) {
  const closeSel = '[data-testid="window-close-' + winId + '"]';
  const clicked = await realPointerClick(api, closeSel, label + "-close");
  if (!clicked.hit || clicked.hit.tag !== "BUTTON") throw new Error(label + ": 关窗命中的不是 BUTTON: " + JSON.stringify(clicked));
  const gone = await api.eval("(() => !document.querySelector('[data-testid=\"window-" + winId + "\"]'))()");
  if (gone !== true) throw new Error(label + ": 点了标题栏「×」窗口没关掉: " + winId);
  await api.sleep(500);
  const res = await api.cleanShot(file);
  const read = res.read || {};
  const vis = read.visible || {};
  const st = read.state || {};
  const resources = vis.resources || {};
  const hidden = vis.resourcesHidden;
  if (read.windowTestId) throw new Error(label + " " + file + ": 关窗后仍有一层窗口在最上面: " + read.windowTestId);
  if ((vis.guide || {}).active) throw new Error(label + " " + file + ": 关窗后引导层还在，资源条不算干净");
  if (!Array.isArray(hidden) || hidden.length !== 0) {
    throw new Error(label + " " + file + ": 关窗后资源条仍有遮挡 resourcesHidden=" + JSON.stringify(hidden) + " 原因=" + JSON.stringify(st.invisible_resourceHiddenReason));
  }
  if (Number(vis.toastOnScreen) !== 0) throw new Error(label + " " + file + ": 关窗后仍有 toast 压着资源条 toastOnScreen=" + vis.toastOnScreen);
  const digits = function (v) { return String(v == null ? "" : v).replace(/[^0-9]/g, ""); };
  const labelOf = function (v) { return String(v == null ? "" : v).replace(/^[^0-9]*/, ""); };
  const saveBase = (read.save && read.save.base) || {};
  const saveDazhen = (read.save && read.save.dazhenInfo && read.save.dazhenInfo.num) || 0;
  const saveOf = function (k) { return k === "dazhenNum" ? Number(saveDazhen) : Number(saveBase[k] || 0); };
  const CELLS = ["gold", "diamond", "tuiyan", "shenyuan", "dazhenNum"];
  const CN = { gold: "灵石", diamond: "仙晶", tuiyan: "推演点", shenyuan: "神源", dazhenNum: "黑曜宝玉" };
  for (let i = 0; i < CELLS.length; i++) {
    const k = CELLS[i];
    if (!String(resources[k] || "").trim()) throw new Error(label + " " + file + ": 资源条「" + CN[k] + "」这一格是空的（应该整条 5 格都可见）");
  }
  for (const k of Object.keys(expect || {})) {
    const want = Number(expect[k]);
    const got = digits(resources[k]);
    if (got !== String(want)) throw new Error(label + " " + file + ": 图面「" + CN[k] + "」=" + JSON.stringify(resources[k]) + "，期望 " + want);
    const db = saveOf(k);
    if (got !== String(db)) throw new Error(label + " " + file + ": 图面「" + CN[k] + "」=" + got + " 与存档 " + db + " 不一致");
  }
  api.log("关窗后主界面：神源 " + labelOf(resources.shenyuan) + "、仙晶 " + labelOf(resources.diamond) + "、resourcesHidden=" + JSON.stringify(hidden) +
    "（file=" + file + " win=" + winId + " 灵石=" + labelOf(resources.gold) + " 推演点=" + labelOf(resources.tuiyan) +
    " 黑曜宝玉=" + labelOf(resources.dazhenNum) + " toast=" + vis.toastOnScreen + " save=" + JSON.stringify({ gold: saveOf("gold"), diamond: saveOf("diamond"), tuiyan: saveOf("tuiyan"), shenyuan: saveOf("shenyuan"), dazhen: saveOf("dazhenNum") }) + "）");
  return res;
}

const ZERO2 = [
  { waitFor: exprWinReady("events.popup"), timeout: 30000 },
  { waitFor: EXPR_GUIDE_READY, timeout: 15000 },
  { settle: 700 },
  { fn: async function (api) {
    const guide = await api.eval(EXPR_GUIDE_INFO);
    api.log("g2-step1 guide=" + JSON.stringify(guide));
    if (!guide || guide.group !== "2" || guide.step !== "1") throw new Error("g2-step1: 引导不在第 2 组第 1 步: " + JSON.stringify(guide));
    if (!/第 1 \/ 3 步/.test(String(guide.progress))) throw new Error("g2-step1: 气泡进度不是「第 1 / 3 步」: " + JSON.stringify(guide.progress));
    // 第1步目标在事件窗内 → 圈选态（ring=true 且 masks=4）。
    await assertGuide(api, "g2z-step1", { mode: "ring", target: "event-marriage-choice" });
    await api.cleanShot("38-zero-g2-step1.png");
  } },
  { eval: "(() => { var o=" + EXPR_SAVE + "; window.__z0=o.base.gold; window.__z1=o.base.diamond; return JSON.stringify({gold:o.base.gold, diamond:o.base.diamond}); })()" },
  { eval: "(() => { var i=(window.__p3LastEvent && window.__p3LastEvent.correct)||1; var p=document.querySelector('[data-testid=\"event-popup\"]'); if(!p) return 'NO POPUP'; var all=[].slice.call(p.querySelectorAll('button')).filter(function(b){return !b.disabled;}); var opts=all.filter(function(b){var t=(b.textContent||'').trim(); return t!=='关闭' && t!=='×' && !/跳过本组|下一步/.test(t);}); var pick=opts[i-1]||opts[0]; if(!pick) return 'NO OPT'; pick.click(); return 'meet:'+(pick.textContent||'').slice(0,12); })()" },
  { settle: 900 },
  { eval: EXPR_NEXT },
  { settle: 700 },
  // 第 2 步：婚礼档位必须写出「本次免费 / 0 仙晶」且可点（零余额也能点），否则「引导期免单」不成立。
  { fn: async function (api) {
    const btns = JSON.parse(await api.eval(EXPR_EVENT_BTNS));
    api.log("g2-wedding-options " + JSON.stringify(btns));
    if (!btns.open) throw new Error("g2-wedding: 婚礼档位窗没打开");
    const wed = (btns.options || []).filter(function (o) { return o.label.indexOf("大宴宾朋") >= 0; })[0];
    if (!wed) throw new Error("g2-wedding: 没有「大宴宾朋」档: " + JSON.stringify(btns));
    if (wed.label.indexOf("本次免费") < 0) throw new Error("g2-wedding: 引导期档位未写「本次免费」: " + wed.label);
    if (wed.label.indexOf("0 仙晶") < 0) throw new Error("g2-wedding: 引导期价目不是 0 仙晶: " + wed.label);
    if (wed.disabled !== false) throw new Error("g2-wedding: 零余额下婚礼档被禁用（应放行）: " + JSON.stringify(wed));
    // 第2步目标是窗内「大宴宾朋」→ 圈选态；该档文案最长（含「本次免费 / 0 仙晶」），版面必须不压边框。
    await assertGuide(api, "g2z-step2", { mode: "ring", target: "marriage-hold" });
    await assertEventOptions(api, "g2z-step2", true);
    await api.cleanShot("38b-zero-g2-wedding.png");
  } },
  { fn: async function (api) {
    // 第2步动作：真实指针点「大宴宾朋」（锚点已下移到该选项按钮）。产品接线后会自动推进到第 3 步。
    const clicked = await realPointerClick(api, '[data-guide-id="marriage-hold"]', "g2z-wedding");
    if (String(clicked.text).indexOf("大宴宾朋") < 0) throw new Error("g2z-wedding: 点到的不是「大宴宾朋」: " + JSON.stringify(clicked.text));
    await api.sleep(1000);
  } },
  // 第 2 步结算：扣费必须为 0（gold/diamond 前后不变），配偶真的入籍；
  // 同时这一帧就是「点完婚礼后自动到第 3 步」的图面证据：高亮落在关闭钮、结果文案完整可读、不被整屏遮罩盖住。
  { fn: async function (api) {
    const save = JSON.parse(await api.eval(EXPR_SAVE_CORE));
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const btns = JSON.parse(await api.eval(EXPR_EVENT_BTNS));
    api.log("g2-wedding-done save=" + JSON.stringify(save) + " guide=" + JSON.stringify(guide));
    if (save.gold !== 0 || save.diamond !== 0) throw new Error("g2-wedding-done: 零余额场景资源本应仍为 0: " + JSON.stringify(save));
    if (!(save.paired > 0)) throw new Error("g2-wedding-done: 婚礼后没有成员配偶入籍（paired=0）");
    if (save.y2 !== 3) throw new Error("g2-wedding-done: 点完婚礼后 yindao2 没有自动到 3: " + save.y2);
    if (!guide || !guide.active) throw new Error("g2-wedding-done: 自动推进后引导层消失了: " + JSON.stringify(guide));
    if (guide.group !== "2") throw new Error("g2-wedding-done: 第3步不在组2: " + JSON.stringify(guide));
    if (!/第 3 \/ 3 步/.test(String(guide.progress))) throw new Error("g2-wedding-done: 气泡进度不是「第 3 / 3 步」: " + JSON.stringify(guide.progress));
    if (guide.target !== "marriage-close") throw new Error("g2-wedding-done: 第3步圈选目标不是关闭钮（marriage-close）: " + guide.target);
    // 第3步目标在事件窗内 → 圈选态（ring=true 且 masks=4，整屏遮罩会把结果文案盖住）。
    await assertGuide(api, "g2z-step3", { mode: "ring", target: "marriage-close" });
    if (!btns.open) throw new Error("g2-wedding-done: 结算后事件窗不见了");
    const res = await api.cleanShot("38c-zero-g2-wedding-done.png");
    api.log("g2-wedding-done-toast=" + JSON.stringify(res.toastText));
    if (!res.toastText) throw new Error("g2-wedding-done: 婚礼结算后没有 toast，无法留存结算原文");
    if (!/免费/.test(res.toastText)) throw new Error("g2-wedding-done: 结算原文没有写明「免费」: " + JSON.stringify(res.toastText));
    const popupText = String(res.read.popupText || "");
    api.log("g2-wedding-done-popup=" + JSON.stringify(popupText.slice(0, 220)));
    if (popupText.indexOf("本次免费") < 0) throw new Error("g2-wedding-done: 结果文案里读不到「本次免费」（被遮罩盖住或没渲染）: " + popupText.slice(0, 160));
    if (popupText.indexOf("声势") < 0) throw new Error("g2-wedding-done: 结果文案里读不到「声势」结算（在图上不可读）: " + popupText.slice(0, 160));
  } },
  // 38j：第 3 步真实关窗 → yindao2=99、引导消失、资源条 5 格全可见、灵石/仙晶仍为 0。
  { fn: async function (api) {
    const yBefore = JSON.parse(await api.eval(EXPR_SAVE_CORE)).y2;
    const clicked = await realPointerClick(api, '[data-guide-id="marriage-close"]', "g2z-close");
    if (String(clicked.text) !== "关闭") throw new Error("g2z-closed: 点到的不是事件窗「关闭」按钮: " + JSON.stringify(clicked.text));
    if (!clicked.hit || clicked.hit.tag !== "BUTTON") throw new Error("g2z-closed: 关窗命中的不是 BUTTON: " + JSON.stringify(clicked));
    await api.sleep(800);
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval(EXPR_SAVE_CORE));
    api.log("g2z-closed 关窗前 y2=" + yBefore + " 关窗后 y2=" + save.y2 + " guide=" + JSON.stringify(guide) + " hitTag=" + (clicked.hit ? clicked.hit.tag : "none"));
    if (yBefore !== 3) throw new Error("g2z-closed: 关窗前进度不是 3: " + yBefore);
    if (save.y2 !== 99) throw new Error("g2z-closed: 关窗后 yindao2 不是 99: " + save.y2);
    if (guide && guide.active) throw new Error("g2z-closed: 关窗后引导层仍在: " + JSON.stringify(guide));
    if (save.gold !== 0 || save.diamond !== 0) throw new Error("g2z-closed: 零余额场景资源本应仍为 0: " + JSON.stringify(save));
    const res = await api.cleanShot("38j-zero-g2-closed.png");
    const vis = res.read.visible || {};
    api.log("g2z-closed-frame hidden=" + JSON.stringify(vis.resourcesHidden) + " toast=" + vis.toastOnScreen + " guide=" + JSON.stringify(vis.guide));
    if (!Array.isArray(vis.resourcesHidden) || vis.resourcesHidden.length !== 0) throw new Error("g2z-closed: 资源条仍有遮挡 resourcesHidden=" + JSON.stringify(vis.resourcesHidden));
    if ((vis.guide || {}).active) throw new Error("g2z-closed: 帧读数里引导层仍 active");
    if (Number(vis.toastOnScreen) !== 0) throw new Error("g2z-closed: 关窗后仍有 toast 压着资源条");
  } },
];
scenarios.push({ name: "guide2-free-zero", url: PAGE + "app.html?case=guide2-free-zero", steps: ZERO2 });

/**
 * 组4（零余额）：一条完整链路，每步都 throw 断言，缺一不可。
 * 1) 38d 进入即有孕育事件 + 引导第 1 步（气泡「第 1 / 2 步」、「本次免费」、按钮 0 神源且可点、神源 0）
 * 2) 38e 点「祈求更好的根基」→ 扣费 0、天资区间/灵根档确实变了（帧名由 -done 改为 -refreshed）
 * 3) 38g 第 1 步点「下一步」→ 气泡「第 2 / 2 步」+ target=linggen-close + yindao4=2
 * 4) 38h 第 2 步**直接关事件窗**（真实指针点圈选到的「关闭」，走壳层 closeInstance）
 *    → 引导层消失 + yindao4=99 + 神源仍为 0（关窗即推进，不再点「下一步」）
 * 5) 38i 引导结束后再发一次孕育事件 → 价目恢复收费（10 神源）、神源 0 时按钮禁用并给出原因
 * 依据：src/core/marriage.ts 的 conceiveRefreshCost —— yindao4<=1 返回 0，>=2 恢复 CONCEIVE_REFRESH_COST(10)。
 * 关窗推进依据：src/ui/guide/index.ts 的 advanceGuideOnWindowClose（关的是本组必需窗 + 当前步是关闭类步
 * → 自动推进，组4 第2步即收 99），由 src/ui/App.tsx 的 closeInstance 在 removeWindow 之前调用。
 * 上一轮拍过「先点下一步到 99、再关窗」的绕行路径，已删除——那是绕缺陷，不是玩家路径。
 */
const ZERO4 = [
  { waitFor: exprWinReady("events.popup"), timeout: 30000 },
  { waitFor: EXPR_GUIDE_READY, timeout: 15000 },
  { settle: 700 },
  { fn: async function (api) {
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const btns = JSON.parse(await api.eval(EXPR_EVENT_BTNS));
    const save = JSON.parse(await api.eval(EXPR_SAVE_CORE));
    api.log("g4-step1 guide=" + JSON.stringify(guide));
    api.log("g4-step1 btns=" + JSON.stringify(btns) + " save=" + JSON.stringify(save));
    if (!guide || guide.group !== "4" || guide.step !== "1") throw new Error("g4-step1: 引导不在第 4 组第 1 步: " + JSON.stringify(guide));
    if (!/第 1 \/ 2 步/.test(String(guide.progress))) throw new Error("g4-step1: 气泡进度不是「第 1 / 2 步」: " + JSON.stringify(guide.progress));
    if (String(guide.text).indexOf("本次免费") < 0) throw new Error("g4-step1: 第 1 步文案未写「本次免费」: " + guide.text);
    const refresh = (btns.options || []).filter(function (o) { return o.label.indexOf("祈求更好的根基") >= 0; })[0];
    if (!refresh) throw new Error("g4-step1: 事件窗没有「祈求更好的根基」选项: " + JSON.stringify(btns));
    if (refresh.label.indexOf("0 神源") < 0) throw new Error("g4-step1: 引导期价目不是 0 神源: " + refresh.label);
    if (refresh.label.indexOf("本次免费") < 0) throw new Error("g4-step1: 引导期价目没写「本次免费」: " + refresh.label);
    if (refresh.disabled !== false) throw new Error("g4-step1: 零余额下刷新按钮被禁用（应放行）: " + JSON.stringify(refresh));
    if (save.shenyuan !== 0) throw new Error("g4-step1: 存档神源不是 0: " + save.shenyuan);
    if (save.y4 !== 1) throw new Error("g4-step1: 组 4 进度不是 1: " + save.y4);
    // 第1步目标在事件窗内 → 圈选态；「祈求更好的根基」是长文案选项，版面必须不压边框。
    await assertGuide(api, "g4z-step1", { mode: "ring", target: "linggen-strengthen" });
    await assertEventOptions(api, "g4z-step1", true);
    await api.cleanShot("38d-zero-g4-step1.png");
  } },
  { fn: async function (api) {
    // 第1步动作：点「祈求更好的根基」。产品已接线 guideAction：动作完成会自动推进到第 2 步，
    // 所以 38e 必须同时证明「区间变了」与「气泡已自己走到第 2 / 2 步、圈选落在关闭钮」。
    const before = JSON.parse(await api.eval(EXPR_EVENT_INTERVALS));
    const saveBefore = JSON.parse(await api.eval(EXPR_SAVE_CORE));
    const yBefore = JSON.parse(await api.eval(EXPR_SAVE_CORE)).y4;
    api.log("g4-refresh-before " + JSON.stringify(before) + " sy=" + saveBefore.shenyuan + " y4=" + yBefore);
    const clicked = await realPointerClick(api, '[data-guide-id="linggen-strengthen"]', "g4-zero-strengthen");
    if (String(clicked.text).indexOf("祈求更好的根基") < 0) throw new Error("g4-refreshed: 点到的不是「祈求更好的根基」: " + JSON.stringify(clicked.text));
    await api.sleep(900);
    const after = JSON.parse(await api.eval(EXPR_EVENT_INTERVALS));
    const saveAfter = JSON.parse(await api.eval(EXPR_SAVE_CORE));
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const probe = await pointerProbe(api, '[data-guide-id="linggen-close"]');
    api.log("g4-refresh-after " + JSON.stringify(after) + " sy=" + saveAfter.shenyuan + " y4=" + saveAfter.y4 + " guide=" + JSON.stringify(guide) + " closeHit=" + JSON.stringify(probe.hit));
    if (!after.open) throw new Error("g4-refreshed: 祈求后事件窗不在了");
    if (saveBefore.shenyuan !== 0 || saveAfter.shenyuan !== 0) throw new Error("g4-refreshed: 零余额场景神源本应前后都是 0: " + saveBefore.shenyuan + "->" + saveAfter.shenyuan);
    if (!before.tianz || !after.tianz) throw new Error("g4-refreshed: 天资区间在图上读不到: " + JSON.stringify({ before: before.tianz, after: after.tianz }));
    if (before.tianz === after.tianz) throw new Error("g4-refreshed: 祈求后图上可见的天资区间没有变化（前后都是 " + before.tianz + "）");
    if (!before.linggen || !after.linggen) throw new Error("g4-refreshed: 灵根档在图上读不到: " + JSON.stringify({ before: before.linggen, after: after.linggen }));
    if (before.linggen === after.linggen) throw new Error("g4-refreshed: 祈求后图上可见的灵根档没有变化（前后都是 " + before.linggen + "）");
    // 自动推进：进度从 1 变 2，气泡自己落到第 2 / 2 步，圈选落在关闭钮（不是居中气泡 + 整屏遮罩）。
    if (yBefore !== 1) throw new Error("g4-refreshed: 祈求前 yindao4 不是 1: " + yBefore);
    if (saveAfter.y4 !== 2) throw new Error("g4-refreshed: 动作步完成后 yindao4 没有自动到 2: " + saveAfter.y4);
    if (!guide || !guide.active) throw new Error("g4-refreshed: 自动推进后引导层消失了: " + JSON.stringify(guide));
    if (guide.group !== "4") throw new Error("g4-refreshed: 第2步不在组4: " + JSON.stringify(guide));
    if (!/第 2 \/ 2 步/.test(String(guide.progress))) throw new Error("g4-refreshed: 气泡进度不是「第 2 / 2 步」: " + JSON.stringify(guide.progress));
    if (guide.target !== "linggen-close") throw new Error("g4-refreshed: 第 2 步圈选目标不是关闭按钮（linggen-close）: " + guide.target);
    // 第2步目标是窗内关闭钮 → 圈选态（ring=true 且 masks=4，不是居中气泡 + 整屏遮罩）。
    await assertGuide(api, "g4z-step2", { mode: "ring", target: "linggen-close" });
    if (!probe.hit || probe.hit.tag !== "BUTTON") throw new Error("g4-refreshed: 关闭钮被遮挡或命中不是 BUTTON: " + JSON.stringify(probe));
    const res = await api.cleanShot("38e-zero-g4-refreshed.png");
    await assertEventOptions(api, "g4z-step2", false);
    // 刷新是事件窗的多步中间步（eventStepView 对 next=true 返回 result=null、settled=false，产品不给 toast
    // 也不给结果行 —— 见 src/ui/windows/EventWindow.tsx 的 onPick）。所以这一帧的「结果」只能由
    // 同一帧图上可见的选项明细（刷新后的天资区间/灵根档）来证，且必须与点击后探针读到的值一致。
    const popupText = String(res.read.popupText || "");
    api.log("g4-refreshed-popup=" + JSON.stringify(popupText.slice(0, 200)));
    if (popupText.indexOf(after.tianz) < 0) throw new Error("g4-refreshed: 截图帧图上读不到刷新后的天资区间 " + after.tianz);
    if (popupText.indexOf(after.linggen) < 0) throw new Error("g4-refreshed: 截图帧图上读不到刷新后的灵根档 " + after.linggen);
  } },
  { fn: async function (api) {
    // 真实玩家路径：第 2 步圈的就是窗口上的「关闭」，玩家直接去关窗，不再点气泡「下一步」。
    const yBefore = JSON.parse(await api.eval(EXPR_SAVE_CORE)).y4;
    const clicked = await realPointerClick(api, '[data-guide-id="linggen-close"]', "g4-close");
    if (String(clicked.text) !== "关闭") throw new Error("g4-complete: 点到的不是窗内「关闭」按钮: " + JSON.stringify(clicked.text));
    if (!clicked.hit || clicked.hit.tag !== "BUTTON") throw new Error("g4-complete: 关窗命中的不是 BUTTON: " + JSON.stringify(clicked));
    await api.sleep(700);
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const saveDone = JSON.parse(await api.eval(EXPR_SAVE_CORE));
    api.log("g4-complete 关窗前 y4=" + yBefore + " 关窗后 y4=" + saveDone.y4 + "（99=完成，一次关窗收口）guide=" + JSON.stringify(guide) + " save=" + JSON.stringify(saveDone) + " hitTag=" + (clicked.hit ? clicked.hit.tag : "none"));
    if (guide && guide.active) throw new Error("g4-complete: 真实关窗后引导层仍在（关窗推进没生效）: " + JSON.stringify(guide));
    if (saveDone.y4 !== 99) throw new Error("g4-complete: 真实关窗后组 4 进度没有走到 99（关窗推进没生效）: " + saveDone.y4);
    if (saveDone.shenyuan !== 0) throw new Error("g4-complete: 神源被意外改动: " + saveDone.shenyuan);
    const gone = await api.eval("(() => !document.querySelector('[data-testid=\"event-popup\"]'))()");
    if (gone !== true) throw new Error("g4-complete: 事件窗没关掉");
    await api.cleanShot("38h-zero-g4-complete.png");
  } },
  { fn: async function (api) {
    const emitted = await api.eval("(() => (typeof window.__p3EmitBirth === 'function' ? window.__p3EmitBirth() : 'NO HOOK'))()");
    api.log("g4-charged-emit " + JSON.stringify(emitted));
    if (String(emitted).indexOf("EMITTED") !== 0) throw new Error("g4-charged: 再发孕育事件的钩子没用上: " + JSON.stringify(emitted));
    for (let i = 0; i < 80 && !(await api.hasTid("event-popup")); i++) await api.sleep(150);
    if (!(await api.hasTid("event-popup"))) throw new Error("g4-charged: 第二次孕育事件窗没出现");
    await api.sleep(700);
    const btns = JSON.parse(await api.eval(EXPR_EVENT_BTNS));
    const save = JSON.parse(await api.eval(EXPR_SAVE_CORE));
    api.log("g4-charged btns=" + JSON.stringify(btns) + " save=" + JSON.stringify(save));
    const refresh = (btns.options || []).filter(function (o) { return o.label.indexOf("祈求更好的根基") >= 0; })[0];
    if (!refresh) throw new Error("g4-charged: 第二次孕育窗没有刷新选项: " + JSON.stringify(btns));
    if (refresh.label.indexOf("10 神源") < 0) throw new Error("g4-charged: 引导结束后价目没有恢复为 10 神源: " + refresh.label);
    if (/免费/.test(refresh.label)) throw new Error("g4-charged: 引导结束后价目仍写免费: " + refresh.label);
    if (/[（(]\s*0\s*神源/.test(refresh.label)) throw new Error("g4-charged: 引导结束后价目仍是 0 神源: " + refresh.label);
    if (refresh.disabled !== true) throw new Error("g4-charged: 神源为 0 时刷新按钮应禁用: " + JSON.stringify(refresh));
    if (!refresh.reason) throw new Error("g4-charged: 禁用按钮没有给出原因（title 为空）");
    if (save.shenyuan !== 0) throw new Error("g4-charged: 神源不是 0: " + save.shenyuan);
    if (save.y4 !== 99) throw new Error("g4-charged: 组 4 进度不是 99: " + save.y4);
    const res = await api.cleanShot("38i-zero-g4-charged.png");
    api.log("g4-charged-toast=" + JSON.stringify(res.toastText));
    // 引导已收口（y4=99）→ 这一帧没有引导层，只剩被禁用的收费选项：文案仍不许压边框。
    await assertEventOptions(api, "g4z-charged", true);
  } },
];
scenarios.push({ name: "guide4-free-zero", url: PAGE + "app.html?case=guide4-free-zero", steps: ZERO4 });

// ---- 组5：真实图腾窗 → 第2/3步同锚点 → 结算供奉（自动推进）→ 真实关图腾窗到 99 → 组6 交接 ----
// 产品侧已接线 guideAction：点「结算供奉」会自动推进（第2步与第3步同锚点，会连推）。
// 因此第 3 步的帧（35c2）必须靠气泡「下一步」走到，不能靠供奉动作——供奉一跳就是第 4 步。
scenarios.push({ name: "guide5-real", url: PAGE + "app.html?case=guide5-real", steps: [
  ...openFeature("economy.totem"),
  { waitFor: EXPR_GUIDE_READY, timeout: 15000 },
  { settle: 600 },
  { shot: "35-real-guide5-step1.png" },
  { fn: async function (api) {
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y5:o.yindao.yindao5}); })()"));
    api.log("g5-step1 guide=" + JSON.stringify(guide) + " y5=" + save.y5);
    if (!guide || guide.group !== "5" || guide.step !== "1") throw new Error("guide5: 引导不在第 5 组第 1 步: " + JSON.stringify(guide));
    if (save.y5 !== 1) throw new Error("guide5: yindao5 不是 1: " + save.y5);
    // 第1步 target=feature-totem 在底部功能栏上，图腾窗已打开盖住该处：遮挡检测生效 →
    // 退化成「居中气泡 + 整屏遮罩」（ring=false, masks=1），不再把高亮环画进窗内的减勾/供奉一带。
    await assertGuide(api, "g5-step1", { mode: "degraded", target: "feature-totem" });
    // 第 1 步点「下一步」到供奉步（非关闭类步骤仍由气泡推进）。
    api.log("g5-next1 " + (await api.eval(EXPR_NEXT)));
    await api.sleep(600);
    const g2 = await api.eval(EXPR_GUIDE_INFO);
    const s2 = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y5:o.yindao.yindao5, expBefore:o.jzttInfo.exp, tuiBefore:o.base.tuiyan}); })()"));
    api.log("g5-step2 guide=" + JSON.stringify(g2) + " save=" + JSON.stringify(s2));
    if (!g2 || !g2.active) throw new Error("guide5: 点「下一步」后引导层消失了");
    if (!/第 2 \/ 4 步/.test(String(g2.progress))) throw new Error("guide5: 气泡进度不是「第 2 / 4 步」: " + JSON.stringify(g2.progress));
    if (g2.target !== "totem-qiwu-sacrifice") throw new Error("guide5: 第 2 步圈选目标不是供奉按钮: " + g2.target);
    if (s2.y5 !== 2) throw new Error("guide5: yindao5 不是 2: " + s2.y5);
    // 第 2 步再点一次「下一步」→ 第 3 步（同锚点），这一帧只由气泡推进取得。
    api.log("g5-next2 " + (await api.eval(EXPR_NEXT)));
    await api.sleep(600);
    const g3 = await api.eval(EXPR_GUIDE_INFO);
    const s3 = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y5:o.yindao.yindao5}); })()"));
    api.log("g5-step3 guide=" + JSON.stringify(g3) + " y5=" + s3.y5);
    if (!g3 || !g3.active) throw new Error("guide5: 走到第 3 步时引导层不在: " + JSON.stringify(g3));
    if (!/第 3 \/ 4 步/.test(String(g3.progress))) throw new Error("guide5: 气泡进度不是「第 3 / 4 步」: " + JSON.stringify(g3.progress));
    if (g3.target !== "totem-qiwu-sacrifice") throw new Error("guide5: 第 3 步圈选目标不是供奉按钮: " + g3.target);
    if (s3.y5 !== 3) throw new Error("guide5: yindao5 不是 3: " + s3.y5);
    // 第3步目标是图腾窗内的供奉按钮 → 可见 → 圈选态（同一锚点，但形态仍是 ring=true/masks=4）。
    await assertGuide(api, "g5-step3", { mode: "ring", target: "totem-qiwu-sacrifice" });
    await api.cleanShot("35c2-real-guide5-step3.png");
  } },
  { fn: async function (api) {
    // 第 3 步动作：真实指针点供奉按钮。产品自动推进 → yindao5 直接到 4（第 4 步是关闭类，停住）。
    const yBefore = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y5:o.yindao.yindao5}); })()")).y5;
    const clicked = await realPointerClick(api, '[data-guide-id="totem-qiwu-sacrifice"]', "g5-sacrifice");
    if (String(clicked.text).indexOf("结算供奉") < 0) throw new Error("g5-sacrificed: 点到的不是「结算供奉」: " + JSON.stringify(clicked.text));
    if (!clicked.hit || clicked.hit.tag !== "BUTTON") throw new Error("g5-sacrificed: 命中的不是 BUTTON: " + JSON.stringify(clicked));
    await api.sleep(1000);
    const after = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({exp:o.jzttInfo.exp, tuiyan:o.base.tuiyan, y5:o.yindao.yindao5}); })()"));
    const guide = await api.eval(EXPR_GUIDE_INFO);
    api.log("g5-after-sacrifice y5 " + yBefore + "->" + after.y5 + " save=" + JSON.stringify(after) + " guide=" + JSON.stringify(guide));
    if (!(after.exp > 0)) throw new Error("g5-sacrificed: 供奉后图腾经验仍是 0: " + JSON.stringify(after));
    // 自动推进：动作步确实把进度往前推了（3→4），落点是关闭类第 4 步。
    if (!(after.y5 > yBefore)) throw new Error("g5-sacrificed: 点完供奉后引导没有自动推进（yindao5 仍 " + after.y5 + "）");
    if (after.y5 !== 4) throw new Error("g5-sacrificed: 供奉后 yindao5 不是 4（第 4 步是关闭类，应在此停住）: " + after.y5);
    if (!guide || !guide.active) throw new Error("g5-sacrificed: 自动推进后引导层消失了: " + JSON.stringify(guide));
    if (!/第 4 \/ 4 步/.test(String(guide.progress))) throw new Error("g5-sacrificed: 气泡进度不是「第 4 / 4 步」: " + JSON.stringify(guide.progress));
    if (guide.target !== "totem-close") throw new Error("g5-sacrificed: 第 4 步圈选目标不是图腾窗关闭（totem-close）: " + guide.target);
    // 第4步目标是图腾窗内关闭钮 → 可见 → 圈选态（不是退化态）。
    await assertGuide(api, "g5-step4", { mode: "ring", target: "totem-close" });
    // 奇物祭完成 toast 承载「推演点×60、图腾经验+4」：先留 toastText，再清场截图。
    const res = await api.cleanShot("35b-real-guide5-sacrificed.png");
    api.log("g5-sacrificed-toast=" + JSON.stringify(res.toastText));
    if (!res.toastText) throw new Error("guide5: 奇物祭后没有 toast，无法留存结算原文");
    if (!/推演点|经验/.test(res.toastText)) throw new Error("guide5: toast 与奇物祭结算无关: " + JSON.stringify(res.toastText));
  } },
  { fn: async function (api) {
    // 真实玩家路径：第 4 步圈的就是图腾窗「关闭」，玩家直接关窗，不再点气泡「下一步」。
    const yBefore = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y5:o.yindao.yindao5}); })()")).y5;
    const clicked = await realPointerClick(api, '[data-guide-id="totem-close"]', "g5-close");
    if (String(clicked.text) !== "关闭") throw new Error("g5-closed: 点到的不是图腾窗「关闭」按钮: " + JSON.stringify(clicked.text));
    if (!clicked.hit || clicked.hit.tag !== "BUTTON") throw new Error("g5-closed: 关窗命中的不是 BUTTON: " + JSON.stringify(clicked));
    await api.sleep(800);
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y5:o.yindao.yindao5}); })()"));
    api.log("g5-closed 关窗前 y5=" + yBefore + " 关窗后 y5=" + save.y5 + "（99=完成，一次关窗收口）guide=" + JSON.stringify(guide) + " hitTag=" + (clicked.hit ? clicked.hit.tag : "none"));
    if (guide && guide.active) throw new Error("guide5: 真实关窗后引导层仍在（关窗推进没生效）: " + JSON.stringify(guide));
    if (save.y5 !== 99) throw new Error("guide5: 真实关窗后 yindao5 不是 99（关窗推进没生效）: " + save.y5);
    const gone = await api.eval("(() => !document.querySelector('[data-testid=\"window-economy.totem\"]'))()");
    if (gone !== true) throw new Error("guide5: 图腾窗没关掉");
    await api.cleanShot("35d-real-guide5-closed.png");
  } },
  { fn: async function (api) {
    // ---- 35e：组5 收口（y5=99）后进入下一组（组6）----
    // 组6 同样受真实入口窗门控（guideWindowReady(6)：economy.prestige），用真实指针点功能栏评价入口激活。
    const clicked = await realPointerClick(api, '[data-guide-id="feature-prestige"]', "g5e-open-prestige");
    api.log("g5e-open-prestige " + JSON.stringify({ text: clicked.text, hitTag: clicked.hit && clicked.hit.tag }));
    for (let i = 0; i < 60 && !(await api.hasTid("window-economy.prestige")); i++) await api.sleep(150);
    if (!(await api.hasTid("window-economy.prestige"))) throw new Error("g5e: 点功能栏评价入口没打开评价窗");
    for (let i = 0; i < 60 && !(await api.hasTid("guide-layer")); i++) await api.sleep(150);
    await api.sleep(600);
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y5:o.yindao.yindao5, y6:o.yindao.yindao6}); })()"));
    api.log("g5e guide=" + JSON.stringify(guide) + " save=" + JSON.stringify(save));
    if (!guide || !guide.active) throw new Error("g5e: 组5 收口后组6 没有激活（引导层不在）: " + JSON.stringify(guide));
    if (guide.group !== "6") throw new Error("g5e: 收口后进入的不是组6: " + JSON.stringify(guide));
    if (guide.step !== "1") throw new Error("g5e: 组6 不是停在第1步: " + guide.step);
    if (guide.target !== "feature-prestige") throw new Error("g5e: 组6 第1步圈选目标不是 feature-prestige: " + guide.target);
    if (save.y5 !== 99) throw new Error("g5e: 组5 没有收口（yindao5=" + save.y5 + "）");
    if (save.y6 !== 1) throw new Error("g5e: 组6 进度没有置 1（yindao6=" + save.y6 + "）");
    // 组6 第1步 target=feature-prestige 也被刚打开的评价窗盖住 → 退化态（居中气泡 + 整屏遮罩）。
    await assertGuide(api, "g5e", { mode: "degraded", target: "feature-prestige" });
    await api.cleanShot("35e-g5-closed-next-group.png");
  } },
  { fn: async function (api) {
    // 同锚点连推（第2步与第3步都圈 totem-qiwu-sacrifice）：点一次供奉应把 2 直接推到 4。
    // 这一条只在 log 里留读数，不再出图（图上与 35b 的第4步同态，多一张同图只会增加同哈希组）。
    // guide5-real 属 PERSIST 场景，reload 会读回已落盘档（yindao5=99），故这里先清掉取证页的
    // 「本 case 已播种」标记再整页重导航，让页面按 seed 重新播种到初始态（属取证脚手架，不改产品）。
    const before = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y5:o.yindao.yindao5}); })()"));
    api.log("g5f-reseeding from y5=" + before.y5 + " " + JSON.stringify(await api.eval("(() => { sessionStorage.clear(); return 'sessionStorage cleared'; })()")));
    await api.call("Page.navigate", { url: PAGE + "app.html?case=guide5-real" });
    for (let i = 0; i < 150; i++) {
      if (await api.hasTid("feature-economy.totem")) break;
      await api.sleep(150);
    }
    await api.sleep(700);
    const clickOpen = await realPointerClick(api, '[data-guide-id="feature-totem"]', "g5f-open-totem");
    api.log("g5f-open-totem " + JSON.stringify({ text: clickOpen.text, hitTag: clickOpen.hit && clickOpen.hit.tag }));
    for (let i = 0; i < 60 && !(await api.hasTid("window-economy.totem")); i++) await api.sleep(150);
    for (let i = 0; i < 60 && !(await api.hasTid("guide-layer")); i++) await api.sleep(150);
    await api.sleep(500);
    api.log("g5f-next1 " + (await api.eval(EXPR_NEXT)));
    await api.sleep(600);
    const at2 = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y5:o.yindao.yindao5}); })()"));
    if (at2.y5 !== 2) throw new Error("g5f: 连推取证前进度不是第 2 步: " + at2.y5);
    const sac = await realPointerClick(api, '[data-guide-id="totem-qiwu-sacrifice"]', "g5f-sacrifice");
    if (String(sac.text).indexOf("结算供奉") < 0) throw new Error("g5f: 点到的不是「结算供奉」: " + JSON.stringify(sac.text));
    await api.sleep(900);
    const pushed = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y5:o.yindao.yindao5}); })()"));
    const gAfter = await api.eval(EXPR_GUIDE_INFO);
    api.log("g5f-chain-push y5 重播种→" + at2.y5 + "→供奉后→" + pushed.y5 + " guide=" + JSON.stringify(gAfter));
    if (pushed.y5 !== 4) throw new Error("g5f: 第2步供奉没有同锚点连推到第4步（yindao5=" + pushed.y5 + "）");
    if (!gAfter || gAfter.target !== "totem-close") throw new Error("g5f: 连推后的停点不是关闭类（totem-close）: " + JSON.stringify(gAfter));
  } },
]});

// ---- 组6：真实评价窗（3 步逐步取证，不再一次点 8 下「下一步」）----
// 产品侧已接线 guideAction：点「升阶领奖」自动推进到第 3 步（prestige-close）。
// 因此第 2 步的帧必须靠气泡「下一步」取得，第 3 步靠升阶动作自动到达。
scenarios.push({ name: "guide6-real", url: PAGE + "app.html?case=guide6-real", steps: [
  ...openFeature("economy.prestige"),
  { waitFor: EXPR_GUIDE_READY, timeout: 15000 },
  { settle: 600 },
  { shot: "36-real-guide6-step1.png" },
  { fn: async function (api) {
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y6:o.yindao.yindao6, titId:o.shijiaInfo.titId, impetus:o.shijiaInfo.impetus, diamond:o.base.diamond, tuiyan:o.base.tuiyan}); })()"));
    api.log("g6-step1 guide=" + JSON.stringify(guide) + " save=" + JSON.stringify(save));
    if (!guide || guide.group !== "6" || guide.step !== "1") throw new Error("guide6: 引导不在第 6 组第 1 步: " + JSON.stringify(guide));
    if (!/第 1 \/ 3 步/.test(String(guide.progress))) throw new Error("guide6: 气泡进度不是「第 1 / 3 步」: " + JSON.stringify(guide.progress));
    if (guide.target !== "feature-prestige") throw new Error("guide6: 第1步圈选目标不是 feature-prestige: " + guide.target);
    if (save.y6 !== 1) throw new Error("guide6: yindao6 不是 1: " + save.y6);
    // 第1步 target=feature-prestige 在底部功能栏上，评价窗已打开盖住该处 → 退化态（居中气泡 + 整屏遮罩）。
    await assertGuide(api, "g6-step1", { mode: "degraded", target: "feature-prestige" });
    // 第 1 步（功能栏入口，非关闭类）由气泡「下一步」落到第 2 步（升阶领奖动作步）。
    api.log("g6-next1 " + (await api.eval(EXPR_NEXT)));
    await api.sleep(700);
    const g2 = await api.eval(EXPR_GUIDE_INFO);
    const s2 = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y6:o.yindao.yindao6}); })()"));
    api.log("g6-step2 guide=" + JSON.stringify(g2) + " y6=" + s2.y6);
    if (!g2 || !g2.active) throw new Error("guide6: 点「下一步」后引导层消失了: " + JSON.stringify(g2));
    if (!/第 2 \/ 3 步/.test(String(g2.progress))) throw new Error("guide6: 气泡进度不是「第 2 / 3 步」: " + JSON.stringify(g2.progress));
    if (g2.target !== "prestige-promote") throw new Error("guide6: 第2步圈选目标不是 prestige-promote: " + g2.target);
    if (s2.y6 !== 2) throw new Error("guide6: yindao6 不是 2: " + s2.y6);
    // 第2步目标是评价窗内的「升阶领奖」→ 可见 → 圈选态。
    await assertGuide(api, "g6-step2", { mode: "ring", target: "prestige-promote" });
    await api.cleanShot("36c-real-guide6-step2.png");
  } },
  { fn: async function (api) {
    // 第 2 步动作：真实指针点「升阶领奖」。产品自动推进到第 3 步（prestige-close）。
    const before = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y6:o.yindao.yindao6, titId:o.shijiaInfo.titId, diamond:o.base.diamond, tuiyan:o.base.tuiyan}); })()"));
    const clicked = await realPointerClick(api, '[data-guide-id="prestige-promote"]', "g6-promote");
    if (String(clicked.text).indexOf("升阶领奖") < 0) throw new Error("g6-promote: 点到的不是「升阶领奖」: " + JSON.stringify(clicked.text));
    if (!clicked.hit || clicked.hit.tag !== "BUTTON") throw new Error("g6-promote: 命中的不是 BUTTON: " + JSON.stringify(clicked));
    await api.sleep(1000);
    const after = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y6:o.yindao.yindao6, titId:o.shijiaInfo.titId, diamond:o.base.diamond, tuiyan:o.base.tuiyan}); })()"));
    const guide = await api.eval(EXPR_GUIDE_INFO);
    api.log("g6-promote before=" + JSON.stringify(before) + " after=" + JSON.stringify(after) + " guide=" + JSON.stringify(guide));
    if (!(after.titId > before.titId)) throw new Error("g6-promote: 升阶后 titId 没有提升: " + before.titId + " -> " + after.titId);
    if (!(after.diamond > before.diamond)) throw new Error("g6-promote: 升阶奖励没有发仙晶: " + before.diamond + " -> " + after.diamond);
    // 自动推进：动作步把进度推到第 3 步（关闭类），圈选落在关窗钮。
    if (after.y6 !== 3) throw new Error("g6-promote: 升阶后 yindao6 没有自动到 3: " + after.y6);
    if (!guide || !guide.active) throw new Error("g6-promote: 自动推进后引导层消失了: " + JSON.stringify(guide));
    if (!/第 3 \/ 3 步/.test(String(guide.progress))) throw new Error("g6-promote: 气泡进度不是「第 3 / 3 步」: " + JSON.stringify(guide.progress));
    if (guide.target !== "prestige-close") throw new Error("g6-promote: 第3步圈选目标不是 prestige-close: " + guide.target);
    // 第3步目标是评价窗内关闭钮 → 可见 → 圈选态（ring=true 且 masks=4）。
    await assertGuide(api, "g6-step3", { mode: "ring", target: "prestige-close" });
    // 升阶 toast 承载「仙晶×50、推演点×50」：先留 toastText，再清场截图。
    const res = await api.cleanShot("36d-real-guide6-step3.png");
    api.log("g6-step3-toast=" + JSON.stringify(res.toastText));
    if (!res.toastText) throw new Error("guide6: 升阶后没有 toast，无法留存结算原文");
    if (!/仙晶|推演点|评价|升阶/.test(res.toastText)) throw new Error("guide6: toast 与升阶领奖无关: " + JSON.stringify(res.toastText));
  } },
  { fn: async function (api) {
    // 第 3 步真实关窗：真实指针点圈选到的「关闭」，关窗即收 99。
    const yBefore = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y6:o.yindao.yindao6}); })()")).y6;
    const clicked = await realPointerClick(api, '[data-guide-id="prestige-close"]', "g6-close");
    if (String(clicked.text) !== "关闭") throw new Error("g6-done: 点到的不是评价窗「关闭」按钮: " + JSON.stringify(clicked.text));
    if (!clicked.hit || clicked.hit.tag !== "BUTTON") throw new Error("g6-done: 关窗命中的不是 BUTTON: " + JSON.stringify(clicked));
    await api.sleep(800);
    const guide = await api.eval(EXPR_GUIDE_INFO);
    const save = JSON.parse(await api.eval("(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({y6:o.yindao.yindao6}); })()"));
    api.log("g6-done 关窗前 y6=" + yBefore + " 关窗后 y6=" + save.y6 + "（99=完成，一次关窗收口）guide=" + JSON.stringify(guide) + " hitTag=" + (clicked.hit ? clicked.hit.tag : "none"));
    if (guide && guide.active) throw new Error("guide6: 真实关窗后引导层仍在（关窗推进没生效）: " + JSON.stringify(guide));
    if (yBefore !== 3) throw new Error("g6-done: 关窗前进度不是 3: " + yBefore);
    if (save.y6 !== 99) throw new Error("guide6: 真实关窗后 yindao6 不是 99: " + save.y6);
    const gone = await api.eval("(() => !document.querySelector('[data-testid=\"window-economy.prestige\"]'))()");
    if (gone !== true) throw new Error("guide6: 评价窗没关掉");
    await api.cleanShot("36b-real-guide6-done.png");
  } },
]});

// ---- 加速购买前/进行中 ----
scenarios.push({ name: "jiasu-buy", url: PAGE + "app.html?case=jiasu-buy", steps: [
  ...openFeature("shell.jiasu"), { shot: "51-jiasu-before.png" },
  { eval: exprClickNth("shell.jiasu", "开启加速|购买|激活", 0) }, { settle: 800 }, { shot: "52-jiasu-active.png" },
  { eval: EXPR_SAVE.replace("return o;", "return JSON.stringify({q:o.infoOt.qTime, d:o.base.diamond});") },
]});

// ---- 加速到期：进行中(剩余秒) → 自然到期 → 窗口回到可购买态 ----
scenarios.push({ name: "jiasu-expire", url: PAGE + "app.html?case=jiasu-expire", steps: [
  { waitFor: exprFeatureReady("cultivation.gongfa"), timeout: 25000 },
  { fn: async function (api) {
    const ev = api.eval, slp = api.sleep;
    const SAVE = "(() => { var o={}; for (var i=0;i<localStorage.length;i++){ var k=localStorage.key(i)||''; if(k.indexOf('xxsj_')===0){ try{o[k.slice(5)]=JSON.parse(localStorage.getItem(k));}catch(e){} } } return o; })()";
    const T = function (id) { return "document.querySelector('[data-testid=\"" + id + "\"]')"; };
    const qNow = async function () { return JSON.parse(await ev("(() => { var o=" + SAVE + "; return JSON.stringify(o.infoOt.qTime); })()")); };
    const btnText = async function () { return await ev("((" + T("btn-accelerate") + ")||{}).textContent||''"); };
    const DISMISS = "(() => { var out=''; var nf=" + T("window-close-shell.newFeature") + "; if(nf){nf.click(); out+='newFeature ';} var ol=" + T("btn-offline-later") + "; if(ol){ol.click(); out+='offline ';} var zy=" + T("window-roster.zhuyan") + "; if(zy){ var zb=[].slice.call(zy.querySelectorAll('button')).filter(function(x){return /不驻颜|关窗待续/.test(x.textContent||'');})[0]; if(zb){zb.click(); out+='zhuyan ';} } var l=" + T("guide-layer") + "; if(l && l.getAttribute('data-guide-group')!=='1'){ var sb=" + T("guide-skip") + "; if(sb){sb.click(); out+='guideSkip ';} } var p=" + T("event-popup") + "; if(p){ var btns=[].slice.call(p.querySelectorAll('button')).filter(function(b){return !b.disabled;}); var opts=btns.filter(function(b){var t=(b.textContent||'').trim(); return t!=='关闭' && t!=='×';}); if(opts.length){ var pri=['依礼成婚','大宴宾朋']; var pick=null; for(var i=0;i<pri.length;i++){ pick=opts.filter(function(b){return (b.textContent||'').indexOf(pri[i])>=0;})[0]; if(pick) break; } if(!pick) pick=opts[0]; pick.click(); out+='eventOpt ';} else { var c=btns.filter(function(b){return (b.textContent||'').trim()==='关闭';})[0]; if(c){c.click(); out+='eventClose ';} } } return out; })()";
    const resumed = await ev("(() => { var b=" + T("btn-time-pause") + "; if(!b) return 'NO'; if((b.textContent||'').indexOf('继续')>=0){ b.click(); return 'resumed'; } return 'already'; })()");
    api.log("resume -> " + resumed);
    const pauseIt = async function () { return await ev("(() => { var b=" + T("btn-time-pause") + "; if(!b) return 'NO'; if((b.textContent||'').indexOf('暂停')>=0){ b.click(); return 'paused'; } return 'already'; })()"); };
    const resumeIt = async function () { return await ev("(() => { var b=" + T("btn-time-pause") + "; if(!b) return 'NO'; if((b.textContent||'').indexOf('继续')>=0){ b.click(); return 'resumed'; } return 'already'; })()"); };
    const closeToasts = "(() => { var bs=[].slice.call(document.querySelectorAll('[data-testid=\"feedback-toast-close\"]')); bs.forEach(function(b){ b.click(); }); return bs.length; })()";
    // 到期帧曾出现「图 1/25、读数 1/24」：读数与截图是两次 CDP 调用，时间在两者之间又走了一天。
    // 这里先暂停时间、清掉事件/提示，再从同一帧读日期并断言页面日期==存档日期，最后截图。
    const syncShot = async function (file) {
      await pauseIt();
      await slp(420);
      for (let i = 0; i < 20; i++) { await ev(DISMISS); const dirty = await ev("!!(" + T("event-popup") + ")"); if (dirty !== true) break; await slp(150); }
      await ev(closeToasts);
      await slp(150);
      const dt = await ev("((document.querySelector('[data-testid=\"date-display\"]'))||{}).textContent||''");
      const sv = JSON.parse(await ev("(() => { var o=" + SAVE + "; return JSON.stringify({y:o.base.year,m:o.base.month,d:o.base.day}); })()"));
      const nums = ((dt || "").match(/\d+/g) || []).map(Number);
      api.log("date-sync " + file + " img=" + dt + " save=" + JSON.stringify(sv));
      if (!(nums[0] === sv.y && nums[1] === sv.m && nums[2] === sv.d)) throw new Error("date mismatch before " + file + ": img=" + dt + " save=" + JSON.stringify(sv));
      await api.shot(file);
      await resumeIt();
      await slp(150);
    };
    for (let i = 0; i < 100; i++) { await ev(DISMISS); const q = await qNow(); if (q > 0 && q <= 2000) break; await slp(120); }
    api.log("expiring btn=" + (await btnText()) + " q=" + (await qNow()));
    await syncShot("53-jiasu-expiring.png");
    let expired = false;
    for (let i = 0; i < 400; i++) { await ev(DISMISS); const q = await qNow(); if (!(q > 0)) { expired = true; break; } await slp(100); }
    api.log("expired=" + expired + " btn=" + (await btnText()) + " q=" + (await qNow()));
    await syncShot("53b-jiasu-expired-main.png");
    if (!expired) throw new Error("acceleration did not expire in time");
    await ev("(() => { var b=" + T("feature-shell.jiasu") + "; if(!b) return 'NO'; b.click(); return 'clicked'; })()");
    for (let i = 0; i < 60; i++) { if (await ev("!!(" + T("window-shell.jiasu") + ")") === true) break; await slp(150); }
    await slp(400);
    await syncShot("54-jiasu-expired-window.png");
    api.log("state -> " + (await ev("((" + T("jiasu-state") + ")||{}).textContent||''")));
    api.log("btn-after -> " + (await btnText()));
  } },
]});

// ---- 设置三开关：分别各关一次，各拍一帧 ----
scenarios.push({ name: "settings-off", url: PAGE + "app.html?case=main", steps: [
  ...openFeature("shell.settings"),
  { eval: "(() => { var el=document.querySelector('[data-testid=\"settings-music\"]'); if(el && el.checked) el.click(); return 'music-off'; })()" },
  { settle: 400 }, { shot: "61-settings-music-off.png" },
  { eval: "(() => { var el=document.querySelector('[data-testid=\"settings-effect\"]'); if(el && el.checked) el.click(); return 'effect-off'; })()" },
  { settle: 400 }, { shot: "62-settings-effect-off.png" },
  { eval: "(() => { var el=document.querySelector('[data-testid=\"settings-effect-emot\"]'); if(el && el.checked) el.click(); return 'emot-off'; })()" },
  { settle: 400 }, { shot: "63-settings-emot-off.png" },
  { eval: "(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({m:o.config.isOpenMusic,e:o.config.isOpenEffect,em:o.config.isOpenEffectEmot}); })()" },
]});

// ---- 家谱缩放 20 → 100（滑杆入口；缩放只有 shijiaInfo.sfbl 一个事实源，读数里同时给 scale-value 与画布 scale） ----
scenarios.push({ name: "family-scale", url: PAGE + "app.html?case=main", steps: [
  { waitFor: exprFeatureReady("cultivation.gongfa"), timeout: 25000 }, { settle: 700 },
  { eval: "(() => { var s=document.querySelector('[data-testid=\"scale-slider\"]'); if(!s) return 'NO SLIDER'; var setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; setter.call(s,'20'); s.dispatchEvent(new Event('input',{bubbles:true})); s.dispatchEvent(new Event('change',{bubbles:true})); var v=document.querySelector('[data-testid=\"scale-value\"]'); return 'small->'+(v?v.textContent.trim():'?'); })()" },
  { settle: 500 },
  { fn: async function (api) {
    const res = await api.cleanShot("69-family-scale-before.png");
    const v = res.read.visible;
    api.log("scale-small scaleValue=" + JSON.stringify(v.scaleValue) + " mapScale=" + JSON.stringify(v.mapScale) + " sfbl=" + JSON.stringify(res.read.save && res.read.save.shijiaInfo && res.read.save.shijiaInfo.sfbl));
    if (v.scaleValue !== "20") throw new Error("family-scale: 滑杆 20 档没落到 scale-value: " + v.scaleValue);
    if (Math.abs(Number(v.mapScale) - 0.6) > 0.01) throw new Error("family-scale: 20 档画布 scale 应约 0.6，实测 " + v.mapScale);
    const sfbl = Number(res.read.save && res.read.save.shijiaInfo && res.read.save.shijiaInfo.sfbl);
    if (sfbl !== 20) throw new Error("family-scale: 存档 sfbl 不是 20: " + sfbl);
  } },
  { eval: "(() => { var s=document.querySelector('[data-testid=\"scale-slider\"]'); if(!s) return 'NO SLIDER'; var setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; setter.call(s,'100'); s.dispatchEvent(new Event('input',{bubbles:true})); s.dispatchEvent(new Event('change',{bubbles:true})); var v=document.querySelector('[data-testid=\"scale-value\"]'); return 'slided->'+(v?v.textContent.trim():'?'); })()" },
  { settle: 500 },
  { fn: async function (api) {
    const res = await api.cleanShot("69b-family-scale-after.png");
    const v = res.read.visible;
    api.log("scale-full scaleValue=" + JSON.stringify(v.scaleValue) + " mapScale=" + JSON.stringify(v.mapScale) + " sfbl=" + JSON.stringify(res.read.save && res.read.save.shijiaInfo && res.read.save.shijiaInfo.sfbl));
    if (v.scaleValue !== "100") throw new Error("family-scale: 滑杆 100 档没落到 scale-value: " + v.scaleValue);
    if (Math.abs(Number(v.mapScale) - 1.0) > 0.001) throw new Error("family-scale: 100 档画布 scale 应为 1.0，实测 " + v.mapScale);
    const sfbl = Number(res.read.save && res.read.save.shijiaInfo && res.read.save.shijiaInfo.sfbl);
    if (sfbl !== 100) throw new Error("family-scale: 存档 sfbl 不是 100: " + sfbl);
  } },
]});

// ---- 离线幂等（D-3 / D-4）：case=offline-idem2 播 65 分钟前（神源 16／仙晶 32，与 offline 的 130 分钟 32/65 刻意不同）----
// 41/41b 是「同一段离开被重复触发」的幂等对照：**两帧预期字节相同**，这不是「同图自证」，
// 而是幂等的正确表现——正因为它该一样，所以必须另有离线窗计数与存档读数做旁证，不能只靠两张图。
// 41d 改成「刷新后再派一次 visibilitychange，断言不再补发」：刷新后离线窗计数必须为 0、资源条五格可读、
// config.outTime 仍停在上次处理时刻（不再被改写），且帧必须是 reload 后的新加载（bootId/nav 断言）。
const EXPR_OFFLINE_SAVE = "(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({sy:o.base.shenyuan,d:o.base.diamond,outTime:o.config.outTime}); })()";
const EXPR_OFFLINE_COUNT = "(() => { var o=" + EXPR_SAVE + "; return JSON.stringify({windows:document.querySelectorAll('[data-testid=\"offline-window\"]').length,sy:o.base.shenyuan,d:o.base.diamond,outTime:o.config.outTime}); })()";
const EXPR_DISPATCH_VIS = "(() => { for (var i=0;i<3;i++) document.dispatchEvent(new Event('visibilitychange')); return 'vis3'; })()";
// 每个 {fn} 步都会新建 api 对象，跨步暂存只能放模块级。
const IDEM = {};
scenarios.push({ name: "offline-idem", url: PAGE + "app.html?case=offline-idem2", steps: [
  { waitFor: "(() => !!document.querySelector('[data-testid=\"offline-window\"]'))()", timeout: 25000 },
  { settle: 600 },
  { fn: async function (api) {
    const st = JSON.parse(await api.eval(EXPR_OFFLINE_NOW()));
    api.log("idem-41 " + JSON.stringify(st));
    if (st.count !== 1) throw new Error("offline-idem-41: 离线窗数量不是 1: " + st.count);
    // 65 分钟档：floor(65/60*15)=16、floor(65/60*30)=32
    if (Number(st.shenyuan) !== 16) throw new Error("offline-idem-41: 图面神源不是 16（65 分钟档）: " + JSON.stringify(st.shenyuan));
    if (Number(st.diamond) !== 32) throw new Error("offline-idem-41: 图面仙晶不是 32（65 分钟档）: " + JSON.stringify(st.diamond));
    if (Number(st.saveSy) !== 0 && Number(st.saveSy) === 16) throw new Error("offline-idem-41: 还没领取，存档神源不应该已是 16: " + st.saveSy);
    const res = await api.cleanShot("41-offline-first.png");
    api.log("idem-41-frame toast=" + JSON.stringify(res.toastText) + " boot=" + JSON.stringify((res.read.visible || {}).boot));
    IDEM.s40 = st;
  } },
  { eval: EXPR_DISPATCH_VIS },
  { settle: 700 },
  { fn: async function (api) {
    const st = JSON.parse(await api.eval(EXPR_OFFLINE_COUNT));
    api.log("idem-41b-after-vis3 " + JSON.stringify(st) + " 说明=再派 3 次 visibilitychange 后离线窗仍应为 1 个、资源未变（预期字节与 41 相同＝幂等）");
    if (st.windows !== 1) throw new Error("offline-idem-41b: 重复 visibilitychange 后离线窗数量不是 1（重复触发）: " + st.windows);
    const before = IDEM.s40 || {};
    if (Number(st.sy) !== Number(before.saveSy) || Number(st.d) !== Number(before.saveDiamond)) {
      throw new Error("offline-idem-41b: 重复 visibilitychange 改变了存档资源: " + JSON.stringify({ before: before.saveSy, after: st.sy }));
    }
    if (Number(st.outTime) !== Number(before.outTime)) throw new Error("offline-idem-41b: 重复 visibilitychange 改写了 config.outTime: " + before.outTime + " -> " + st.outTime);
    const res = await api.cleanShot("41b-offline-repeat.png");
    api.log("idem-41b-frame toast=" + JSON.stringify(res.toastText) + " boot=" + JSON.stringify((res.read.visible || {}).boot));
    IDEM.s41b = st;
  } },
  { fn: async function (api) {
    // 真实指针点「领取奖励」两次（两次独立的 CDP 输入事件，不是同一 tick 里连点）：
    // 第一次入账 16/32 且按钮转 disabled，第二次必须点不动、不再入账。
    const before = IDEM.s40 || {};
    // markOfflineHandled 在**开窗时**就写 config.outTime=Date.now()（src/ui/App.tsx:183），
    // 所以此刻 outTime 应该已经是「处理时刻」而非 65 分钟前的离开时刻。
    if (!(Math.abs(Date.now() - Number(before.outTime)) < 180000)) throw new Error("offline-idem-41c: config.outTime 不是开窗时的处理时刻: " + before.outTime);
    const clicked = await realPointerClick(api, '[data-testid="btn-offline-claim"]', "idem-claim1");
    if (!clicked.hit || clicked.hit.tag !== "BUTTON") throw new Error("offline-idem-41c: 没点到领取按钮: " + JSON.stringify(clicked));
    api.log("idem-claim1 " + JSON.stringify({ text: clicked.text, hitTag: clicked.hit && clicked.hit.tag }));
    await api.sleep(900);
    const st = JSON.parse(await api.eval(EXPR_OFFLINE_SAVE));
    const dSy = Number(st.sy) - Number(before.saveSy);
    const dD = Number(st.d) - Number(before.saveDiamond);
    api.log("idem-41c-after-claim " + JSON.stringify(st) + " delta=" + JSON.stringify({ sy: dSy, d: dD }) + " outTimeKept=" + (Number(st.outTime) === Number(before.outTime)));
    if (dSy !== 16) throw new Error("offline-idem-41c: 神源入账不是一次 16: " + dSy);
    if (dD !== 32) throw new Error("offline-idem-41c: 仙晶入账不是一次 32: " + dD);
    if (Number(st.outTime) !== Number(before.outTime)) throw new Error("offline-idem-41c: 领取后 config.outTime 又被改写: " + before.outTime + " -> " + st.outTime);
    // 产品的重复领取防线：claim() 入账后立刻 ctx.close()（OfflineWindow.tsx:49-55），窗口一关就不存在第二个可点的按钮。
    const again = await pointerProbe(api, '[data-testid="btn-offline-claim"]');
    const winLeft = JSON.parse(await api.eval(EXPR_OFFLINE_COUNT));
    api.log("idem-claim2-probe " + JSON.stringify({ missing: again.missing === true, windows: winLeft.windows }));
    if (again.missing !== true) throw new Error("offline-idem-41c: 领取后按钮还在，存在二次领取风险");
    if (winLeft.windows !== 0) throw new Error("offline-idem-41c: 领取后离线窗没有关闭: " + winLeft.windows);
    await api.sleep(700);
    const st2 = JSON.parse(await api.eval(EXPR_OFFLINE_SAVE));
    api.log("idem-41c-after-claim2 " + JSON.stringify(st2));
    if (Number(st2.sy) !== Number(st.sy) || Number(st2.d) !== Number(st.d)) throw new Error("offline-idem-41c: 第二次点领取又入账了一次: " + JSON.stringify({ first: st, second: st2 }));
    const res = await api.cleanShot("41c-offline-claimed.png");
    api.log("offline-claim-toast=" + JSON.stringify(res.toastText) + " boot=" + JSON.stringify((res.read.visible || {}).boot));
    IDEM.s41c = st2;
  } },
  { fn: async function (api) {
    const before = IDEM.s41c || {};
    const reload = await api.reload("idem");
    for (let i = 0; i < 150; i++) { if (await api.hasTid("feature-cultivation.gongfa")) break; await api.sleep(150); }
    await api.sleep(900);
    // 刷新后：同一时间戳不再发奖 → 离线窗不该自己弹出来
    const after = JSON.parse(await api.eval(EXPR_OFFLINE_COUNT));
    api.log("idem-41d-after-reload " + JSON.stringify(after) + " boot=" + reload.before.id + "->" + reload.after.id);
    if (after.windows !== 0) throw new Error("offline-idem-41d: 刷新后离线窗又弹了出来（重复发奖）: " + after.windows);
    if (Number(after.sy) !== Number(before.sy) || Number(after.d) !== Number(before.d)) throw new Error("offline-idem-41d: 刷新改变了资源: " + JSON.stringify({ before: before, after: after }));
    // config.outTime 在刷新时被 pagehide 一侧改写成新的「离开时刻」（实测 +4979ms），这本身是符合设计的；
    // 关键是不能被回退成 65 分钟前那个离开时刻，否则同一段离开就会再次发奖。
    api.log("idem-41d-outTime before=" + before.outTime + " after=" + after.outTime + " movedMs=" + (Number(after.outTime) - Number(before.outTime)) + " elapsedSec=" + Math.round((Date.now() - Number(after.outTime)) / 1000));
    if (Number(after.outTime) === Number(before.outTime)) throw new Error("offline-idem-41d: 刷新后 config.outTime 没被更新（预期写成新的离开时刻）");
    if (!(Date.now() - Number(after.outTime) < 60000)) throw new Error("offline-idem-41d: 刷新后 config.outTime 是旧的离开时刻（会被判定为又离线了一段）: " + after.outTime);
    // 再派一次「回到前台」：仍是同一段离开，必须不再补发
    await api.eval(EXPR_DISPATCH_VIS);
    await api.sleep(900);
    const after2 = JSON.parse(await api.eval(EXPR_OFFLINE_COUNT));
    api.log("idem-41d-after-vis " + JSON.stringify(after2));
    if (after2.windows !== 0) throw new Error("offline-idem-41d: reload 后再派 visibilitychange 又补发了离线窗: " + after2.windows);
    if (Number(after2.sy) !== Number(before.sy) || Number(after2.d) !== Number(before.d)) throw new Error("offline-idem-41d: reload 后再派 visibilitychange 改了资源（重复发奖）: " + JSON.stringify({ before: before, after: after2 }));
    const res = await api.cleanShot("41d-offline-after-reload.png");
    const vis = (res.read && res.read.visible) || {};
    const res5 = vis.resources || {};
    const boot = vis.boot || {};
    api.log("idem-41d-frame resources=" + JSON.stringify(res5) + " hidden=" + JSON.stringify(vis.resourcesHidden) + " toast=" + vis.toastOnScreen + " boot=" + boot.id + " nav=" + boot.nav);
    const cells5 = ["gold", "diamond", "tuiyan", "shenyuan", "dazhenNum"];
    for (const k of cells5) if (!String(res5[k] == null ? "" : res5[k]).trim()) throw new Error("idem-41d: 资源条「" + k + "」这格是空的（5 格应全可读）");
    if (!Array.isArray(vis.resourcesHidden) || vis.resourcesHidden.length !== 0) throw new Error("idem-41d: 资源条被遮挡 resourcesHidden=" + JSON.stringify(vis.resourcesHidden));
    if (!boot.id || boot.id !== reload.after.id || boot.nav !== "reload") throw new Error("idem-41d: 帧不是 reload 后的新加载: " + JSON.stringify(boot));
  } },
]});

// ================= 返工⑥：同一浏览器会话内的完整连续链 =================
scenarios.push({ name: "chain", url: PAGE + "app.html?case=chain", steps: [
  { fn: async function (api) {
    const ev = api.eval, shot = api.shot, slp = api.sleep;
    const SAVE = "(() => { var o={}; for (var i=0;i<localStorage.length;i++){ var k=localStorage.key(i)||''; if(k.indexOf('xxsj_')===0){ try{o[k.slice(5)]=JSON.parse(localStorage.getItem(k));}catch(e){} } } return o; })()";
    const T = function (id) { return "document.querySelector('[data-testid=\"" + id + "\"]')"; };
    const waitFor = async function (expr, timeout) {
      const deadline = Date.now() + (timeout || 20000);
      while (Date.now() < deadline) { if (await ev(expr) === true) return true; await slp(150); }
      return false;
    };
    const clickT = async function (id) {
      return await ev("(() => { var b=" + T(id) + "; if(!b) return 'NO'; b.click(); return 'clicked'; })()");
    };
    const clickSel = async function (sel) {
      return await ev("(() => { var b=document.querySelector(" + JSON.stringify(sel) + "); if(!b) return 'NO'; b.click(); return 'clicked'; })()");
    };
    const dateOf = async function () {
      const t = await ev("((" + T("date-display") + ")||{}).textContent||''");
      const nums = ((t || "").match(/\d+/g) || []).map(Number);
      if (nums.length < 3) return null;
      return { y: nums[0], month: nums[1], day: nums[2], total: (nums[0] - 1) * 12 + nums[1], text: t };
    };
    const DISMISS = "(() => { var out=''; var nf=" + T("window-close-shell.newFeature") + "; if(nf){nf.click(); out+='newFeature ';} var ol=" + T("btn-offline-later") + "; if(ol){ol.click(); out+='offline ';} var zy=" + T("window-roster.zhuyan") + "; if(zy){ var zb=[].slice.call(zy.querySelectorAll('button')).filter(function(x){return /不驻颜|关窗待续/.test(x.textContent||'');})[0]; if(zb){zb.click(); out+='zhuyan ';} } var l=" + T("guide-layer") + "; if(l && l.getAttribute('data-guide-group')!=='1'){ var sb=" + T("guide-skip") + "; if(sb){sb.click(); out+='guideSkip ';} } var p=" + T("event-popup") + "; if(p){ var btns=[].slice.call(p.querySelectorAll('button')).filter(function(b){return !b.disabled;}); var opts=btns.filter(function(b){var t=(b.textContent||'').trim(); return t!=='关闭' && t!=='×';}); if(opts.length){ var pri=['依礼成婚','大宴宾朋']; var pick=null; for(var i=0;i<pri.length;i++){ pick=opts.filter(function(b){return (b.textContent||'').indexOf(pri[i])>=0;})[0]; if(pick) break; } if(!pick) pick=opts[0]; pick.click(); out+='eventOpt ';} else { var c=btns.filter(function(b){return (b.textContent||'').trim()==='关闭';})[0]; if(c){c.click(); out+='eventClose ';} } } return out; })()";
    const dismiss = async function () { return await ev(DISMISS); };
    // C7/C10 的遮挡源是「结算后仍停在事件窗」：先关闭/完成挡住的事件，再拍被测窗口。
    const CLOSE_POPUP = "(() => { var p=" + T("event-popup") + "; if(!p) return 'none'; var bs=[].slice.call(p.querySelectorAll('button')); var c=bs.filter(function(b){var t=(b.textContent||'').trim(); return t==='关闭'||t==='×';})[0]; if(c){c.click(); return 'closed';} return 'no-close'; })()";
    const closeToasts = "(() => { var bs=[].slice.call(document.querySelectorAll('[data-testid=\"feedback-toast-close\"]')); bs.forEach(function(b){ b.click(); }); return bs.length; })()";
    const pauseNow = async function () { return await ev("(() => { var b=" + T("btn-time-pause") + "; if(!b) return 'NO'; if((b.textContent||'').indexOf('暂停')>=0){ b.click(); return 'paused'; } return 'already-paused'; })()"); };
    const resumeNow = async function () { return await ev("(() => { var b=" + T("btn-time-pause") + "; if(!b) return 'NO'; if((b.textContent||'').indexOf('继续')>=0){ b.click(); return 'resumed'; } return 'already-running'; })()"); };
    const clearPopups = async function () {
      for (let i = 0; i < 12; i++) {
        const cr = await ev(CLOSE_POPUP);
        if (cr === 'none') return true;
        if (cr === 'no-close') await dismiss();
        await slp(250);
      }
      return (await ev("!!(" + T("event-popup") + ")")) !== true;
    };
    // 先暂停再读数+截图：防止两次 CDP 调用之间时间又推进一天（53b 曾出现图 1/25、读数 1/24）。
    const stableShot = async function (file) {
      await pauseNow();
      await slp(420);
      const clean = await clearPopups();
      await ev(closeToasts);
      await slp(160);
      await ev(closeToasts);
      if (!clean || (await ev("!!(" + T("event-popup") + ")")) === true) throw new Error("shot blocked by event popup: " + file);
      await shot(file);
      await resumeNow();
      await slp(120);
    };
    const membersOf = async function () { return JSON.parse(await ev("(() => { var o=" + SAVE + "; return JSON.stringify(Object.keys(o.roleInfo1.objs).length); })()")); };
    // ---- 1) 开局三页（真实向导） ----
    await waitFor("!!(" + T("wizard-next") + ")", 30000);
    await shot("C1-chain-wizard-1.png");
    await clickT("wizard-next");
    await waitFor("!!document.querySelector('[data-guide-id=\"wizard-next-gen\"]')", 15000);
    await shot("C1b-chain-wizard-2.png");
    await clickSel('[data-guide-id="wizard-next-gen"]');
    await waitFor("!!document.querySelector('[data-guide-id=\"wizard-totem\"]')", 15000);
    await shot("C2-chain-wizard-3.png");
    await clickSel('[data-guide-id="wizard-totem"]');
    // ---- 2) 开局引导组1：逐步点到消失 ----
    await waitFor("!!(" + T("guide-layer") + ")", 20000);
    await shot("C3-chain-guide1-step1.png");
    for (let i = 0; i < 16; i++) {
      const ok = await ev("(() => { var b=" + T("guide-next") + "; if(!b) return false; b.click(); return true; })()");
      if (!ok) break;
      await slp(200);
    }
    await slp(600);
    const g1 = await ev("(() => { var o=" + SAVE + "; return JSON.stringify({guideId:o.config.guideId, members:Object.keys(o.roleInfo1.objs).length}); })()");
    api.log("group1 done " + g1);
    await shot("C4-chain-guide1-done.png");
    // ---- 3) 婚育：真实缘分事件 → 真实婚礼结算（成员 +1）----
    const membersBefore = await membersOf();
    let married = false;
    for (let attempt = 0; attempt < 4 && !married; attempt++) {
      const emitted = await ev("window.__p3EmitFate ? window.__p3EmitFate() : 'NO HOOK'");
      api.log("fate emit " + emitted + " attempt " + attempt);
      await waitFor("!!(" + T("event-popup") + ")", 8000);
      await slp(500);
      if (attempt === 0) await shot("C5-chain-fate-window.png");
      for (let step = 0; step < 3; step++) {
        await ev("(() => { var l=" + T("guide-layer") + "; if(!l) return 'no-guide'; if(l.getAttribute('data-guide-group')==='2'){ var b=" + T("guide-skip") + "; if(b){b.click(); return 'skip2';} } return 'g'; })()");
        await slp(200);
        const st = await ev("(() => { var p=" + T("event-popup") + "; if(!p) return 'NO POPUP'; var opts=[].slice.call(p.querySelectorAll('button')).filter(function(b){return !b.disabled;}); var optBtns=opts.filter(function(b){var t=(b.textContent||'').trim(); return t!=='关闭' && t!=='×';}); if(optBtns.length){ var txt=optBtns.map(function(b){return b.textContent||'';}).join('|'); var isWed=/大宴宾朋|依礼成婚/.test(txt); var pick=null; if(isWed){ pick=optBtns.filter(function(b){return (b.textContent||'').indexOf('依礼成婚')>=0;})[0] || optBtns.filter(function(b){return (b.textContent||'').indexOf('大宴宾朋')>=0;})[0] || optBtns[0]; } else { pick=optBtns[" + (attempt % 2) + "] || optBtns[0]; } pick.click(); return 'picked:'+(pick.textContent||'').slice(0,14); } var c=opts.filter(function(b){return (b.textContent||'').trim()==='关闭';})[0]; if(c){ c.click(); return 'closed'; } return 'nothing'; })()");
        api.log("fate step " + step + " -> " + st);
        await slp(600);
        const nowMembers = await membersOf();
        if (nowMembers > membersBefore) { married = true; break; }
        if (String(st).indexOf("closed") === 0) break;
      }
      if (!married) {
        await ev("(() => { var p=" + T("event-popup") + "; if(!p) return 'none'; var c=[].slice.call(p.querySelectorAll('button')).filter(function(b){return (b.textContent||'').trim()==='关闭';})[0]; if(c){c.click(); return 'closed';} return 'no-close'; })()");
        await slp(400);
      }
    }
    const membersAfterMarriage = await membersOf();
    api.log("marriage result married=" + married + " members " + membersBefore + " -> " + membersAfterMarriage);
    await api.cleanShot("C6-chain-married.png");
    // 婚礼结算窗仍停在事件层：先清干净，产业窗的一键安排结果才不会被它盖住。
    await clearPopups();
    // ---- 4) 产业：真实一键安排（写入存档）----
    await clickT("feature-economy.estate");
    await waitFor("!!(" + T("window-economy.estate") + ")", 15000);
    await slp(400);
    const est = await ev("(() => { var w=" + T("window-economy.estate") + "; if(!w) return 'NO WINDOW'; var b=[].slice.call(w.querySelectorAll('button')).filter(function(x){return (x.textContent||'').indexOf('一键安排')>=0;})[0]; if(!b) return 'NO BUTTON'; b.click(); return 'assigned'; })()");
    api.log("estate " + est);
    await slp(600);
    await stableShot("C7-chain-estate.png");
    if ((await ev("!!(" + T("window-economy.estate") + ")")) !== true) throw new Error("C7: estate window not visible");
    await clickT("window-close-economy.estate");
    await slp(400);
    // ---- 5) 战斗：真实战斗窗（真实成员四维）+ 跳过 ----
    const bEm = await ev("window.__p3EmitBattle ? window.__p3EmitBattle() : 'NO HOOK'");
    api.log("battle emit " + bEm);
    await waitFor("!!(" + T("window-battle.zhandou") + ")", 15000);
    await dismiss();
    await slp(500);
    await ev("(() => { var w=" + T("window-battle.zhandou") + "; if(!w) return 'NO'; var b=[].slice.call(w.querySelectorAll('button')).filter(function(x){return (x.textContent||'').trim()==='开战';})[0]; if(!b) return 'NO START'; b.click(); return 'started'; })()");
    await slp(900);
    await shot("C8-chain-battle.png");
    await ev("(() => { var b=" + T("battle-skip") + "; if(!b) return 'NO SKIP'; b.click(); return 'skipped'; })()");
    await slp(800);
    const battleRes = await ev("JSON.stringify(window.__p3BattleFinish || null)");
    api.log("battle finish " + battleRes);
    for (let bi = 0; bi < 8; bi++) { await dismiss(); await slp(250); if (await ev("!!(" + T("window-battle.zhandou") + ")") === true) break; }
    await shot("C9-chain-battle-done.png");
    await ev("(() => { var w=" + T("window-battle.zhandou") + "; if(!w) return 'NO'; var b=[].slice.call(w.querySelectorAll('button')).filter(function(x){return (x.textContent||'').trim()==='关闭';})[0]; if(!b) return 'NO CLOSE'; b.click(); return 'closed'; })()");
    await slp(400);
    // ---- 6) 真实推进到 50 月（中后期系统解锁），20 月时买加速 ----
    await ev("(() => { var b=" + T("btn-time-pause") + "; if(!b) return 'NO'; if((b.textContent||'').indexOf('继续')>=0) b.click(); return 'running'; })()");
    let bought = false, guard = 0;
    const waitStart = Date.now();
    while (true) {
      const d = await dateOf();
      if (d && d.total >= 50) break;
      await dismiss();
      const q = await ev("(() => { var o=" + SAVE + "; return o.infoOt.qTime; })()");
      if (!bought && d && d.total >= 20 && !(q > 0)) {
        await clickT("feature-shell.jiasu");
        await slp(600);
        const r = await ev("(() => { var w=" + T("window-shell.jiasu") + "; if(!w) return 'NO WINDOW'; var bs=[].slice.call(w.querySelectorAll('button')).filter(function(b){return !b.disabled && (b.textContent||'').indexOf('开启加速')>=0;}); if(!bs[0]) return 'NO BUY'; bs[0].click(); return 'bought'; })()");
        api.log("accel buy at " + JSON.stringify(d) + " -> " + r);
        await slp(600);
        await stableShot("C10-chain-accel-bought.png");
        if ((await ev("!!(" + T("window-shell.jiasu") + ")")) !== true) throw new Error("C10: jiasu window not visible");
        await clickT("window-close-shell.jiasu");
        await slp(400);
        bought = true;
      }
      guard += 1;
      if (guard % 30 === 0) api.log("waiting months=" + (d ? d.total : "?") + " q=" + q);
      if (Date.now() - waitStart > 600000) { api.log("TIMEOUT months at " + JSON.stringify(d)); break; }
      await slp(350);
    }
    const reached = await dateOf();
    api.log("time reach " + JSON.stringify(reached));
    // ---- 7) 中后期系统：排名（lz_open 100005，50 月解锁）真实窗口 ----
    await dismiss();
    await slp(500);
    let iconHas = false;
    for (let ui = 0; ui < 40; ui++) { await dismiss(); iconHas = await ev("(() => { var o=" + SAVE + "; return (o.base.openIcon||[]).indexOf(100005)>=0; })()"); if (iconHas === true) break; await slp(300); }
    api.log("paiming unlocked " + iconHas);
    await dismiss();
    await slp(500);
    await waitFor("!!(" + T("feature-paiming.panel") + ")", 12000);
    await clickT("feature-paiming.panel");
    await waitFor("!!(" + T("window-paiming.panel") + ")", 15000);
    await slp(500);
    await stableShot("C11-chain-paiming.png");
    await clickT("window-close-paiming.panel");
    await slp(400);
    // ---- 8) 暂停 → 独立读取 localStorage 与页面 → reload → 继续 ----
    const pauseIt = async function () {
      return await ev("(() => { var b=" + T("btn-time-pause") + "; if(!b) return 'NO'; if((b.textContent||'').indexOf('暂停')>=0){ b.click(); return 'paused'; } return 'already-paused'; })()");
    };
    await pauseIt();
    await slp(700);
    // 暂停后仍可能有上一 tick 已排队的随机事件/新功能窗冒出来（会盖住被测画面）：
    // 循环清到彻底干净再读数与截图（只清壳层弹窗，不动被测窗口）。
    const clearAllModals = async function () {
      for (let ci = 0; ci < 14; ci++) {
        await dismiss();
        // toast 是页面反馈不是被测内容：截图前关掉，避免暂停/刷新两帧被时序性提示污染（读数本就不含它）。
        await ev("(() => { var bs=[].slice.call(document.querySelectorAll('[data-testid=\"feedback-toast-close\"]')); bs.forEach(function(b){ b.click(); }); return bs.length; })()");
        const dirty = await ev("(!!(" + T("event-popup") + ") || !!(" + T("window-close-shell.newFeature") + ") || !!(" + T("offline-window") + "))");
        if (dirty !== true) break;
        await slp(350);
      }
    };
    const readAll = async function () {
      const page = await api.evaluate(READ_EXPR);
      const v = page && page.value ? page.value : null;
      const save = JSON.parse(await ev("JSON.stringify(" + SAVE + ")"));
      const d = await dateOf();
      return {
        date: d,
        page: {
          dateText: v && v.visible && v.visible.window ? v.visible.window.date : null,
          resources: v && v.visible ? v.visible.resources : null,
          guide: v && v.visible ? v.visible.guide : null,
          accel: v && v.visible ? v.visible.accel : null,
        },
        save: {
          date: { y: save.base.year, month: save.base.month, day: save.base.day },
          gold: Math.floor(save.base.gold), diamond: Math.floor(save.base.diamond),
          tuiyan: Math.floor(save.base.tuiyan), shenyuan: Math.floor(save.base.shenyuan),
          members: Object.keys(save.roleInfo1.objs).length,
          guideId: save.config.guideId,
          yindao: [save.yindao.yindao2, save.yindao.yindao3, save.yindao.yindao4, save.yindao.yindao5, save.yindao.yindao6],
          qTime: Math.floor(save.infoOt.qTime), openIcon: (save.base.openIcon || []).slice(),
        },
      };
    };
    await clearAllModals();
    const before = await readAll();
    await shot("C12-chain-before-reload.png");
    await api.reload();
    await waitFor("!!(" + T("feature-cultivation.gongfa") + ")", 30000);
    await slp(1500);
    await clearAllModals();
    const after = await readAll();
    await shot("C13-chain-after-reload.png");
    const eq = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };
    const checks = {
      date: eq(before.save.date, after.save.date),
      gold: before.save.gold === after.save.gold,
      diamond: before.save.diamond === after.save.diamond,
      tuiyan: before.save.tuiyan === after.save.tuiyan,
      shenyuan: before.save.shenyuan === after.save.shenyuan,
      members: before.save.members === after.save.members,
      guideId: before.save.guideId === after.save.guideId,
      yindao: eq(before.save.yindao, after.save.yindao),
      qTime: before.save.qTime === after.save.qTime,
      openIcon: eq(before.save.openIcon, after.save.openIcon),
    };
    // reload 后先清掉可能新开的模态（新功能弹窗/离线/驻颜/隐藏引导/事件弹窗），再点继续并持续清窗等到日期前进
    for (let ci = 0; ci < 60; ci++) {
      await dismiss();
      await ev("(() => { var b=" + T("btn-time-pause") + "; if(!b) return 'NO'; if((b.textContent||'').indexOf('继续')>=0) b.click(); return 'tick'; })()");
      const rd = await dateOf();
      if (rd && before.date && (rd.total * 30 + rd.day) > (before.date.total * 30 + before.date.day)) break;
      await slp(250);
    }
    await pauseIt();
    await slp(500);
    const resumed = await dateOf();
    await shot("C14-chain-after-continue.png");
    const continueAdvanced = !!(resumed && before.date && (resumed.total * 30 + resumed.day) > (before.date.total * 30 + before.date.day));
    api.writeJson("chain-compare.json", {
      generatedAt: new Date().toISOString(),
      note: "同一浏览器会话连续链：开局→引导→婚育→产业→战斗→推进至50月(含20月买加速)→排名→暂停→reload→继续；before/after 各自独立读取 localStorage 与页面。",
      checks: checks,
      continueAdvanced: continueAdvanced,
      before: before,
      after: after,
      resumedDate: resumed,
      battle: JSON.parse(battleRes || "null"),
      married: married,
      membersBeforeMarriage: membersBefore,
      membersAfterMarriage: membersAfterMarriage,
    });
    api.log("CHAIN CHECKS " + JSON.stringify(checks) + " continueAdvanced=" + continueAdvanced);
    if (!checks.date || !checks.members || !checks.guideId || !checks.qTime) throw new Error("chain compare failed: " + JSON.stringify(checks));
    if (!married) throw new Error("chain marriage did not complete");
    if (!continueAdvanced) throw new Error("chain continue did not advance date");
  } },
]});


const only = process.argv[2];
const runList = only ? scenarios.filter(function (s) { return s.name === only; }) : scenarios;
if (runList.length === 0) { console.error("unknown scenario: " + only); process.exit(2); }
const port = 9343;
const profile = (process.env.TEMP || ".") + "\\xxsj-p3-cdp";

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
  // P3 §8.2：落盘控制台/异常与网络请求证据（只记摘要，不记请求体）。
  await call("Log.enable", {}).catch(function () {});
  await call("Network.enable", {}).catch(function () {});
  const consoleEntries = [];
  const netEntries = [];
  ws.addEventListener("message", function (ev) {
    var msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (!msg.method) return;
    if (msg.method === "Runtime.consoleAPICalled") {
      var p = msg.params || {};
      var text = (p.args || []).map(function (a) { return a.value !== undefined ? String(a.value) : (a.description || a.type || ""); }).join(" ").slice(0, 200);
      consoleEntries.push({ level: p.type || "log", text: text });
    } else if (msg.method === "Runtime.exceptionThrown") {
      var d = (msg.params || {}).exceptionDetails || {};
      consoleEntries.push({ level: "exception", text: String((d.exception && (d.exception.description || d.exception.value)) || d.text || "").slice(0, 300) });
    } else if (msg.method === "Log.entryAdded") {
      var en = (msg.params || {}).entry || {};
      consoleEntries.push({ level: en.level || "log", text: String(en.text || "").slice(0, 200) });
    } else if (msg.method === "Network.requestWillBeSent") {
      var rq = (msg.params || {}).request || {};
      netEntries.push({ url: String(rq.url || "").slice(0, 300), method: rq.method || "GET" });
    } else if (msg.method === "Network.responseReceived") {
      var rs = (msg.params || {}).response || {};
      if (Number(rs.status) >= 400) {
        consoleEntries.push({ level: "http" + rs.status, text: String(rs.url || "").slice(0, 240) });
      }
    }
  });
  // reload/navigate 期间 target 会短暂不可求值（Inspected target navigated or closed），
  // 这类瞬时错误必须重试，否则整条链在 reload 后第一步就断（曾导致全量 suite 中途退出）。
  const evaluate = async function (expr) {
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        const r = await call("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
        return r.result || {};
      } catch (e) {
        const msg = String(e && e.message ? e.message : e);
        if (!/navigated or closed|Cannot find context|Execution context was destroyed/i.test(msg)) throw e;
        await sleep(250);
      }
    }
    throw new Error("evaluate: target never became available");
  };

  // ---------- P3 §8.2 触控取证：CDP 触摸事件（真实 touchstart/move/end，不是改视口） ----------
  const tidExpr = function (id) {
    return "(() => [].slice.call(document.querySelectorAll('[data-testid]')).filter(function(e){return e.getAttribute('data-testid')===" + JSON.stringify(id) + ";})[0] || null)()";
  };
  const centerOf = async function (expr) {
    const r = await evaluate("(() => { var el=" + expr + "; if(!el) return null; el.scrollIntoView({block:'center',inline:'center'}); var b=el.getBoundingClientRect(); var x=b.left+b.width/2, y=b.top+b.height/2; x=Math.min(Math.max(x,6),innerWidth-6); y=Math.min(Math.max(y,6),innerHeight-6); return {x:x,y:y,w:b.width,h:b.height}; })()");
    return r.value || null;
  };
  const touch = function (type, points) { return call("Input.dispatchTouchEvent", { type: type, touchPoints: points || [] }); };
  const tpoint = function (x, y, id) { return { x: x, y: y, id: id, radiusX: 2, radiusY: 2, force: 1 }; };
  const viewportSize = async function () {
    const r = await evaluate("({w:innerWidth,h:innerHeight})");
    return r.value || { w: 0, h: 0 };
  };
  const doTap = async function (expr, label) {
    const c = await centerOf(expr);
    if (!c) return "NO " + label;
    await touch("touchStart", [tpoint(c.x, c.y, 1)]);
    await sleep(70);
    await touch("touchEnd", []);
    await sleep(180);
    return "tap " + label + " @" + Math.round(c.x) + "," + Math.round(c.y);
  };

  // 合并而非覆盖：分场景单独跑时保留其它场景的读数（全量跑时同名条目被替换）。

  // ---------- 截图前清场（cleanShot 的三件事，均可单独复用） ----------
  /**
   * 关掉所有 toast 并轮询等数量归零（最多约 4 秒，每 100ms 一次）。
   * toast 驻留 3000ms（src/ui/feedback/store.ts 的 TOAST_DURATION_MS），压在顶部资源条上会把
   * 第 4/5 格（神源、黑曜宝玉）挡住 —— 读数里有值但图上没字，证据就不成立。返回值＝剩余 toast 数。
   */
  const closeToastsAndWait = async function () {
    const first = await evaluate(TOAST_COUNT_EXPR);
    let count = typeof first.value === "number" ? first.value : 0;
    for (let i = 0; i < 40 && count > 0; i++) {
      await evaluate(TOAST_CLOSE_EXPR);
      await sleep(100);
      const r = await evaluate(TOAST_COUNT_EXPR);
      count = typeof r.value === "number" ? r.value : 0;
    }
    return count;
  };
  /**
   * 鼠标移到 (1,1) 空白处：title 悬浮提示是浏览器原生层，DOM 里删不掉，只能把指针挪开目标；
   * 否则鼠标停在资源条/按钮上时，悬浮提示同样会盖住被读的数值。
   * CDP 的 type 取值是 mouseMoved（不是 mousemove）。
   */
  const neutralMouse = async function () {
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1, button: "none", buttons: 0 }).catch(function () {});
    await sleep(120);
  };
  /** 稳定签名：资源条五个 chip + 日期 + 焦点窗口 + 家谱缩放 + 引导步，用来判定画面没有在中途重渲染。 */
  const stableKey = function (v) {
    if (!v || !v.visible) return "null";
    const res = v.visible.resources || {};
    const guide = v.visible.guide || {};
    return JSON.stringify({
      r: [res.gold, res.diamond, res.tuiyan, res.shenyuan, res.dazhenNum],
      d: v.visible.window && v.visible.window.date,
      w: v.windowTestId,
      s: v.visible.scaleValue,
      m: v.visible.mapScale,
      g: guide.active ? String(guide.group) + "/" + String(guide.step) : "",
    });
  };
  /** 连续两次读数完全一致才返回；tries 次内不稳定返回 ok:false（是否抛错交给调用方）。 */
  const stableRead = async function (tries, gapMs) {
    const max = tries || 12;
    let prevValue = null;
    let prevKey = "";
    for (let i = 0; i < max; i++) {
      const r = await evaluate(READ_EXPR);
      const key = stableKey(r.value);
      if (prevValue !== null && key === prevKey) return { ok: true, attempts: i, read: r.value, key: key };
      prevValue = r.value || null;
      prevKey = key;
      await sleep(gapMs || 120);
    }
    return { ok: false, attempts: max, read: prevValue, key: prevKey };
  };
  let prev = { scenarios: [] };
  try { prev = JSON.parse(readFileSync(OUT + "readings.json", "utf8")); } catch (e) { /* 首次运行无旧文件 */ }
  const out = { generatedAt: new Date().toISOString(), page: PAGE, scenarios: [] };
  const runStart = Date.now();
  for (const sc of runList) {
    const rec = { name: sc.name, url: sc.url, shots: [], log: [] };
    activeLog = rec.log;
    activeLog.push("scenario " + sc.name + " start");
    consoleEntries.length = 0;
    netEntries.length = 0;
    // 单个场景失败不终止整轮：失败原样写进 rec.error（断言不为通过让步，报告按失败如实列出），
    // 其余场景继续跑完，这样「全量」才是一轮跑出来的，而不是拼几次单跑。
    try {
    if (sc.viewport) {
      await call("Emulation.setDeviceMetricsOverride", { width: sc.viewport.w, height: sc.viewport.h, deviceScaleFactor: 1, mobile: sc.viewport.w <= 768 });
      // 手机/平板场景打开触摸模拟；touch=true 的场景后续用 Input.dispatchTouchEvent 真点按。
      await call("Emulation.setTouchEmulationEnabled", { enabled: sc.viewport.touch === true, maxTouchPoints: 5 }).catch(function () {});
      rec.log.push("viewport " + sc.viewport.w + "x" + sc.viewport.h + (sc.viewport.touch ? " touch" : ""));
    } else {
      await call("Emulation.clearDeviceMetricsOverride", {});
      await call("Emulation.setTouchEmulationEnabled", { enabled: false }).catch(function () {});
    }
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
      // reload 步：走真 reload（bootId 变化 + readyState=complete 双判据，失败即抛）。
      if (step.reload) { await reloadPage({ call: call, evaluate: evaluate, sleep: sleep }, sc.name); continue; }
      if (step.fn) {
        // 复杂场景（连续链）：Node 侧脚本驱动，内置 shot()/eval()/sleep()，读数与截图仍走同一 READ_EXPR。
        const api = {
          call,
          sleep,
          evaluate,
          log: function (text) { rec.log.push(String(text)); },
          eval: async function (expr) { const r = await evaluate(expr); rec.log.push("eval -> " + JSON.stringify(r)); return r.value; },
          hasTid: async function (id) { const r = await evaluate("(() => !!(" + tidExpr(id) + "))()"); return r.value === true; },
          transformOf: async function (id) { const r = await evaluate("(() => { var el=" + tidExpr(id) + "; return el?getComputedStyle(el).transform:''; })()"); return r.value || ""; },
          fitCheck: async function (id) {
            const r = await evaluate("(() => { var el=" + tidExpr(id) + "; if(!el) return null; var b=el.getBoundingClientRect(); return {left:b.left,top:b.top,right:b.right,bottom:b.bottom,w:b.width,h:b.height,vw:innerWidth,vh:innerHeight}; })()");
            const v = r.value;
            if (!v) throw new Error("fitCheck missing: " + id);
            if (v.left < -1 || v.top < -1 || v.right > v.vw + 1 || v.bottom > v.vh + 1) throw new Error("fitCheck out of viewport: " + id + " " + JSON.stringify(v));
            return v;
          },
          tapTid: async function (id) { return await doTap(tidExpr(id), id); },
          tapText: async function (text) {
            return await doTap("(() => [].slice.call(document.querySelectorAll('button')).filter(function(b){return (b.textContent||'').indexOf(" + JSON.stringify(text) + ")>=0;})[0] || null)()", "text:" + text);
          },
          clickTid: async function (id) { const r = await evaluate("(() => { var el=" + tidExpr(id) + "; if(!el) return 'NO'; el.click(); return 'clicked'; })()"); return r.value; },
          clickText: async function (text) { const r = await evaluate("(() => { var b=[].slice.call(document.querySelectorAll('button')).filter(function(x){return (x.textContent||'').indexOf(" + JSON.stringify(text) + ")>=0;})[0]; if(!b) return 'NO'; b.click(); return 'clicked'; })()"); return r.value; },
          dragTid: async function (id, dx, dy, steps) {
            const c = await centerOf(tidExpr(id));
            if (!c) return "NO " + id;
            const n = steps || 6;
            await touch("touchStart", [tpoint(c.x, c.y, 1)]);
            for (let i = 1; i <= n; i++) { await touch("touchMove", [tpoint(c.x + dx * i / n, c.y + dy * i / n, 1)]); await sleep(35); }
            await touch("touchEnd", []);
            await sleep(220);
            return "drag " + id + " " + dx + "," + dy;
          },
          emptySpan: async function (id, gap) {
            const r2 = await evaluate("(() => { var m=" + tidExpr(id) + "; if(!m) return null; var b=m.getBoundingClientRect(); var g=" + Number(gap) + "; var ok=function(x,y){ var el=document.elementFromPoint(x,y); return !!el && m.contains(el) && !el.closest('button') && !el.closest('input'); }; for (var yy=b.top+30; yy<b.bottom-24; yy+=8){ for (var xx=b.left+g/2+6; xx<b.right-g/2-6; xx+=8){ if (ok(xx-g/2,yy) && ok(xx+g/2,yy)) return {x:xx,y:yy}; } } return null; })()");
            return r2.value || null;
          },
          pinchAt: async function (x, y, fromGap, toGap, steps) {
            const n = steps || 8;
            const pts = function (g) { return [tpoint(x - g / 2, y, 1), tpoint(x + g / 2, y, 2)]; };
            await touch("touchStart", pts(fromGap));
            for (let i = 1; i <= n; i++) { await touch("touchMove", pts(fromGap + (toGap - fromGap) * i / n)); await sleep(40); }
            await touch("touchEnd", []);
            await sleep(260);
            return "pinchAt " + Math.round(x) + "," + Math.round(y) + " " + fromGap + "->" + toGap;
          },
          dragAt: async function (x, y, dx, dy, steps) {
            const n = steps || 6;
            await touch("touchStart", [tpoint(x, y, 1)]);
            for (let i = 1; i <= n; i++) { await touch("touchMove", [tpoint(x + dx * i / n, y + dy * i / n, 1)]); await sleep(35); }
            await touch("touchEnd", []);
            await sleep(220);
            return "dragAt " + Math.round(x) + "," + Math.round(y) + " " + dx + "," + dy;
          },
          pinchTid: async function (id, fromGap, toGap, steps) {
            const c = await centerOf(tidExpr(id));
            if (!c) return "NO " + id;
            const vp = await viewportSize();
            const gap = Math.max(fromGap, toGap);
            const x = Math.min(Math.max(c.x, gap / 2 + 4), vp.w - gap / 2 - 4);
            const n = steps || 8;
            const pts = function (g) { return [tpoint(x - g / 2, c.y, 1), tpoint(x + g / 2, c.y, 2)]; };
            await touch("touchStart", pts(fromGap));
            for (let i = 1; i <= n; i++) { await touch("touchMove", pts(fromGap + (toGap - fromGap) * i / n)); await sleep(40); }
            await touch("touchEnd", []);
            await sleep(260);
            return "pinch " + id + " " + fromGap + "->" + toGap;
          },
          shot: async function (file, focus) {
            if (focus) await evaluate("window.__p3FocusTid=" + JSON.stringify(focus));
            const read = await evaluate(READ_EXPR);
            const img = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
            if (focus) await evaluate("window.__p3FocusTid=''");
            writeFileSync(OUT + file, Buffer.from(img.data, "base64"));
            rec.shots.push({ file: file, read: read.value || read.error || null });
            rec.log.push("shot " + file + (focus ? " focus=" + focus : "") + bootTag(read.value));
          },
          /**
           * 带几何读数的取帧：READ_EXPR 与探针表达式放进**同一个** Runtime.evaluate 里求值
           * （同一次渲染状态、同一个 tick），探针结果挂到 read.visible.layoutProbe 再截图落盘。
           * 这样读数与 PNG 描述的是同一帧，不会出现「读数取完、截图前画面又走了一手」。
           * 探针是纯读数，不改 DOM；断言由调用方在 Node 侧 throw。
           */
          shotProbe: async function (file, probeExpr) {
            const expr = "(() => { var base = (" + READ_EXPR + "); var probe = (" + probeExpr + "); if (base && typeof base === 'object' && base.visible) base.visible.layoutProbe = probe; return base; })()";
            const read = await evaluate(expr);
            const img = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
            writeFileSync(OUT + file, Buffer.from(img.data, "base64"));
            const value = read.value || read.error || null;
            rec.shots.push({ file: file, read: value });
            const lp = (value && value.visible && value.visible.layoutProbe) || null;
            rec.log.push("shotProbe " + file + bootTag(value) + " probe=" + JSON.stringify(lp ? { body: lp.body, toolbarBtns: lp.toolbar ? lp.toolbar.buttons.length : 0, slotRows: (lp.slotRows || []).length } : lp));
            return lp;
          },
          // 自动推进的战斗帧：截图夹在两次读数之间，只有前后读数完全相同才落盘，
          // 否则说明画面在两次 CDP 调用之间又走了一手（20b 曾出现读数 3/10、图 4/10）。
          closeToasts: async function () {
            const r2 = await evaluate("(() => { var bs=[].slice.call(document.querySelectorAll('[data-testid=\"feedback-toast-close\"]')); bs.forEach(function(b){ b.click(); }); return bs.length; })()");
            return r2.value;
          },
          closeToastsAndWait: closeToastsAndWait,
          neutralMouse: neutralMouse,
          stableRead: stableRead,
          /**
           * 标准拍法：截图前先清掉一切临时遮挡，再在同一渲染状态里读数→截图。
           * 顺序固定：清场（关 toast + 移开鼠标）→ 等稳定（连续两次关键读数一致）→ 读 READ_EXPR
           * → captureScreenshot → 写 readings。读数时机与 shot 同语义（先读数后截图），只是前面多清了场。
           * toast 原文在清场**之前**采：承载「本条证据要证的结果」的 toast 靠 toastText 留证，
           * 图面则由关掉 toast 后的窗内完成态 + 资源条证明 —— 两处同时成立才算证据成立。
           * 返回 { toastText, read }，调用方可对 toastText 直接写 throw 断言。
           */
          cleanShot: async function (file, focus) {
            const toastSnap = await evaluate(TOAST_SNAP_EXPR);
            const toastText = ((toastSnap.value && toastSnap.value.texts) || []).join(" | ");
            const toastCount = (toastSnap.value && toastSnap.value.count) || 0;
            const remain = await closeToastsAndWait();
            rec.log.push("clean " + file + " toast(" + toastCount + ")=" + JSON.stringify(toastText) + " remain=" + remain);
            if (remain !== 0) throw new Error("cleanShot: toast 未清干净（remain=" + remain + "）: " + file);
            await neutralMouse();
            const stable = await stableRead(12, 120);
            if (!stable.ok) throw new Error("cleanShot: 画面在 " + stable.attempts + " 次读取内仍未稳定: " + file + " key=" + stable.key);
            if (focus) await evaluate("window.__p3FocusTid=" + JSON.stringify(focus));
            const read = await evaluate(READ_EXPR);
            const img = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
            if (focus) await evaluate("window.__p3FocusTid=''");
            writeFileSync(OUT + file, Buffer.from(img.data, "base64"));
            const value = read.value || read.error || null;
            if (value && typeof value === "object" && !Array.isArray(value)) value.toastText = toastText;
            rec.shots.push({ file: file, read: value });
            rec.log.push("cleanShot " + file + (focus ? " focus=" + focus : "") + " stableAttempts=" + stable.attempts + bootTag(value));
            return { toastText: toastText, read: value };
          },
          stableShot: async function (file) {
            const key = function (v) {
              return JSON.stringify(v && v.visible ? { b: v.visible.battle, d: v.visible.window && v.visible.window.date, r: v.visible.resources } : null);
            };
            for (let attempt = 0; attempt < 8; attempt++) {
              const a = await evaluate(READ_EXPR);
              const img = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
              const b = await evaluate(READ_EXPR);
              if (key(a.value) === key(b.value)) {
                writeFileSync(OUT + file, Buffer.from(img.data, "base64"));
                rec.shots.push({ file: file, read: a.value || null });
                rec.log.push("stable shot " + file + " attempt " + attempt);
                return;
              }
              rec.log.push("retry stable shot " + file + " attempt " + attempt);
              await sleep(260);
            }
            throw new Error("stableShot kept changing: " + file);
          },
          reload: async function (label) { return await reloadPage({ call: call, evaluate: evaluate, sleep: sleep }, label || rec.name); },
          writeJson: function (file, obj) { writeFileSync(OUT + file, JSON.stringify(obj, null, 2), "utf8"); rec.log.push("write " + file); },
          snapshotSave: async function () { return await snapshotSave({ evaluate: evaluate }); },
          diffSave: diffSave,
          bootId: async function () { const r = await evaluate(EXPR_BOOT); return (r.value && r.value.id) || ""; },
        };
        await step.fn(api);
        continue;
      }
      if (step.eval) {
        const r = await evaluate(step.eval);
        rec.log.push("eval -> " + JSON.stringify(r));
      }
      if (step.settle) await sleep(step.settle);
      if (step.shot) {
        if (step.focus) await evaluate("window.__p3FocusTid=" + JSON.stringify(step.focus));
        const read = await evaluate(READ_EXPR);
        const shot = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
        if (step.focus) await evaluate("window.__p3FocusTid=''");
        writeFileSync(OUT + step.shot, Buffer.from(shot.data, "base64"));
        rec.shots.push({ file: step.shot, read: read.value || read.error || null });
        rec.log.push("shot " + step.shot + (step.focus ? " focus=" + step.focus : ""));
      }
    }
    } catch (scErr) {
      rec.error = String((scErr && scErr.message) ? scErr.message : scErr);
      rec.log.push("SCENARIO FAILED: " + rec.error);
      console.error("SCENARIO FAILED [" + sc.name + "]: " + rec.error);
    }
    rec.console = consoleEntries.slice(0, 60);
    rec.network = {
      count: netEntries.length,
      hosts: Array.from(new Set(netEntries.map(function (n) { try { return new URL(n.url).host; } catch (e) { return n.url; } }))),
      external: netEntries.filter(function (n) { return !/^(127\.0\.0\.1|localhost)(:|$)/.test(n.url.replace(/^https?:\/\//, "")); }).map(function (n) { return n.url; }).slice(0, 20),
    };
    out.scenarios.push(rec);
  }
  const keep = (prev.scenarios || []).filter(function (s) { return !runList.some(function (r) { return r.name === s.name; }); });
  out.scenarios = keep.concat(out.scenarios); // _merge: 合并写回，单场景运行不覆盖全量读数
  writeFileSync(OUT + "readings.json", JSON.stringify(out, null, 2), "utf8");
  const failed = out.scenarios.filter(function (s) { return s.error; });
  console.log(JSON.stringify({
    elapsedSec: Math.round((Date.now() - runStart) / 1000),
    scenarios: out.scenarios.map(function (s) { return { name: s.name, shots: s.shots.length, error: s.error || "" }; }),
    failedCount: failed.length,
  }, null, 2));
  if (failed.length) console.error("THIS RUN HAS " + failed.length + " FAILED SCENARIO(S): " + failed.map(function (s) { return s.name; }).join(", "));
  ws.close();
  process.exitCode = failed.length ? 1 : 0;
}

main().then(function () { chrome.kill(); process.exit(process.exitCode || 0); })
  .catch(function (err) { console.error("FAILED: " + (err && err.message ? err.message : err)); chrome.kill(); process.exit(1); });
