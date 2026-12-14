/**
 * P3 首进开局修复 · 真实浏览器取证（独立脚本，输出到 tests/evidence/p3/first-entry-fix/）。
 *
 * 为什么单开一份而不是塞进 shot.mjs：本链要证的是「未经任何手工改动的原始默认档会打开角色创建」，
 * 与既有 P3 取证链（预置 jzId/guideId 的种子档）是两种前提，混在一个 readings.json 里无法区分。
 * 读数纪律沿用 P3 口径：visible 段只写图上可见文本，后台字段一律 invisible_ 前缀。
 *
 * 前置：vite dev 已在 127.0.0.1:5207 提供服务（本脚本不负责起服务）。
 * 用法：node tests/evidence/p3/first-entry.mjs
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PAGE = "http://127.0.0.1:5207/tests/evidence/p3/app.html?case=first-entry";
const OUT = "D:/VibeCoding/MiniApp/修仙家族模拟器/miniapps/xiuxian-family/tests/evidence/p3/first-entry-fix/";
mkdirSync(OUT, { recursive: true });

const EXPR_SAVE = "(() => { var o={}; for (var i=0;i<localStorage.length;i++){ var k=localStorage.key(i)||''; if(k.indexOf('xxsj_')===0){ try{ o[k.slice(5)]=JSON.parse(localStorage.getItem(k)); }catch(e){} } } return o; })()";

/**
 * 页面侧读数：visible 只取图面可见文本；state 段是后台快照（invisible_ 前缀），只作程序核对。
 */
function readState() {
  var q = function (sel) { return document.querySelector(sel); };
  var qa = function (sel) { return [].slice.call(document.querySelectorAll(sel)); };
  var txt = function (el) { return el ? (el.textContent || "").replace(/\s+/g, " ").trim() : ""; };
  var save = null;
  try {
    var raw = {};
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i) || "";
      if (k.indexOf("xxsj_") === 0) raw[k.slice(5)] = JSON.parse(localStorage.getItem(k) || "null");
    }
    save = raw;
  } catch (e) { save = null; }
  var wiz = q('[data-testid="window-roster.startWizard"]');
  var wizText = txt(wiz);
  var pageMatch = wizText.match(/第\s*(\d)\s*\/\s*3\s*页/);
  var nodes = qa('[data-testid^="family-node-"]');
  var nodeLabels = nodes.map(function (n) { return (n.getAttribute("data-name") || txt(n)).slice(0, 12); });
  var guide = q('[data-testid="guide-layer"]');
  var members = 0;
  var jzId = 0;
  var guideId = 0;
  var zibei = 0;
  var totem = 0;
  if (save) {
    members = save.roleInfo1 && save.roleInfo1.objs ? Object.keys(save.roleInfo1.objs).length : 0;
    jzId = save.shijiaInfo ? Number(save.shijiaInfo.jzId || 0) : 0;
    guideId = save.config ? Number(save.config.guideId || 0) : 0;
    zibei = save.shijiaInfo && Array.isArray(save.shijiaInfo.zibei) ? save.shijiaInfo.zibei.length : 0;
    totem = save.jzttInfo ? Number(save.jzttInfo.id || 0) : 0;
  }
  return {
    visible: {
      wizardOpen: !!wiz,
      wizardTitle: txt(wiz ? wiz.querySelector("h2") : null),
      wizardPage: pageMatch ? Number(pageMatch[1]) : 0,
      wizardText: wizText.slice(0, 400),
      wizardHasClose: !!q('[data-testid="window-close-roster.startWizard"]'),
      wizardNext: !!q('[data-testid="wizard-next"]'),
      wizardNextGen: !!q('[data-guide-id="wizard-next-gen"]'),
      wizardTotem: !!q('[data-guide-id="wizard-totem"]'),
      // 页三每个图腾按钮的可见文案（图上可见值）
      totemButtons: qa('[data-guide-id="wizard-totem"]').map(function (b) { return txt(b).slice(0, 20); }),
      familyEmpty: !!q('[data-testid="family-empty"]'),
      familyNodeCount: nodes.length,
      familyNodeLabels: nodeLabels.slice(0, 8),
      saveStatus: txt(q('[data-testid="save-status"]')),
      windowIds: qa('section[data-testid^="window-"]').map(function (w) { return w.getAttribute("data-testid"); }),
      guideOpen: !!guide,
      guideText: guide ? txt(q('[data-testid="guide-text"]')).slice(0, 60) : "",
      wizardCount: qa('[data-testid="window-roster.startWizard"]').length,
      // 本次页面加载身份（app.tsx 模块加载时写一次）：02/03、05/06、05/09 三对图字节完全相同
      // （同一存档确定性重放），必须靠 bootId 不同来证明「确实发生过 reload」，而不是同一画面又截了一次。
      boot: (function () {
        var e = null;
        try { e = performance.getEntriesByType("navigation")[0] || null; } catch (err) { e = null; }
        return { id: typeof window.__p3BootId === "string" ? window.__p3BootId : "", nav: e ? String(e.type || "") : "", ready: document.readyState };
      })(),
    },
    state: {
      invisible_jzId: jzId,
      invisible_guideId: guideId,
      invisible_members: members,
      invisible_zibeiLen: zibei,
      invisible_totemId: totem,
    },
  };
}
const READ_EXPR = "(" + readState.toString() + ")()";

