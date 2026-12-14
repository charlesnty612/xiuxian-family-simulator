/**
 * A 素材与视觉基座单测（P3）
 *
 * 覆盖口径：
 * - `P3-接口与边界.md` §4.1：头像年龄/性别/驻颜/胚胎映射、稳定变体、缺项 fallback；
 *   §8.1：素材同步缺项失败、索引与运行时文件一致。
 * - `P3-素材清单与规范.md` §2：七档年龄边界、sex1/2、v1..3、各表文件命名。
 * - `P3-内部接口约定.md` §1 / §7：纯函数断言 + react-dom/server 静态渲染（无 jsdom、不加依赖）。
 */
import { afterAll, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  ART_BASE,
  FALLBACK_ART,
  FALLBACK_ART_KEY,
  FALLBACK_ART_URL,
  artRef,
  artUrl,
  audioUrl,
  avatarForRole,
  avatarStageForAge,
  beastArt,
  emoteArt,
  estateArt,
  eventArt,
  hasArt,
  iconForOpen,
  iconForResource,
  iconForTop,
  inferArt,
  missingArtKeys,
  totemArt,
  uiArt,
  type ArtRef,
  type AvatarRoleInput,
} from "../../src/ui/assets/index.js";
import { ART_INDEX } from "../../src/ui/assets/artIndex.js";
import {
  ArtImg,
  Avatar,
  EmptyState,
  Icon,
  ScrollRegion,
  Tag,
  WxButton,
} from "../../src/ui/components/index.js";

// 工程根按 import.meta.url 定位（tests/unit → 上两级），不依赖 cwd
const PROJECT_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MANIFEST_PATH = join(PROJECT_ROOT, "..", "..", "art-assets", "manifest.json");
const PUBLIC_ART_ROOT = join(PROJECT_ROOT, "public", "assets", "art");
const SCRIPT_PATH = join(PROJECT_ROOT, "scripts", "sync-art.mjs");
const hasManifest = existsSync(MANIFEST_PATH);

interface ManifestEntry {
  file: string;
  kind: string;
  key: string;
  width: number | null;
  height: number | null;
  bytes: number;
}

function makeRole(overrides: Partial<AvatarRoleInput>): AvatarRoleInput {
  return { id: 1, sex: 1, age: 25, zhuyan: 0, embryonic: 0, ...overrides };
}

describe("avatarStageForAge 七档年龄边界", () => {
  it("按 P3-素材清单与规范 §2.1 分档", () => {
    const cases: Array<[number, number]> = [
      [1, 1],
      [3, 1],
      [4, 2],
      [10, 2],
      [11, 3],
      [18, 3],
      [19, 4],
      [30, 4],
      [31, 5],
      [50, 5],
      [51, 6],
      [80, 6],
      [81, 7],
      [120, 7],
    ];
    for (const [age, expected] of cases) {
      expect(avatarStageForAge(age), "age=" + age).toBe(expected);
    }
  });

  it("非法/NaN 一律回 4，不抛异常", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -1, -30]) {
      expect(avatarStageForAge(bad), "age=" + String(bad)).toBe(4);
    }
    // @ts-expect-error 运行期可能拿到 undefined
    expect(avatarStageForAge(undefined)).toBe(4);
  });
});

