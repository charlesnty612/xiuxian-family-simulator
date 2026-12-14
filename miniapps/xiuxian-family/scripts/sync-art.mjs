#!/usr/bin/env node
/**
 * P3 素材同步与校验脚本（A 素材与视觉基座）
 *
 * 口径出处：
 * - `P3-接口与边界.md` §2.3「素材入库口径」：art-assets/ 保持 Git 忽略；运行时所需素材由可复现脚本
 *   复制到 public/assets/art/ 并生成只读索引；缺项、尺寸或字节不符必须失败，不得静默生成破图。
 * - `P3-素材清单与规范.md` §2 与 §4「交付」：manifest 每项 { file, kind, key, source, width, height, bytes }；
 *   头像 sex{1|2}_stage{1..7}_v{1..3}、embryo，以及 totem/estate/beast/emote/event/infer/icon/ui/audio 命名。
 * - `P3-内部接口约定.md` §1：零依赖、只用 Node 内置模块、读 ../../art-assets/manifest.json，
 *   生成 src/ui/assets/artIndex.ts（ART_INDEX + ArtKey）。
 *
 * 用法：node scripts/sync-art.mjs
 * 工程根按脚本自身位置（import.meta.url）定位，不依赖调用方 cwd。
 *
 * 行为顺序（任一步失败都不会留下半成品索引）：
 * 1. 读 manifest，逐项校验：源文件存在、实际字节数 == bytes、WebP 宽高 == width/height（audio 跳过尺寸）。
 * 2. 全部通过后才复制运行时项（kind !== "sample"）到 public/assets/art/<file>。
 * 3. 生成 src/ui/assets/artIndex.ts（键排序稳定），先写临时文件再原子改名。
 * 4. 任一项不符：打印清单并 exit 1。
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = dirname(SCRIPT_DIR);
const ART_ROOT = join(PROJECT_ROOT, "..", "..", "art-assets");
const MANIFEST_PATH = join(ART_ROOT, "manifest.json");
const PUBLIC_ART_ROOT = join(PROJECT_ROOT, "public", "assets", "art");
const INDEX_PATH = join(PROJECT_ROOT, "src", "ui", "assets", "artIndex.ts");

/** P3 冻结口径：manifest 175 条 = 运行时 173 条 + samples 2 条（P3-接口与边界 §2.3）。 */
const EXPECTED_SAMPLE_COUNT = 2;

const issues = [];

/** 记录一条校验问题，脚本结束时统一打印。 */
function issue(subject, message) {
  issues.push(subject + "：" + message);
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  if (bytes >= 1024) return (bytes / 1024).toFixed(1) + " KB";
  return bytes + " B";
}

/**
 * 纯 JS 解析 WebP 容器宽高（不引入任何 npm 包）。
 * 支持三种图像头：VP8X（扩展格式，canvas 尺寸）、VP8（有损首帧）、VP8L（无损）。
 * 参考容器结构：RIFF(4) + size(4) + "WEBP"(4) + CHUNK{fourCC(4) + size(4) + payload}。
 */
function readWebpSize(buffer) {
  if (buffer.length < 30) throw new Error("文件过小，不是合法 WebP");
  if (buffer.toString("latin1", 0, 4) !== "RIFF") throw new Error("缺少 RIFF 头");
  if (buffer.toString("latin1", 8, 12) !== "WEBP") throw new Error("缺少 WEBP 标识");

  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const fourCC = buffer.toString("latin1", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const data = offset + 8;
    if (data + chunkSize > buffer.length) {
      throw new Error("chunk " + fourCC + " 声明长度超出文件");
    }

    if (fourCC === "VP8X") {
      if (chunkSize < 10) throw new Error("VP8X 头长度不足");
      // payload: flags(1) + reserved(3) + canvasWidth-1(3, LE) + canvasHeight-1(3, LE)
      const width = 1 + (buffer[data + 4] | (buffer[data + 5] << 8) | (buffer[data + 6] << 16));
      const height = 1 + (buffer[data + 7] | (buffer[data + 8] << 8) | (buffer[data + 9] << 16));
      return { width, height, codec: "VP8X" };
    }

    if (fourCC === "VP8 ") {
      if (chunkSize < 10) throw new Error("VP8 头长度不足");
      const frameTag = buffer[data] | (buffer[data + 1] << 8) | (buffer[data + 2] << 16);
      if ((frameTag & 0x1) !== 0) throw new Error("VP8 首帧不是关键帧");
      if (buffer[data + 3] !== 0x9d || buffer[data + 4] !== 0x01 || buffer[data + 5] !== 0x2a) {
        throw new Error("VP8 起始码不符");
      }
      const width = buffer.readUInt16LE(data + 6) & 0x3fff;
      const height = buffer.readUInt16LE(data + 8) & 0x3fff;
      if (!width || !height) throw new Error("VP8 宽高为 0");
      return { width, height, codec: "VP8" };
    }

    if (fourCC === "VP8L") {
      if (chunkSize < 5) throw new Error("VP8L 头长度不足");
      if (buffer[data] !== 0x2f) throw new Error("VP8L 签名不符");
      const b1 = buffer[data + 1];
      const b2 = buffer[data + 2];
      const b3 = buffer[data + 3];
      const b4 = buffer[data + 4];
      const width = 1 + (((b2 & 0x3f) << 8) | b1);
      const height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
      return { width, height, codec: "VP8L" };
    }

    // RIFF 规范要求 chunk 按偶数字节对齐
    offset = data + chunkSize + (chunkSize % 2);
  }

  throw new Error("未找到 VP8X / VP8 / VP8L 图像头");
}

