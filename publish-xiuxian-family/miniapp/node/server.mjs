import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

/**
 * Host Node entry for the P0 panel.
 * Serves the built static client (miniapp/client) on the assigned port.
 * All game state lives in the browser localStorage (see src/core);
 * this entry holds no business data and never persists anything.
 * Bunny performs the actual Host publish; do not publish from tasks.
 */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  // 美术资源与音频：public/assets/art 下的 173 个文件为 .webp / .mp3，
  // 缺这两项时回落 application/octet-stream，<audio>/new Audio() 无法稳定播放。
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
};

export async function start(context) {
  const clientRoot = join(context.pluginRoot, "miniapp", "client");
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://miniapp.local");
      let pathname = decodeURIComponent(url.pathname);
      if (pathname === "/" || pathname === "/dashboard") pathname = "/index.html";
      const safe = normalize(pathname).replace(/^([.][.][\/])+/, "");
      const filePath = join(clientRoot, safe);
      if (!filePath.startsWith(clientRoot)) {
        response.writeHead(403); response.end("forbidden"); return;
      }
      try {
        const st = await stat(filePath);
        if (!st.isFile()) throw new Error("not a file");
        response.writeHead(200, { "content-type": MIME[extname(filePath)] ?? "application/octet-stream" });
        createReadStream(filePath).pipe(response);
      } catch {
        // SPA fallback: unknown routes serve the shell (single-page panel).
        response.writeHead(200, { "content-type": MIME[".html"] });
        createReadStream(join(clientRoot, "index.html")).pipe(response);
      }
    } catch {
      if (!response.headersSent) response.writeHead(500);
      response.end("internal error");
    }
  });

  await new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once("error", onError);
    server.listen(context.listen.port, context.listen.host, () => {
      server.off("error", onError);
      resolve();
    });
  });

  let disposal;
  const dispose = () => {
    if (disposal) return disposal;
    context.signal.removeEventListener("abort", onAbort);
    disposal = new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    return disposal;
  };
  const onAbort = () => { void dispose().catch(() => undefined); };
  context.signal.addEventListener("abort", onAbort, { once: true });
  if (context.signal.aborted) await dispose();
  return { dispose };
}