describe("avatarForRole 头像映射", () => {
  it("胚胎优先于年龄与驻颜", () => {
    const ref = avatarForRole(makeRole({ embryonic: 1, zhuyan: 5, age: 40, sex: 2 }));
    expect(ref.key).toBe("embryo");
    expect(ref.url).toBe(ART_BASE + "avatar/embryo.webp");
    expect(ref.width).toBe(256);
    expect(ref.height).toBe(256);
  });

  it("驻颜固定 stage4，与年龄无关", () => {
    expect(avatarForRole(makeRole({ zhuyan: 1, age: 6 })).key).toBe("sex1_stage4_v2");
    expect(avatarForRole(makeRole({ zhuyan: 30, age: 90 })).key).toBe("sex1_stage4_v2");
  });

  it("变体按 ((id%3)+3)%3+1 稳定映射", () => {
    const cases: Array<[number, string]> = [
      [1, "sex1_stage4_v2"],
      [2, "sex1_stage4_v3"],
      [3, "sex1_stage4_v1"],
      [4, "sex1_stage4_v2"],
      [6, "sex1_stage4_v1"],
      [7, "sex1_stage4_v2"],
      [-1, "sex1_stage4_v3"],
      [-3, "sex1_stage4_v1"],
      [0, "sex1_stage4_v1"],
    ];
    for (const [id, expected] of cases) {
      expect(avatarForRole(makeRole({ id, age: 25 })).key, "id=" + id).toBe(expected);
    }
  });

  it("同一输入重复调用结果完全一致（刷新/读档不漂移）", () => {
    const role = makeRole({ id: 42, sex: 2, age: 17 });
    expect(avatarForRole(role)).toEqual(avatarForRole(role));
    expect(avatarForRole(makeRole({ id: 45, sex: 2, age: 17 }))).toEqual(avatarForRole(role));
  });

  it("sex 非 1/2 视作 1，2 走女性素材", () => {
    expect(avatarForRole(makeRole({ sex: 2 })).key.startsWith("sex2_")).toBe(true);
    for (const sex of [1, 0, 3, -1, Number.NaN]) {
      expect(avatarForRole(makeRole({ sex })).key.startsWith("sex1_"), "sex=" + String(sex)).toBe(true);
    }
  });

  it("年龄档透传到 key", () => {
    const cases: Array<[number, string]> = [
      [2, "sex1_stage1_v2"],
      [5, "sex1_stage2_v2"],
      [15, "sex1_stage3_v2"],
      [25, "sex1_stage4_v2"],
      [40, "sex1_stage5_v2"],
      [60, "sex1_stage6_v2"],
      [88, "sex1_stage7_v2"],
    ];
    for (const [age, expected] of cases) {
      expect(avatarForRole(makeRole({ age })).key, "age=" + age).toBe(expected);
    }
  });
});

describe("表内 img → 本地素材键", () => {
  const mappings: Array<[string, (value: number | string) => ArtRef, number, string]> = [
    ["iconForOpen", iconForOpen, 100001, "open_100001aa"],
    ["totemArt", totemArt, 201, "guard_201aa"],
    ["estateArt", estateArt, 101, "estate_101aa"],
    ["beastArt", beastArt, 4201, "beast_4201aa"],
    ["emoteArt", emoteArt, 301, "emote_301aa"],
    ["eventArt", eventArt, 512, "event_512aa"],
    ["inferArt", inferArt, 200001, "infer_200001aa"],
  ];

  for (const [name, mapper, numeric, expectedKey] of mappings) {
    it(name + " 对数字、数字字符串、带 aa 字符串结果一致", () => {
      const bare = expectedKey.slice(expectedKey.indexOf("_") + 1);
      expect(mapper(numeric).key).toBe(expectedKey);
      expect(mapper(String(numeric)).key).toBe(expectedKey);
      expect(mapper(bare).key).toBe(expectedKey);
      expect(mapper(numeric).url).toBe(ART_BASE + ART_INDEX[expectedKey].file);
    });
  }

  it("iconForTop 接受 name 与 top_ 前缀两种写法", () => {
    expect(iconForTop("bangzhu").key).toBe("top_bangzhu");
    expect(iconForTop("top_jiasu").key).toBe("top_jiasu");
    expect(iconForTop("zanting").key).toBe("top_zanting");
  });

  it("iconForResource 只认 1..5，越界回 res_1", () => {
    for (const value of [1, 2, 3, 4, 5]) {
      expect(iconForResource(value).key).toBe("res_" + value);
    }
    expect(iconForResource("3").key).toBe("res_3");
    expect(iconForResource(2.9).key).toBe("res_2");
    for (const bad of [0, 6, -2, Number.NaN, "abc"]) {
      expect(iconForResource(bad as number).key, "type=" + String(bad)).toBe("res_1");
    }
  });

  it("表内不存在的 img 回落到统一 fallback 并记入缺失清单", () => {
    expect(totemArt(999).key).toBe(FALLBACK_ART_KEY);
    expect(iconForOpen(999999).url).toBe(FALLBACK_ART_URL);
    expect(missingArtKeys()).toContain("guard_999");
    expect(missingArtKeys()).toContain("open_999999");
  });
});

