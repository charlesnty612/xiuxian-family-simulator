/**
 * P3 页一老祖头像 · 真实浏览器取证（独立脚本，输出到 tests/evidence/p3/wizard-avatar/）。
 *
 * 为什么单开一份：既有的 first-entry.mjs 证的是「默认档会不会打开角色创建」，
 * 本条要证的是「页一有没有真实立绘、换一批换不换图、改名会不会换脸、手机窄屏会不会挤坏」，
 * 前提与读数项都不同，混在一份 readings.json 里无法区分。
 *
 * 读数纪律沿用 P3 口径：visible 段只写图上可见/可直接核对的值（含头像 src 与 naturalWidth，
 * 那是浏览器真实加载结果，不是猜测）；后台字段一律 invisible_ 前缀。
 *
 * 前置：vite dev 已在 127.0.0.1:5207 提供服务（本脚本不负责起服务）。
 * 用法：node tests/evidence/p3/wizard-avatar.mjs
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PAGE = "http://127.0.0.1:5207/tests/evidence/p3/app.html?case=first-entry";
const OUT = "D:/VibeCoding/MiniApp/修仙家族模拟器/miniapps/xiuxian-family/tests/evidence/p3/wizard-avatar/";
mkdirSync(OUT, { recursive: true });

/**
 * 页面侧读数。
 * 头像读数取 img.src / naturalWidth / complete：这三个都是浏览器真实加载结果，
 * 能区分「有 img 节点但图没加载出来（破图/空白）」与「真有立绘」。
 */
function readState() {
  var q = function (sel) { return document.querySelector(sel); };
  var qa = function (sel) { return [].slice.call(document.querySelectorAll(sel)); };
  var txt = function (el) { return el ? (el.textContent || "").replace(/\s+/g, " ").trim() : ""; };
  var wiz = q('[data-testid="window-roster.startWizard"]');
  var wizText = txt(wiz);
  var pageMatch = wizText.match(/第\s*(\d)\s*\/\s*3\s*页/);
  var img = q('.wx-wizard-portrait img');
  var portraitBox = q('.wx-wizard-portrait');
  var rect = function (el) {
    if (!el) return null;
    var r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), top: Math.round(r.top) };
  };
  var save = null;
  try {
    var raw = {};
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i) || "";
      if (k.indexOf("xxsj_") === 0) raw[k.slice(5)] = JSON.parse(localStorage.getItem(k) || "null");
    }
    save = raw;
  } catch (e) { save = null; }
  var members = 0;
  var jzId = 0;
  if (save) {
    members = save.roleInfo1 && save.roleInfo1.objs ? Object.keys(save.roleInfo1.objs).length : 0;
    jzId = save.shijiaInfo ? Number(save.shijiaInfo.jzId || 0) : 0;
  }
  var docEl = document.documentElement;
  return {
    visible: {
      wizardOpen: !!wiz,
      wizardPage: pageMatch ? Number(pageMatch[1]) : 0,
      // 立绘：节点在不在、图有没有真的加载出来、键是什么、渲染尺寸多少
      avatarPresent: !!img,
      avatarKey: img ? String(img.getAttribute("data-art-key") || "") : "",
      avatarSrc: img ? String(img.getAttribute("src") || "") : "",
      avatarComplete: img ? !!img.complete : false,
      avatarNaturalWidth: img ? Number(img.naturalWidth || 0) : 0,
      avatarNaturalHeight: img ? Number(img.naturalHeight || 0) : 0,
      avatarCurrentSrc: img ? String(img.currentSrc || "") : "",
      avatarBox: rect(img),
      portraitBox: rect(portraitBox),
      // 页面级横向溢出检查（§5.6）：scrollWidth 不得超视口
      docScrollWidth: docEl ? docEl.scrollWidth : 0,
      docClientWidth: docEl ? docEl.clientWidth : 0,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      // 页一属性表首行（证明立绘与属性同页）
      factsText: txt(q('.wx-wizard-facts')).slice(0, 160),
      // 本次加载身份：证明「换一批」是在同一页面内重抽，而不是整页重载
      boot: (function () {
        var e = null;
        try { e = performance.getEntriesByType("navigation")[0] || null; } catch (err) { e = null; }
        return { id: typeof window.__p3BootId === "string" ? window.__p3BootId : "", nav: e ? String(e.type || "") : "", ready: document.readyState };
      })(),
    },
    state: {
      invisible_jzId: jzId,
      invisible_members: members,
    },
  };
}
const READ_EXPR = "(" + readState.toString() + ")()";

