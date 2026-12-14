/**
 * 干净发布包复核（真实浏览器，独立于 vite dev）：只证「已构建并同步到 publish 的载荷」里
 * 页一头像真实可见、并随换一批更新。
 * 用法：先起 publish 包自带 server.mjs（127.0.0.1:5399），再 node tests/evidence/p3/wizard-avatar-publish.mjs
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PAGE = "http://127.0.0.1:5399/dashboard";
const OUT = "D:/VibeCoding/MiniApp/修仙家族模拟器/miniapps/xiuxian-family/tests/evidence/p3/wizard-avatar/";
mkdirSync(OUT, { recursive: true });

function readState() {
  var q = function (s) { return document.querySelector(s); };
  var txt = function (el) { return el ? (el.textContent || "").replace(/\s+/g, " ").trim() : ""; };
  var wiz = q('[data-testid="window-roster.startWizard"]');
  var img = q('.wx-wizard-portrait img');
  var save = null;
  try {
    var raw = {};
    for (var i = 0; i < localStorage.length; i++) {
      var k = localStorage.key(i) || "";
      if (k.indexOf("xxsj_") === 0) raw[k.slice(5)] = JSON.parse(localStorage.getItem(k) || "null");
    }
    save = raw;
  } catch (e) { save = null; }
  return {
    visible: {
      url: location.pathname,
      wizardOpen: !!wiz,
      wizardPage: (function () { var m = txt(wiz).match(/第\s*(\d)\s*\/\s*3\s*页/); return m ? Number(m[1]) : 0; })(),
      avatarPresent: !!img,
      avatarKey: img ? String(img.getAttribute("data-art-key") || "") : "",
      avatarSrc: img ? String(img.getAttribute("src") || "") : "",
      avatarComplete: img ? !!img.complete : false,
      avatarNaturalWidth: img ? Number(img.naturalWidth || 0) : 0,
      factsText: txt(q(".wx-wizard-facts")).slice(0, 120),
    },
    state: {
      invisible_members: save && save.roleInfo1 && save.roleInfo1.objs ? Object.keys(save.roleInfo1.objs).length : 0,
      invisible_jzId: save && save.shijiaInfo ? Number(save.shijiaInfo.jzId || 0) : 0,
    },
  };
}
const READ_EXPR = "(" + readState.toString() + ")()";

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
  const port = 9362;
  const profile = mkdtempSync(join(tmpdir(), "xxsj-wizard-avatar-pub-"));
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
    for (let a = 0; a < 40; a++) {
      try {
        const r = await rpc(ws, "Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
        return (r && r.result) || {};
      } catch (e) {
        const msg = String((e && e.message) || e);
        if (!/navigated or closed|Cannot find context|Execution context was destroyed/i.test(msg)) throw e;
        await sleep(250);
      }
    }
    throw new Error("evaluate unavailable");
  };
  const waitFor = async function (expr, timeout, label) {
    const deadline = Date.now() + (timeout || 20000);
    while (Date.now() < deadline) {
      if ((await evaluate(expr)).value === true) return;
      await sleep(150);
    }
    throw new Error("waitFor timeout: " + label);
  };
  const shots = [];
  const shot = async function (file) {
    const read = await evaluate(READ_EXPR);
    const img = await rpc(ws, "Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    writeFileSync(OUT + file, Buffer.from(img.data, "base64"));
    shots.push({ file: file, read: read.value || null });
    return read.value || null;
  };

  await rpc(ws, "Page.navigate", { url: PAGE });
  await waitFor("(() => !!document.querySelector('[data-testid=\"window-roster.startWizard\"]'))()", 30000, "干净发布包应打开角色创建");
  await waitFor("(() => { var i=document.querySelector('.wx-wizard-portrait img'); return !!i && i.complete && i.naturalWidth>0; })()", 20000, "发布包页一头像应真实加载");
  await sleep(700);
  let s = await shot("11-publish-page1-avatar.png");
  if (!s.visible.avatarPresent) throw new Error("11: 干净发布包页一没有立绘");
  if (!(s.visible.avatarNaturalWidth > 0)) throw new Error("11: 干净发布包立绘没加载出来");
  if (!/^sex[12]_stage[1-7]_v[123]$/.test(s.visible.avatarKey)) throw new Error("11: 头像键不合口径: " + s.visible.avatarKey);
  if (s.visible.avatarSrc.indexOf("frame_popup") >= 0) throw new Error("11: 头像用了通用占位图");
  if (s.visible.url !== "/dashboard") throw new Error("11: 入口路径不是 /dashboard: " + s.visible.url);
  const before = s.visible.avatarKey;

  const clickReroll = "(() => { var b=[].slice.call(document.querySelectorAll('button')).filter(function(x){return (x.textContent||'').trim()==='换一批';})[0]; if(!b) return false; b.click(); return true; })()";
  if (!(await evaluate(clickReroll)).value) throw new Error("12: 发布包页一无「换一批」");
  await sleep(600);
  await waitFor("(() => { var i=document.querySelector('.wx-wizard-portrait img'); return !!i && i.complete && i.naturalWidth>0; })()", 20000, "换一批后头像应真实加载");
  s = await shot("12-publish-page1-avatar-reroll.png");
  if (s.visible.avatarKey === before) throw new Error("12: 干净发布包换一批后头像没换");
  if (!(s.visible.avatarNaturalWidth > 0)) throw new Error("12: 换一批后立绘没加载出来");

  // 干净发布包也要证同脸：走完三页后家谱节点与成员详情的 key 必须回到页一那张脸。
  await evaluate("(() => { var b=document.querySelector('[data-testid=\"wizard-next\"]'); if(!b) return false; b.click(); return true; })()");
  await waitFor("(() => !!document.querySelector('[data-guide-id=\"wizard-next-gen\"]'))()", 20000, "页二出现");
  await evaluate("(() => { var b=document.querySelector('[data-guide-id=\"wizard-next-gen\"]'); if(!b) return false; b.click(); return true; })()");
  await waitFor("(() => !!document.querySelector('[data-guide-id=\"wizard-totem\"]'))()", 20000, "页三出现");
  const confirmedOnPage1 = s.visible.avatarKey;
  await sleep(300);
  await shot("13-publish-page3-before-totem.png");
  await evaluate("(() => { var b=document.querySelector('[data-guide-id=\"wizard-totem\"]'); if(!b) return false; b.click(); return true; })()");
  await waitFor("(() => !document.querySelector('[data-testid=\"window-roster.startWizard\"]'))()", 20000, "三页完成后向导应关闭");
  await sleep(1200);
  await evaluate("(() => { var b=document.querySelector('[data-testid=\"guide-skip\"]'); if(!b) return false; b.click(); return true; })()");
  await sleep(700);
  const nodeAvatar = (await evaluate("(() => { var i=[].slice.call(document.querySelectorAll('[data-testid=\"family-canvas\"] img.wx-avatar'))[0]; if(!i) return null; return { key:String(i.getAttribute('data-art-key')||''), complete: !!i.complete, nw: Number(i.naturalWidth||0), src:String(i.getAttribute('src')||'') }; })()")).value || null;
  await shot("14-publish-family-node-avatar.png");
  if (!nodeAvatar) throw new Error("14: 发布包家谱没有头像");
  if (nodeAvatar.key !== confirmedOnPage1) throw new Error("14: 发布包确认后换脸——页一 " + confirmedOnPage1 + "，家谱 " + nodeAvatar.key);
  await evaluate("(() => { var n=document.querySelector('[data-testid^=\"family-node-\"]') || document.querySelector('[data-testid=\"family-canvas\"] [data-name]'); if(!n) return false; n.click(); return true; })()");
  await waitFor("(() => !!document.querySelector('[data-testid=\"member-detail\"] img.wx-avatar'))()", 20000, "成员详情头像出现");
  await sleep(800);
  const detailAvatar = (await evaluate("(() => { var i=document.querySelector('[data-testid=\"member-detail\"] img.wx-avatar'); if(!i) return null; return { key:String(i.getAttribute('data-art-key')||''), complete: !!i.complete, nw: Number(i.naturalWidth||0), src:String(i.getAttribute('src')||'') }; })()")).value || null;
  await shot("15-publish-member-detail-avatar.png");
  if (!detailAvatar) throw new Error("15: 发布包成员详情没有头像");
  if (detailAvatar.key !== confirmedOnPage1) throw new Error("15: 发布包确认后换脸——页一 " + confirmedOnPage1 + "，详情 " + detailAvatar.key);

  const report = {
    generatedAt: new Date().toISOString(),
    page: PAGE,
    profile: profile,
    sequence: { before: before, afterReroll: s.visible.avatarKey, confirmedOnPage1: confirmedOnPage1 },
    nodeAvatar: nodeAvatar,
    detailAvatar: detailAvatar,
    consoleErrors: consoleErrors,
    shots: shots.map(function (x) { return { file: x.file, visible: x.read && x.read.visible, state: x.read && x.read.state }; }),
    note: "干净发布包（publish-xiuxian-family/miniapp/client，经其自带 node/server.mjs 提供服务），不是 vite dev。",
  };
  writeFileSync(OUT + "readings-publish.json", JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify({ ok: true, sequence: report.sequence, consoleErrors: consoleErrors.length }, null, 2));
  chrome.kill();
}

main().catch(function (e) {
  writeFileSync(OUT + "FAILED-publish.txt", String((e && e.stack) || e), "utf8");
  console.error("FAILED: " + String((e && e.message) || e));
  process.exit(1);
});