describe("索引访问与 fallback", () => {
  it("hasArt 支持 ui 前缀容错，未知键为 false", () => {
    expect(hasArt("frame_window")).toBe(true);
    expect(hasArt("ui/frame_window")).toBe(true);
    expect(hasArt("sex2_stage7_v3")).toBe(true);
    expect(hasArt("bgm_main")).toBe(true);
    expect(hasArt("no_such_art_here")).toBe(false);
    expect(hasArt("")).toBe(false);
  });

  it("artUrl / artRef 缺项回落 frame_popup，不抛异常", () => {
    expect(FALLBACK_ART_KEY).toBe("ui/frame_popup");
    expect(FALLBACK_ART_URL).toBe(ART_BASE + "ui/frame_popup.webp");
    expect(artUrl("no_such_art_here")).toBe(FALLBACK_ART_URL);
    expect(artRef("no_such_art_here")).toEqual(FALLBACK_ART);
    expect(artUrl(null as unknown as string)).toBe(FALLBACK_ART_URL);
    expect(artUrl("ui/btn_primary")).toBe(ART_BASE + "ui/btn_primary.webp");
  });

  it("missingArtKeys 去重且排序稳定", () => {
    artUrl("zzz_missing_b");
    artUrl("zzz_missing_b");
    artUrl("zzz_missing_a");
    const picked = missingArtKeys().filter((key) => key.startsWith("zzz_missing_"));
    expect(picked).toEqual(["zzz_missing_a", "zzz_missing_b"]);
    expect(missingArtKeys()).toEqual([...missingArtKeys()].sort());
  });

  it("uiArt 省略或保留 ui/ 前缀等价", () => {
    expect(uiArt("frame_popup").url).toBe(ART_BASE + "ui/frame_popup.webp");
    expect(uiArt("ui/frame_popup").url).toBe(ART_BASE + "ui/frame_popup.webp");
    expect(uiArt("btn_disabled").key).toBe("btn_disabled");
    expect(uiArt("nope_ui_art").key).toBe(FALLBACK_ART_KEY);
  });

  it("audioUrl 拼本地音频路径", () => {
    expect(audioUrl("sfx_click")).toBe(ART_BASE + "audio/sfx_click.mp3");
    expect(audioUrl("voice_emote_301")).toBe(ART_BASE + "audio/voice_emote_301.mp3");
    expect(audioUrl("audio/bgm_main.mp3")).toBe(ART_BASE + "audio/bgm_main.mp3");
    expect(audioUrl("not_in_manifest")).toBe(ART_BASE + "audio/not_in_manifest.mp3");
  });

  it("索引自身结构合法", () => {
    const entries = Object.entries(ART_INDEX);
    expect(entries.length).toBe(173);
    for (const [key, meta] of entries) {
      expect(key.length, key).toBeGreaterThan(0);
      expect(meta.bytes, key).toBeGreaterThan(0);
      expect(meta.file, key).toMatch(/^(avatar|beast|emote|estate|event|icon|infer|totem|ui|audio)\/[^/]+\.(webp|mp3)$/);
      expect(ART_BASE + meta.file, key).toBe(artUrl(key));
    }
  });
});