const clickSel = function (sel) {
  return "(() => { var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return false; e.click(); return true; })()";
};

let seq = 0;
function rpc(ws, method, params) {
  return new Promise(function (resolve, reject) {
    const id = ++seq;
    const timer = setTimeout(function () { reject(new Error("cdp timeout: " + method)); }, 25000);
    const onMessage = function (ev) {
      const msg = JSON.parse(ev.data);
      if (msg.id !== id) return;
      clearTimeout(timer);
      ws.removeEventListener("message", onMessage);
      if (msg.error) reject(new Error(method + ": " + JSON.stringify(msg.error)));
      else resolve(msg.result);
    };
    ws.addEventListener("message", onMessage);
    ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
  });
}

async function main() {
  const port = 9361;
  const profile = mkdtempSync(join(tmpdir(), "xxsj-wizard-avatar-"));
  const chrome = spawn(CHROME, [
    "--headless=new", "--remote-debugging-port=" + port, "--user-data-dir=" + profile,
    "--no-first-run", "--no-default-browser-check", "--disable-gpu", "--window-size=1280,900", "about:blank",
  ], { stdio: "ignore" });

  let target = null;
  for (let i = 0; i < 60 && !target; i++) {
    try {
      const list = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
      target = list.find(function (t) { return t.type === "page" && t.webSocketDebuggerUrl; }) || null;
    } catch (e) { /* 等浏览器起来 */ }
    if (!target) await sleep(200);
  }
  if (!target) throw new Error("no chrome page target");

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(function (res, rej) {
    ws.addEventListener("open", function () { res(); }, { once: true });
    ws.addEventListener("error", function () { rej(new Error("ws error")); }, { once: true });
  });
  await rpc(ws, "Page.enable", {});
  await rpc(ws, "Runtime.enable", {});

  const consoleErrors = [];
  const requests = [];
  ws.addEventListener("message", function (ev) {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.method === "Runtime.exceptionThrown") {
      const d = (m.params && m.params.exceptionDetails) || {};
      consoleErrors.push(String((d.exception && (d.exception.description || d.exception.value)) || d.text || "").slice(0, 300));
    }
    if (m.method === "Network.requestWillBeSent") {
      const u = String((m.params && m.params.request && m.params.request.url) || "");
      if (u.indexOf("/assets/art/") >= 0) requests.push(u);
    }
  });
  await rpc(ws, "Network.enable", {});

  const evaluate = async function (expr) {
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        const r = await rpc(ws, "Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
        return (r && r.result) || {};
      } catch (e) {
        const msg = String((e && e.message) || e);
        if (!/navigated or closed|Cannot find context|Execution context was destroyed/i.test(msg)) throw e;
        await sleep(250);
      }
    }
    throw new Error("evaluate: target never became available");
  };
  const waitFor = async function (expr, timeout, label) {
    const deadline = Date.now() + (timeout || 20000);
    while (Date.now() < deadline) {
      const r = await evaluate(expr);
      if (r.value === true) return true;
      await sleep(150);
    }
    throw new Error("waitFor timeout: " + label);
  };

  const shots = [];
  const log = [];
  const shot = async function (file) {
    const read = await evaluate(READ_EXPR);
    const img = await rpc(ws, "Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    writeFileSync(OUT + file, Buffer.from(img.data, "base64"));
    const value = read.value || null;
    shots.push({ file: file, read: value });
    flush();
    log.push("shot " + file + " " + JSON.stringify((value && value.visible) || null));
    return value;
  };
  const fail = function (msg) { throw new Error(msg); };
  // 每帧后都把已拍读数落盘（中途失败时仍留有证据，不用重跑）。
  const flush = function () {
    try {
      writeFileSync(OUT + "progress.json", JSON.stringify({
        at: new Date().toISOString(),
        shots: shots.map(function (x) { return { file: x.file, visible: x.read && x.read.visible, state: x.read && x.read.state }; }),
        consoleErrors: consoleErrors,
      }, null, 2), "utf8");
    } catch (e) { /* 落盘失败不影响取证 */ }
  };

  const waitAvatarLoaded = async function (label) {
    await waitFor("(() => { var i = document.querySelector('.wx-wizard-portrait img'); return !!i && i.complete && i.naturalWidth > 0; })()", 20000, label);
  };

  // ============ 1) 原始默认档 → 页一必须带真实立绘 ============
  await rpc(ws, "Page.navigate", { url: PAGE });
  await waitFor("(() => !!document.querySelector('[data-testid=\"window-roster.startWizard\"]'))()", 30000, "默认档应打开开局向导");
  await waitAvatarLoaded("页一头像应真实加载");
  await sleep(600);
  let s = await shot("01-page1-avatar-default.png");
  if (!s.visible.wizardOpen) fail("01: 原始默认档没有打开角色创建");
  if (s.visible.wizardPage !== 1) fail("01: 首屏不是第 1 页: " + s.visible.wizardPage);
  if (!s.visible.avatarPresent) fail("01: 页一没有立绘节点（用户截图里就是这块空白）");
  if (!s.visible.avatarComplete || !(s.visible.avatarNaturalWidth > 0)) fail("01: 立绘节点在但图没加载出来（破图/空白）: naturalWidth=" + s.visible.avatarNaturalWidth);
  if (!/^sex[12]_stage[1-7]_v[123]$/.test(s.visible.avatarKey)) fail("01: 头像键不是角色头像: " + s.visible.avatarKey);
  if (s.visible.avatarSrc.indexOf("frame_popup") >= 0) fail("01: 头像用了通用占位图 frame_popup");
  if (!(s.visible.avatarBox && s.visible.avatarBox.w >= 64)) fail("01: 立绘渲染尺寸过小: " + JSON.stringify(s.visible.avatarBox));
  if (s.state.invisible_jzId !== 1) fail("01: 默认档 jzId 不是原值 1，取证页又手工改过: " + s.state.invisible_jzId);
  if (s.state.invisible_members !== 0) fail("01: 默认档居然有成员: " + s.state.invisible_members);
  const firstKey = s.visible.avatarKey;
  const firstSrc = s.visible.avatarSrc;
  const bootAtStart = s.visible.boot.id;

  // ============ 2) 换一批（第 1 次）→ 头像必须换图 ============
  const clickReroll = "(() => { var b=[].slice.call(document.querySelectorAll('button')).filter(function(x){return (x.textContent||'').trim()==='换一批';})[0]; if(!b) return false; b.click(); return true; })()";
  if (!(await evaluate(clickReroll)).value) fail("02: 页一「换一批」按钮找不到");
  await sysSleep(400);
  await waitAvatarLoaded("换一批后头像应真实加载");
  s = await shot("02-page1-avatar-reroll-1.png");
  if (!s.visible.avatarPresent) fail("02: 换一批后立绘消失了");
  if (s.visible.avatarKey === firstKey) fail("02: 换一批后头像没换（键仍是 " + firstKey + "）");
  if (!/^sex[12]_stage[1-7]_v[123]$/.test(s.visible.avatarKey)) fail("02: 换一批后头像键不合角色头像口径: " + s.visible.avatarKey);
  if (s.visible.boot.id !== bootAtStart) fail("02: 换一批触发了整页重载，无法证明是同页重抽");
  const secondKey = s.visible.avatarKey;

  // ============ 3) 换一批（第 2 次）→ 再换一张 ============
  await evaluate(clickReroll);
  await sysSleep(400);
  await waitAvatarLoaded("第二次换一批后头像应真实加载");
  s = await shot("03-page1-avatar-reroll-2.png");
  if (s.visible.avatarKey === secondKey) fail("03: 第二次换一批后头像没换（键仍是 " + secondKey + "）");
  const thirdKey = s.visible.avatarKey;

  // ============ 4) 只改姓名 → 头像必须不变 ============
  const setXing = "(() => { var e=document.querySelector('input[aria-label=\"老祖姓\"]'); if(!e) return false;"
    + " var set=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; set.call(e,'欧');"
    + " e.dispatchEvent(new Event('input',{bubbles:true})); return true; })()";
  if (!(await evaluate(setXing)).value) fail("04: 老祖姓输入框找不到");
  await sysSleep(300);
  const setMing = "(() => { var e=document.querySelector('input[aria-label=\"老祖名\"]'); if(!e) return false;"
    + " var set=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set; set.call(e,'阳锋');"
    + " e.dispatchEvent(new Event('input',{bubbles:true})); return true; })()";
  if (!(await evaluate(setMing)).value) fail("04: 老祖名输入框找不到");
  await sysSleep(400);
  await waitAvatarLoaded("改名后头像应真实加载");
  s = await shot("04-page1-avatar-rename-keeps-face.png");
  if (s.visible.avatarKey !== thirdKey) fail("04: 改姓名后头像变了（" + thirdKey + " → " + s.visible.avatarKey + "），头像不该跟姓名走");
  if (s.visible.factsText.indexOf("欧阳锋") < 0) fail("04: 姓名没写进属性表，改名这条前提不成立: " + s.visible.factsText);

  // ============ 5) 手机 390 宽：立绘仍在、不横向溢出 ============
  await rpc(ws, "Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sysSleep(600);
  await waitAvatarLoaded("390 宽下头像应真实加载");
  s = await shot("05-mobile-390-page1-avatar.png");
  if (!s.visible.avatarPresent) fail("05: 390 宽下立绘消失");
  if (!(s.visible.avatarNaturalWidth > 0)) fail("05: 390 宽下立绘没加载出来");
  if (s.visible.docScrollWidth > s.visible.docClientWidth + 1) {
    fail("05: 390 宽下整页横向溢出: scrollWidth=" + s.visible.docScrollWidth + " clientWidth=" + s.visible.docClientWidth);
  }
  if (!(s.visible.avatarBox && s.visible.avatarBox.w > 0 && s.visible.avatarBox.w <= 390)) fail("05: 390 宽下立绘尺寸异常: " + JSON.stringify(s.visible.avatarBox));

  // ============ 6) 手机 360 宽：同样不溢出、立绘不被裁 ============
  await rpc(ws, "Emulation.setDeviceMetricsOverride", { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
  await sysSleep(600);
  await waitAvatarLoaded("360 宽下头像应真实加载");
  s = await shot("06-mobile-360-page1-avatar.png");
  if (!s.visible.avatarPresent) fail("06: 360 宽下立绘消失");
  if (s.visible.docScrollWidth > s.visible.docClientWidth + 1) {
    fail("06: 360 宽下整页横向溢出: scrollWidth=" + s.visible.docScrollWidth + " clientWidth=" + s.visible.docClientWidth);
  }

  // ============ 6b) 320 极窄屏：最窄守住「立绘在、不溢出」 ============
  await rpc(ws, "Emulation.setDeviceMetricsOverride", { width: 320, height: 720, deviceScaleFactor: 2, mobile: true });
  await sysSleep(600);
  await waitAvatarLoaded("320 宽下头像应真实加载");
  s = await shot("06b-mobile-320-page1-avatar.png");
  if (!s.visible.avatarPresent) fail("06b: 320 宽下立绘消失");
  if (!(s.visible.avatarNaturalWidth > 0)) fail("06b: 320 宽下立绘没加载出来");
  if (s.visible.docScrollWidth > s.visible.docClientWidth + 1) {
    fail("06b: 320 宽下整页横向溢出: scrollWidth=" + s.visible.docScrollWidth + " clientWidth=" + s.visible.docClientWidth);
  }
  if (!(s.visible.avatarBox && s.visible.avatarBox.w > 0)) fail("06b: 320 宽下立绘尺寸异常: " + JSON.stringify(s.visible.avatarBox));

  // 回到桌面视口再走完三页，验完成后的成员详情/家谱头像没被破坏
  await rpc(ws, "Emulation.clearDeviceMetricsOverride", {});
  await sysSleep(500);

  // ============ 7) 确认老祖 → 页二 ============
  if (!(await evaluate(clickSel('[data-testid="wizard-next"]'))).value) fail("07: 页一确认按钮点不到");
  await waitFor("(() => !!document.querySelector('[data-guide-id=\"wizard-next-gen\"]'))()", 20000, "页二出现");
  await sysSleep(400);
  s = await shot("07-page2-after-confirm.png");
  if (s.state.invisible_members !== 1) fail("07: 页一确认后成员数应为 1，实际 " + s.state.invisible_members);

  // ============ 8) 页二 → 页三 ============
  await evaluate(clickSel('[data-guide-id="wizard-next-gen"]'));
  await waitFor("(() => !!document.querySelector('[data-guide-id=\"wizard-totem\"]'))()", 20000, "页三出现");
  await sysSleep(300);
  await shot("08-page3-totem.png");

  // ============ 9) 选定图腾 → 主界面，家谱节点带头像 ============
  await evaluate(clickSel('[data-guide-id="wizard-totem"]'));
  await waitFor("(() => !document.querySelector('[data-testid=\"window-roster.startWizard\"]'))()", 20000, "三页完成后向导应关闭");
  await sysSleep(1200);
  await evaluate(clickSel('[data-testid="guide-skip"]'));
  await sysSleep(600);
  s = await shot("09-main-family-node-avatar.png");
  if (s.visible.wizardOpen) fail("09: 三页完成后向导没关");
  if (s.state.invisible_members !== 1) fail("09: 三页完成后成员数不是 1: " + s.state.invisible_members);

  // 家谱节点头像：取画布里的头像图，验证完成后头像没被破坏
  const nodeAvatar = await evaluate("(() => { var i=[].slice.call(document.querySelectorAll('[data-testid=\"family-canvas\"] img.wx-avatar'))[0];"
    + " if(!i) return null; return { key: String(i.getAttribute('data-art-key')||''), complete: !!i.complete, nw: Number(i.naturalWidth||0), src: String(i.getAttribute('src')||'') }; })()");
  const nodeAvatarVal = nodeAvatar.value || null;

  // ============ 10) 打开成员详情，成员头像必须仍是角色头像 ============
  if (!(await evaluate(clickSel('[data-testid="family-canvas"] [data-name]'))).value
    && !(await evaluate(clickSel('[data-testid^=\"family-node-\"]'))).value) {
    fail("10: 家谱节点点不开");
  }
  await waitFor("(() => !!document.querySelector('[data-testid=\"member-detail\"]'))()", 20000, "成员详情应打开");
  // 成员详情头像是窗内元素：先等 img 节点出现，再等浏览器真正解码完成；
  // 两者分开等，失败时才能分清「没有 img」还是「img 在但图没加载」。
  await waitFor("(() => !!document.querySelector('[data-testid=\"member-detail\"] img.wx-avatar'))()", 15000, "成员详情应出现 img.wx-avatar");
  await sysSleep(800);
  s = await shot("10-member-detail-avatar.png");
  const detailAvatar = await evaluate("(() => { var i=document.querySelector('[data-testid=\"member-detail\"] img.wx-avatar');"
    + " if(!i) return null; return { key: String(i.getAttribute('data-art-key')||''), complete: !!i.complete, nw: Number(i.naturalWidth||0), src: String(i.getAttribute('src')||'') }; })()");
  const detailAvatarVal = detailAvatar.value || null;
  if (!detailAvatarVal) {
    const dump = await evaluate("(() => { var d=document.querySelector('[data-testid=\"member-detail\"]'); return d ? String(d.outerHTML).slice(0, 700) : 'NO_MEMBER_DETAIL'; })()");
    fail("10: 成员详情没有头像；DOM=" + String(dump.value));
  }
  if (!(detailAvatarVal.nw > 0)) fail("10: 成员详情头像没加载出来");
  if (!/^sex[12]_stage[1-7]_v[123]$/.test(String(detailAvatarVal.key))) fail("10: 成员详情头像键不合口径: " + detailAvatarVal.key);

  // 只收「页一立绘」这一条链上的键；s 此時是成员详情帧，页一节点已卸载（avatarKey 为空串），
  // 不能混进来，否则 avatarKeyCheck 会带着一个假空值。
  // 确认前后同脸：页一确认时的 key/src 必须与家谱节点、成员详情逐字一致。
  // 这条是本轮验收的核心——上一版预览用抽签种子、成员行用成员 id，确认后就换脸了。
  if (!detailAvatarVal) fail("同脸: 没有取到成员详情头像");
  if (String(detailAvatarVal.key) !== String(nodeAvatarVal && nodeAvatarVal.key)) {
    fail("同脸: 家谱节点 " + (nodeAvatarVal && nodeAvatarVal.key) + " 与成员详情 " + detailAvatarVal.key + " 不一致");
  }
  if (String(nodeAvatarVal && nodeAvatarVal.key) !== thirdKey) {
    fail("同脸(确认后换脸): 页一确认时 " + thirdKey + "，家谱/详情却是 " + (nodeAvatarVal && nodeAvatarVal.key));
  }
  const avatarKeys = [firstKey, secondKey, thirdKey];
  const report = {
    generatedAt: new Date().toISOString(),
    page: PAGE,
    profile: profile,
    page1AvatarSequence: {
      first: firstKey, firstSrc: firstSrc, reroll1: secondKey,
      // 玩家按下「确认老祖」时页一上的那张脸（04 帧后即点确认，中间无重抽）
      confirmedOnPage1: thirdKey, afterRename: thirdKey,
    },
    familyNodeAvatar: nodeAvatarVal,
    memberDetailAvatar: detailAvatarVal,
    artRequests: requests,
    consoleErrors: consoleErrors,
    shots: shots.map(function (x) { return { file: x.file, visible: x.read && x.read.visible, state: x.read && x.read.state }; }),
    log: log,
    note: "页一头像变体由该角色的 buwei 十格之和折档（原作 showPren 按 buwei 换装）；同一份 buwei 被 createAncestor 写进成员行，故页一/家谱/成员详情同脸。换一批重抽 buwei → 换脸；改姓名不动 buwei → 不换脸。",
    avatarKeyCheck: avatarKeys,
  };
  writeFileSync(OUT + "readings.json", JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify({ ok: true, shots: shots.length, out: OUT, sequence: report.page1AvatarSequence, nodeAvatar: nodeAvatarVal, detailAvatar: detailAvatarVal, consoleErrors: consoleErrors.length }, null, 2));
  chrome.kill();
}

function sysSleep(ms) { return sleep(ms); }

main().catch(function (e) {
  writeFileSync(OUT + "FAILED.txt", String((e && e.stack) || e), "utf8");
  console.error("FAILED: " + String((e && e.message) || e));
  process.exit(1);
});