const tid = function (id) { return "(() => { var e=document.querySelector('[data-testid=" + JSON.stringify(id) + "]'); if(!e) return false; e.click(); return true; })()"; };
const guideIdSel = function (sel) { return "(() => { var e=document.querySelector(" + JSON.stringify(sel) + "); if(!e) return false; e.click(); return true; })()"; };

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
  const port = 9351;
  const profile = mkdtempSync(join(tmpdir(), "xxsj-first-entry-"));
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
  ws.addEventListener("message", function (ev) {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.method === "Runtime.exceptionThrown") {
      const d = (m.params && m.params.exceptionDetails) || {};
      consoleErrors.push(String((d.exception && (d.exception.description || d.exception.value)) || d.text || "").slice(0, 300));
    }
  });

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
    log.push("shot " + file + " " + JSON.stringify((value && value.visible) || null) + " " + JSON.stringify((value && value.state) || null));
    return value;
  };
  const reload = async function () {
    const before = (await evaluate("(() => window.__p3BootId || '')()")).value || "";
    await rpc(ws, "Page.reload", {});
    await sleep(800);
    for (let i = 0; i < 100; i++) {
      const r = await evaluate("(() => document.readyState === 'complete' && typeof window.__p3BootId === 'string' && window.__p3BootId !== " + JSON.stringify(before) + ")()");
      if (r.value === true) return;
      await sleep(150);
    }
    throw new Error("reload 后 bootId 未刷新");
  };
  const fail = function (msg) { throw new Error(msg); };

  const nav = async function (url) {
    await rpc(ws, "Page.navigate", { url: url });
    await sleep(700);
  };

  // ============ 1) 全新默认档（未手工改任何字段）→ 必须先出现角色创建 ============
  await nav(PAGE);
  await waitFor("(() => !!document.querySelector('[data-testid=\"window-roster.startWizard\"]'))()", 30000, "默认档应打开开局向导");
  await sleep(600);
  let s = await shot("01-default-save-wizard-page1.png");
  if (!s.visible.wizardOpen) fail("01: 原始默认档没有打开角色创建");
  if (s.visible.wizardPage !== 1) fail("01: 首屏不是第 1 页，而是 " + s.visible.wizardPage);
  if (s.state.invisible_jzId !== 1) fail("01: 默认档 jzId 不是原值 1，说明取证页又手工改过: " + s.state.invisible_jzId);
  if (s.state.invisible_members !== 0) fail("01: 默认档居然有成员: " + s.state.invisible_members);
  if (s.visible.wizardHasClose) fail("01: 开局向导不应出现关闭钮（原作 WKaishi1 无关闭钮）");

  // 页一确认老祖
  if (!(await evaluate(tid("wizard-next"))).value) fail("01→02: 页一「确认老祖，立字辈」按钮不存在或点不到");
  await waitFor("(() => !!document.querySelector('[data-guide-id=\"wizard-next-gen\"]'))()", 20000, "页二出现");
  await sleep(400);
  s = await shot("02-wizard-page2-zibei.png");
  if (s.visible.wizardPage !== 2) fail("02: 不是第 2 页: " + s.visible.wizardPage);
  if (s.state.invisible_members !== 1) fail("02: 页一确认后成员数应为 1，实际 " + s.state.invisible_members);

  // ============ 2) 页二保存后刷新：不得重复建人，向导回到页二续做 ============
  const bootBeforeMidwayReload = s.visible.boot.id;
  await reload();
  await waitFor("(() => !!document.querySelector('[data-testid=\"window-roster.startWizard\"]'))()", 30000, "页二刷新后应重新打开向导");
  await sleep(500);
  s = await shot("03-reload-midway-resume-page2.png");
  if (!s.visible.boot.id || s.visible.boot.id === bootBeforeMidwayReload) fail("03: 图与 02 字节相同却看不出是否真刷新——bootId 未变: " + s.visible.boot.id);
  if (s.visible.boot.nav !== "reload") fail("03: 该帧的导航类型不是 reload: " + s.visible.boot.nav);
  if (!s.visible.wizardOpen) fail("03: 半途档刷新后向导没打开（会落到空入口的主界面）");
  if (s.visible.wizardPage !== 2) fail("03: 半途档应回到页二续做，实际页 " + s.visible.wizardPage);
  if (s.state.invisible_members !== 1) fail("03: 刷新后重复建人，成员数 " + s.state.invisible_members);
  if (s.visible.wizardCount !== 1) fail("03: 向导叠了 " + s.visible.wizardCount + " 层");

  // 页二确认字辈 → 页三
  if (!(await evaluate(guideIdSel('[data-guide-id="wizard-next-gen"]'))).value) fail("03→04: 页二确认字辈按钮点不到");
  await waitFor("(() => !!document.querySelector('[data-guide-id=\"wizard-totem\"]'))()", 20000, "页三出现");
  await sleep(400);
  s = await shot("04-wizard-page3-totem.png");
  if (s.visible.wizardPage !== 3) fail("04: 不是第 3 页: " + s.visible.wizardPage);
  if (!s.visible.wizardTotem) fail("04: 页三没有图腾选择按钮");

  // 页三选图腾 → 主界面
  if (!(await evaluate(guideIdSel('[data-guide-id="wizard-totem"]'))).value) fail("04→05: 图腾按钮点不到");
  await waitFor("(() => !document.querySelector('[data-testid=\"window-roster.startWizard\"]'))()", 20000, "三页完成后向导应关闭");
  await sleep(900);
  s = await shot("05-main-after-wizard.png");
  if (s.visible.wizardOpen) fail("05: 三页完成后向导没有关闭");
  if (s.state.invisible_members !== 1) fail("05: 三页完成后成员数不是 1: " + s.state.invisible_members);
  if (s.visible.familyEmpty) fail("05: 主界面家谱仍是空态");
  if (s.visible.familyNodeCount !== 1) fail("05: 主界面家谱节点数不是 1: " + s.visible.familyNodeCount);
  if (!(s.state.invisible_guideId >= 1)) fail("05: 三页完成应把 guideId 置 1（进入 13 步开局引导），实际 " + s.state.invisible_guideId);
  if (!(s.state.invisible_totemId > 0)) fail("05: 图腾未落盘: " + s.state.invisible_totemId);

  // ============ 3) 三页完成后刷新：不得再弹开局向导 ============
  const bootBeforeDoneReload = s.visible.boot.id;
  await reload();
  await sleep(1200);
  s = await shot("06-reload-after-wizard-no-wizard.png");
  if (!s.visible.boot.id || s.visible.boot.id === bootBeforeDoneReload) fail("06: bootId 未变，无法证明是刷新后的帧");
  if (s.visible.boot.nav !== "reload") fail("06: 该帧的导航类型不是 reload: " + s.visible.boot.nav);
  if (s.visible.wizardOpen) fail("06: 完成档刷新后又弹了开局向导");
  if (s.visible.familyNodeCount !== 1) fail("06: 刷新后家谱节点数 " + s.visible.familyNodeCount);
  if (!(s.state.invisible_guideId >= 1)) fail("06: 刷新后 guideId 回退: " + s.state.invisible_guideId);

  // 体力/保存读数：刷新前后同一份落盘值
  const afterReload = s.state;

  // ============ 4) 设置重置 → 重新进入角色创建 ============
  // 先跳掉开局引导（遮罩会压住顶栏按钮的命中路径），再打开设置。
  await evaluate(guideIdSel('[data-testid="guide-skip"]'));
  await sleep(500);
  if (!(await evaluate(tid("top-settings"))).value) fail("07: 顶栏设置按钮点不到");
  await waitFor("(() => !!document.querySelector('[data-testid=\"settings-window\"]'))()", 15000, "设置窗出现");
  await sleep(400);
  if (!(await evaluate(tid("settings-reset"))).value) fail("07: 重置存档按钮不存在");
  await waitFor("(() => !!document.querySelector('[data-testid=\"settings-reset-yes\"]'))()", 10000, "重置二次确认出现");
  await sleep(300);
  await shot("07-settings-reset-confirm.png");
  if (!(await evaluate(tid("settings-reset-yes"))).value) fail("07: 确认重置按钮点不到");
  await waitFor("(() => !!document.querySelector('[data-testid=\"window-roster.startWizard\"]'))()", 20000, "重置后应重新进入角色创建");
  await sleep(700);
  s = await shot("08-reset-back-to-wizard-page1.png");
  const bootAtReset = s.visible.boot.id;
  if (!bootAtReset) fail("08: 该帧没有 bootId，无法核对加载身份");
  if (!s.visible.wizardOpen) fail("08: 重置后没有回到角色创建");
  if (s.visible.wizardPage !== 1) fail("08: 重置后不是第 1 页: " + s.visible.wizardPage);
  if (s.state.invisible_members !== 0) fail("08: 重置后仍有成员: " + s.state.invisible_members);

  // ============ 5) 重置后再完整走一遍三页，证重启后仍可用 ============
  if (!(await evaluate(tid("wizard-next"))).value) fail("09: 重置后页一确认按钮点不到");
  await waitFor("(() => !!document.querySelector('[data-guide-id=\"wizard-next-gen\"]'))()", 20000, "重置后页二出现");
  await evaluate(guideIdSel('[data-guide-id="wizard-next-gen"]'));
  await waitFor("(() => !!document.querySelector('[data-guide-id=\"wizard-totem\"]'))()", 20000, "重置后页三出现");
  await sleep(300);
  await evaluate(guideIdSel('[data-guide-id="wizard-totem"]'));
  await waitFor("(() => !document.querySelector('[data-testid=\"window-roster.startWizard\"]'))()", 20000, "重置后三页走完应关闭");
  await sleep(900);
  s = await shot("09-reset-then-complete-again.png");
  if (s.visible.wizardOpen) fail("09: 重置后走完三页向导仍在");
  if (s.state.invisible_members !== 1) fail("09: 重置后重开家族成员数不是 1: " + s.state.invisible_members);
  // 09 与 05 字节相同是同一确定性开局的重放；它必须与 08 同属一次加载（bootId 不变），
  // 才能证明「重置→重走三页」是在同一页面内完成的，而不是又一次整页重载。真刷新已由 03/06 的 bootId 变化证过。
  if (s.visible.boot.id !== bootAtReset) fail("09: 重置重走过程里发生了非预期的整页重载");

  const report = {
    generatedAt: new Date().toISOString(),
    page: PAGE,
    profile: profile,
    afterReloadState: afterReload,
    consoleErrors: consoleErrors,
    shots: shots.map(function (x) { return { file: x.file, visible: x.read && x.read.visible, state: x.read && x.read.state }; }),
    log: log,
  };
  writeFileSync(OUT + "readings.json", JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify({
    ok: true,
    shots: report.shots.map(function (x) { return { file: x.file, page: x.visible && x.visible.wizardPage, members: x.state && x.state.invisible_members, guideId: x.state && x.state.invisible_guideId }; }),
    consoleErrors: consoleErrors.length,
  }, null, 2));
  ws.close();
  chrome.kill();
}

main().catch(function (err) {
  console.error("FAILED: " + ((err && err.message) || err));
  process.exit(1);
});