describe("基础组件静态渲染", () => {
  it("WxButton 禁用时保留 button、写入 title 与 data 属性", () => {
    const html = renderToStaticMarkup(
      createElement(
        WxButton,
        {
          variant: "primary",
          disabled: true,
          disabledReason: "灵石不足",
          "data-testid": "buy-btn",
          "data-guide-id": "estate-buy",
        },
        "购买",
      ),
    );
    expect(html.startsWith("<button")).toBe(true);
    expect(html).toContain('title="灵石不足"');
    expect(html).toContain('data-testid="buy-btn"');
    expect(html).toContain('data-guide-id="estate-buy"');
    expect(html).toContain("wx-btn-primary");
    expect(html).toContain("disabled");
    expect(html).toContain("购买");
  });

  it("WxButton 正常态不带 title，danger 变体带对应类名", () => {
    const html = renderToStaticMarkup(createElement(WxButton, { variant: "danger" }, "重置"));
    expect(html).toContain("wx-btn-danger");
    expect(html).not.toContain("title=");
    expect(html).not.toContain("disabled");
  });

  it("Avatar 圆形裁切并取到女青年头像", () => {
    const html = renderToStaticMarkup(createElement(Avatar, { role: makeRole({ id: 1, sex: 2, age: 25 }), size: 40 }));
    expect(html).toContain('src="' + ART_BASE + 'avatar/sex2_stage4_v2.webp"');
    expect(html).toContain("border-radius:50%");
    expect(html).toContain("object-fit:cover");
    expect(html).toContain("wx-avatar");
  });

  it("Icon/ArtImg 未知素材回落 frame_popup", () => {
    const icon = renderToStaticMarkup(createElement(Icon, { art: "unknown_icon_key", size: 20 }));
    expect(icon).toContain('src="' + FALLBACK_ART_URL + '"');
    expect(icon).toContain("wx-icon");
    const art = renderToStaticMarkup(createElement(ArtImg, { art: artRef("event_512aa") }));
    expect(art).toContain('src="' + ART_BASE + 'event/event_512aa.webp"');
    expect(art).toContain("wx-art");
  });

  it("Tag / EmptyState / ScrollRegion 用统一类名", () => {
    const tag = renderToStaticMarkup(createElement(Tag, { tone: "gold" }, "天灵根"));
    expect(tag).toContain("wx-tag");
    expect(tag).toContain("wx-tag-gold");
    const empty = renderToStaticMarkup(createElement(EmptyState, { text: "暂无成员" }));
    expect(empty).toContain('role="status"');
    expect(empty).toContain("wx-empty");
    const scroll = renderToStaticMarkup(createElement(ScrollRegion, { testId: "list-scroll" }, "内容"));
    expect(scroll).toContain('data-testid="list-scroll"');
    expect(scroll).toContain("wx-scroll");
  });
});

describe.skipIf(!hasManifest)("素材同步完整性（依赖 ../../art-assets/manifest.json）", () => {
  const runtime = hasManifest
    ? (JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as ManifestEntry[]).filter((entry) => entry.kind !== "sample")
    : [];

  it("运行时项 173 条（175 总量 - 2 张 samples）", () => {
    expect(runtime.length).toBe(173);
  });

  it("每条运行时素材都已复制到 public/assets/art 且字节一致", () => {
    for (const entry of runtime) {
      const target = join(PUBLIC_ART_ROOT, entry.file);
      expect(existsSync(target), entry.file).toBe(true);
      expect(statSync(target).size, entry.file).toBe(entry.bytes);
    }
  });

  it("ART_INDEX 与 manifest 一一对应（key/file/尺寸/字节）", () => {
    expect(Object.keys(ART_INDEX).sort()).toEqual(runtime.map((entry) => entry.key).sort());
    for (const entry of runtime) {
      const meta = ART_INDEX[entry.key];
      expect(meta, entry.key).toBeTruthy();
      expect(meta.file, entry.key).toBe(entry.file);
      expect(meta.bytes, entry.key).toBe(entry.bytes);
      if (entry.kind === "audio") {
        expect(meta.width, entry.key).toBe(0);
        expect(meta.height, entry.key).toBe(0);
      } else {
        expect(meta.width, entry.key).toBe(entry.width);
        expect(meta.height, entry.key).toBe(entry.height);
      }
    }
  });
});