function loadManifest() {
  if (!existsSync(MANIFEST_PATH)) {
    console.error("[sync-art] 找不到素材清单：" + MANIFEST_PATH);
    console.error("[sync-art] art-assets/ 是外部素材源目录（Git 忽略），请先按 P3-素材清单与规范.md 产出素材。");
    process.exit(1);
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
  } catch (error) {
    console.error("[sync-art] manifest.json 不是合法 JSON：" + error.message);
    process.exit(1);
  }
  if (!Array.isArray(parsed)) {
    console.error("[sync-art] manifest.json 顶层必须是数组。");
    process.exit(1);
  }
  return parsed;
}

function main() {
  const manifest = loadManifest();
  const runtimeItems = [];
  const seenKeys = new Set();
  const seenFiles = new Set();
  let sampleCount = 0;

  manifest.forEach((entry, index) => {
    const label = "manifest[" + index + "]";
    if (!entry || typeof entry !== "object") {
      issue(label, "不是对象");
      return;
    }
    const { file, kind, key, bytes } = entry;
    if (typeof file !== "string" || file.length === 0) {
      issue(label, "缺少 file");
      return;
    }
    if (typeof key !== "string" || key.length === 0) issue(file, "缺少 key");
    if (typeof kind !== "string" || kind.length === 0) issue(file, "缺少 kind");
    if (!Number.isInteger(bytes) || bytes <= 0) issue(file, "bytes 非法（" + String(bytes) + "）");
    // 只允许 art-assets 内部相对路径，杜绝绝对路径与 ../ 越界
    if (file.includes("..") || file.startsWith("/") || /^[A-Za-z]:/.test(file)) {
      issue(file, "file 必须是 art-assets 内的相对路径");
      return;
    }

    if (kind === "sample") {
      sampleCount += 1;
      return;
    }

    if (seenKeys.has(key)) issue(file, "key 重复：" + key);
    seenKeys.add(key);
    if (seenFiles.has(file)) issue(file, "file 重复");
    seenFiles.add(file);

    const hasSize = Number.isInteger(entry.width) && Number.isInteger(entry.height);
    if (!hasSize && kind !== "audio") issue(file, "缺少 width/height");

    const sourcePath = join(ART_ROOT, file);
    if (!existsSync(sourcePath)) {
      issue(file, "源文件不存在：" + sourcePath);
      return;
    }
    const stat = statSync(sourcePath);
    if (!stat.isFile()) {
      issue(file, "不是普通文件");
      return;
    }
    if (Number.isInteger(bytes) && stat.size !== bytes) {
      issue(file, "字节数不符：manifest=" + bytes + "，实际=" + stat.size);
      return;
    }

    if (file.toLowerCase().endsWith(".webp")) {
      let size;
      try {
        size = readWebpSize(readFileSync(sourcePath));
      } catch (error) {
        issue(file, "WebP 头解析失败：" + error.message);
        return;
      }
      if (hasSize && (size.width !== entry.width || size.height !== entry.height)) {
        issue(
          file,
          "尺寸不符：manifest=" +
            entry.width +
            "×" +
            entry.height +
            "，实际=" +
            size.width +
            "×" +
            size.height +
            "（" +
            size.codec +
            "）",
        );
        return;
      }
    } else if (kind !== "audio") {
      issue(file, "非 WebP 且不是 audio，无法校验尺寸");
      return;
    }

    runtimeItems.push({
      key,
      kind,
      file: file.replace(/\\/g, "/"),
      width: hasSize ? entry.width : 0,
      height: hasSize ? entry.height : 0,
      bytes: Number.isInteger(bytes) ? bytes : stat.size,
    });
  });

  if (sampleCount !== EXPECTED_SAMPLE_COUNT) {
    issue("manifest", "sample 项应为 " + EXPECTED_SAMPLE_COUNT + " 条，实际 " + sampleCount + " 条");
  }
  if (runtimeItems.length === 0) issue("manifest", "没有可同步的运行时素材");

  if (issues.length > 0) {
    console.error("[sync-art] 素材校验失败，共 " + issues.length + " 项：");
    for (const line of issues) console.error("  - " + line);
    console.error("[sync-art] 未复制文件、未写索引；请补齐或修正素材后重跑。");
    process.exit(1);
  }

  // 校验全部通过后再落盘：先复制，再写索引，失败都不会产生“索引有但文件缺”的破图状态
  let copied = 0;
  let upToDate = 0;
  for (const item of runtimeItems) {
    const sourcePath = join(ART_ROOT, item.file);
    const destPath = join(PUBLIC_ART_ROOT, item.file);
    mkdirSync(dirname(destPath), { recursive: true });
    if (existsSync(destPath) && statSync(destPath).size === item.bytes) {
      upToDate += 1;
      continue;
    }
    copyFileSync(sourcePath, destPath);
    copied += 1;
  }

  const sorted = [...runtimeItems].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const lines = [];
  lines.push("/**");
  lines.push(" * 自动生成，请勿手改：node scripts/sync-art.mjs");
  lines.push(" * 来源：../../art-assets/manifest.json 中 kind !== \"sample\" 的运行时项。");
  lines.push(" * 口径：P3-素材清单与规范.md §4 的 manifest 字段；P3-接口与边界.md §2.3 素材入库；");
  lines.push(" *       P3-内部接口约定.md §1 的 ART_INDEX / ArtKey 结构。");
  lines.push(" * 注：audio 项没有像素尺寸，width/height 记 0。");
  lines.push(" */");
  lines.push(
    "export const ART_INDEX: Record<string, { file: string; width: number; height: number; bytes: number }> = {",
  );
  for (const item of sorted) {
    lines.push(
      "  " +
        JSON.stringify(item.key) +
        ": { file: " +
        JSON.stringify(item.file) +
        ", width: " +
        item.width +
        ", height: " +
        item.height +
        ", bytes: " +
        item.bytes +
        " },",
    );
  }
  lines.push("};");
  lines.push("");
  lines.push("export type ArtKey = keyof typeof ART_INDEX;");
  lines.push("");
  const nextSource = lines.join("\n");

  let indexChanged = true;
  if (existsSync(INDEX_PATH) && readFileSync(INDEX_PATH, "utf8") === nextSource) {
    indexChanged = false;
  } else {
    mkdirSync(dirname(INDEX_PATH), { recursive: true });
    const tempPath = INDEX_PATH + ".tmp";
    writeFileSync(tempPath, nextSource, "utf8");
    renameSync(tempPath, INDEX_PATH);
  }

  const imageItems = runtimeItems.filter((item) => item.kind !== "audio");
  const audioItems = runtimeItems.filter((item) => item.kind === "audio");
  const totalBytes = runtimeItems.reduce((sum, item) => sum + item.bytes, 0);

  console.log(
    "[sync-art] 校验通过：运行时项 " +
      runtimeItems.length +
      " 条（跳过 sample " +
      sampleCount +
      " 条，manifest 共 " +
      manifest.length +
      " 条）",
  );
  console.log("[sync-art] 分类：图片 " + imageItems.length + " 张 / 音频 " + audioItems.length + " 条");
  console.log(
    "[sync-art] 复制到 public/assets/art：写入 " +
      copied +
      " 个，已是最新 " +
      upToDate +
      " 个；运行时素材合计 " +
      formatBytes(totalBytes),
  );
  console.log(
    "[sync-art] 索引 " + (indexChanged ? "已生成" : "无变化") + "：src/ui/assets/artIndex.ts（" + sorted.length + " 条）",
  );
}

main();