describe("sync-art.mjs 缺项即失败", () => {
  const scratchRoots: string[] = [];

  afterAll(() => {
    for (const root of scratchRoots) rmSync(root, { recursive: true, force: true });
  });

  /** 在临时目录搭一个最小工程骨架：脚本按自身位置定位工程根，因此不会碰到真实 public/ 与索引。 */
  function makeScratchProject(manifest: unknown[]): string {
    const root = mkdtempSync(join(tmpdir(), "xiuxian-sync-art-"));
    scratchRoots.push(root);
    const scriptDir = join(root, "miniapps", "xiuxian-family", "scripts");
    mkdirSync(scriptDir, { recursive: true });
    copyFileSync(SCRIPT_PATH, join(scriptDir, "sync-art.mjs"));
    const artDir = join(root, "art-assets");
    mkdirSync(artDir, { recursive: true });
    writeFileSync(join(artDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
    return root;
  }

  function runScript(root: string) {
    return spawnSync(process.execPath, [join(root, "miniapps", "xiuxian-family", "scripts", "sync-art.mjs")], {
      cwd: root,
      encoding: "utf8",
    });
  }

  const samples = [
    { file: "samples/sex1_stage4_v1.webp", kind: "sample", key: "sample_a", source: "avatar", width: 256, height: 256, bytes: 100 },
    { file: "samples/sex2_stage7_v1.webp", kind: "sample", key: "sample_b", source: "avatar", width: 256, height: 256, bytes: 100 },
  ];

  it("源文件缺失时报缺项清单并 exit 1，不写索引", () => {
    const root = makeScratchProject([
      ...samples,
      { file: "avatar/ghost.webp", kind: "avatar", key: "ghost", source: "avatar", width: 256, height: 256, bytes: 100 },
    ]);
    const result = runScript(root);
    const output = String(result.stdout ?? "") + String(result.stderr ?? "");
    expect(result.status).toBe(1);
    expect(output).toContain("素材校验失败");
    expect(output).toContain("源文件不存在");
    expect(existsSync(join(root, "miniapps", "xiuxian-family", "src", "ui", "assets", "artIndex.ts"))).toBe(false);
    expect(existsSync(join(root, "miniapps", "xiuxian-family", "public", "assets", "art"))).toBe(false);
  });

  it("字节数或尺寸不符时报错并 exit 1", () => {
    const root = makeScratchProject([]);
    const artDir = join(root, "art-assets");
    // 造一个 12 字节的非 WebP 文件：先撞字节数校验
    mkdirSync(join(artDir, "avatar"), { recursive: true });
    writeFileSync(join(artDir, "avatar", "bogus.webp"), Buffer.alloc(12, 7));
    const manifest = [
      ...samples,
      { file: "avatar/bogus.webp", kind: "avatar", key: "bogus", source: "avatar", width: 256, height: 256, bytes: 999 },
    ];
    writeFileSync(join(artDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
    const result = runScript(root);
    const output = String(result.stdout ?? "") + String(result.stderr ?? "");
    expect(result.status).toBe(1);
    expect(output).toContain("字节数不符");
    expect(existsSync(join(root, "miniapps", "xiuxian-family", "src", "ui", "assets", "artIndex.ts"))).toBe(false);
  });

  const sourceWebp = join(PROJECT_ROOT, "..", "..", "art-assets", "ui", "frame_popup.webp");

  it.skipIf(!existsSync(sourceWebp))("尺寸不符时按 WebP 头判定并 exit 1", () => {
    const root = makeScratchProject([]);
    const artDir = join(root, "art-assets");
    mkdirSync(join(artDir, "ui"), { recursive: true });
    copyFileSync(sourceWebp, join(artDir, "ui", "frame_popup.webp"));
    const realBytes = statSync(join(artDir, "ui", "frame_popup.webp")).size;
    const manifest = [
      ...samples,
      { file: "ui/frame_popup.webp", kind: "ui", key: "frame_popup", source: "ui", width: 123, height: 456, bytes: realBytes },
    ];
    writeFileSync(join(artDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
    const result = runScript(root);
    const output = String(result.stdout ?? "") + String(result.stderr ?? "");
    expect(result.status).toBe(1);
    expect(output).toContain("尺寸不符");
  });
});
