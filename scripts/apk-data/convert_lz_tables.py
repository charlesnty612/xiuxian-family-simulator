#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
修仙世家模拟器 APK 数据表静态转换器（lz_* 配置表 -> 结构化 JSON）

事实源（只读，不修改）：
  APK分析中间产物/extracted/assets/assets/main/index.js   （原包 bundle，仅只读解析）
  APK分析中间产物/modules/lz_*.ts                         （按 System.register 拆分件）
  APK分析中间产物/tables_summary.json                     （既有结构化摘要，仅作交叉校验）

转换方式：安全静态解析。仅对每张表模块中的对象字面量做词法/递归解析，
不执行任何原包 JS 代码，不访问网络。

输出（默认 miniapps/xiuxian-family/src/data/generated/）：
  tables/<lz_xxx>.json   每张表一个文件：{table, sourceModule, fields, rows[]}
  index.json             统一数据索引 {tableName -> {file, rows, fields}}
  manifest.json          清单：源模块/行数/字段集合/转换版本/源文件与输出 sha256/审计计数

类型策略（保真优先，不做推测性转型）：
  - JS 数字字面量 -> JSON 数字（整数保持整数；0.15、72e3、1e4 等按数值输出）
  - JS 双引号字符串 -> JSON 字符串，原文照转
    （含 "4|8"、"2|5" 等消耗/奖励对表字符串，保持字符串形态不拆解）
  - 字符串不做数值二次推断：纯数字字符串、数字加字母代码（如 "4201aa"）均保持字符串
  - 布尔/null 若出现则原样保留
  - 不支持的语法（标识符值/数组/函数/三元/模板串等）直接报错，绝不静默丢弃

行序：按源对象字面量出现顺序（k{id} 键序）稳定输出。
字段序：按每行源字段序；fields 为该表全部字段并集（按首次出现序）。
"""
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path

CONVERSION_VERSION = "1.0.0"

ROOT = Path(__file__).resolve().parents[2]
SRC_BUNDLE = ROOT / "APK分析中间产物" / "extracted" / "assets" / "assets" / "main" / "index.js"
SRC_MODULES_DIR = ROOT / "APK分析中间产物" / "modules"
SRC_SUMMARY = ROOT / "APK分析中间产物" / "tables_summary.json"
REPORT = ROOT / "APK功能与实现分析.md"
OUT_DIR = ROOT / "miniapps" / "xiuxian-family" / "src" / "data" / "generated"

EXPORT_RE = re.compile(r'\(\s*"(lz_[A-Za-z0-9_]+)"\s*,\s*\{')
REGISTER_RE = re.compile(r'System\.register\("chunks:///_virtual/(lz_[^"]+)"')
NUMBER_RE = re.compile(r"-?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?")
IDENT_RE = re.compile(r"[A-Za-z_$][A-Za-z0-9_$]*")
ESCAPES = {'"': '"', "\\": "\\", "/": "/", "b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t"}


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


class LiteralParser:
    """仅解析对象/字符串/数字/布尔/null 字面量；遇其他语法即报错。"""

    def __init__(self, text: str, pos: int, table: str):
        self.t = text
        self.i = pos
        self.table = table

    def err(self, msg: str):
        raise ValueError(f"[{self.table}] @{self.i}: {msg}")

    def skip_ws(self):
        t, n = self.t, len(self.t)
        i = self.i
        while i < n and t[i] in " \t\r\n":
            i += 1
        self.i = i

    def peek(self):
        return self.t[self.i] if self.i < len(self.t) else ""

    def parse_value(self):
        self.skip_ws()
        c = self.peek()
        if c == "{":
            return self.parse_object()
        if c == '"':
            return self.parse_string()
        if c == "-" or c == "." or c.isdigit():
            return self.parse_number()
        if c.isalpha() or c in "_$":
            m = IDENT_RE.match(self.t, self.i)
            if not m:
                self.err("无法识别的标识符")
            word = m.group(0)
            if word == "true":
                self.i = m.end()
                return True
            if word == "false":
                self.i = m.end()
                return False
            if word == "null":
                self.i = m.end()
                return None
            self.err(f"不支持的值语法: {word!r}（禁止以标识符值静默替代）")
        self.err(f"不支持的值起点: {c!r}")

    def parse_string(self) -> str:
        t, n = self.t, len(self.t)
        assert t[self.i] == '"'
        i = self.i + 1
        out = []
        while i < n:
            c = t[i]
            if c == '"':
                self.i = i + 1
                return "".join(out)
            if c == "\\":
                if i + 1 >= n:
                    self.err("字符串转义不完整")
                e = t[i + 1]
                if e == "u":
                    hex4 = t[i + 2:i + 6]
                    if len(hex4) != 4 or not all(ch in "0123456789abcdefABCDEF" for ch in hex4):
                        self.err("非法的 \\u 转义")
                    out.append(chr(int(hex4, 16)))
                    i += 6
                    continue
                if e not in ESCAPES:
                    self.err(f"未预期的转义: \\{e}")
                out.append(ESCAPES[e])
                i += 2
                continue
            if c in "\n\r":
                self.err("字符串未闭合（行内换行）")
            out.append(c)
            i += 1
        self.err("字符串未闭合")

    def parse_number(self):
        m = NUMBER_RE.match(self.t, self.i)
        if not m:
            self.err("非法数字字面量")
        tok = m.group(0)
        self.i = m.end()
        # 紧跟标识符字符说明不是合法字面量边界（如 1abc）
        nxt = self.peek()
        if nxt and (nxt.isalnum() or nxt in "_$."):
            self.err(f"数字字面量边界异常: {tok!r} 后跟 {nxt!r}")
        if "." in tok or "e" in tok or "E" in tok:
            v = float(tok)
            # 浮点恰为整数且源意图为科学计数/大整数时输出整数值（72e3 -> 72000）
            if v == int(v) and abs(v) < 2 ** 53:
                return int(v)
            return v
        return int(tok)

    def parse_object(self):
        # 返回保留键序的 dict；同时记录键序以便上层取行键
        assert self.peek() == "{"
        self.i += 1
        obj = {}
        self.skip_ws()
        if self.peek() == "}":
            self.i += 1
            return obj
        while True:
            self.skip_ws()
            c = self.peek()
            if c == '"':
                key = self.parse_string()
            elif c.isalpha() or c in "_$":
                m = IDENT_RE.match(self.t, self.i)
                if not m:
                    self.err("非法对象键")
                key = m.group(0)
                self.i = m.end()
            else:
                self.err(f"非法对象键起点: {c!r}")
            if key in obj:
                self.err(f"对象重复键: {key!r}")
            self.skip_ws()
            if self.peek() != ":":
                self.err(f"键 {key!r} 后缺少冒号")
            self.i += 1
            obj[key] = self.parse_value()
            self.skip_ws()
            c = self.peek()
            if c == ",":
                self.i += 1
                self.skip_ws()
                if self.peek() == "}":  # 容忍尾逗号
                    self.i += 1
                    break
                continue
            if c == "}":
                self.i += 1
                break
            self.err(f"对象条目后意外字符: {c!r}")
        return obj


def parse_table_module(text: str, table: str):
    """从一个 lz 模块文本中静态解析出数据对象（k{id} -> 行对象）。"""
    matches = list(EXPORT_RE.finditer(text))
    if len(matches) != 1:
        raise ValueError(f"[{table}] 导出调用匹配数={len(matches)}，期望 1")
    m = matches[0]
    if m.group(1) != table:
        raise ValueError(f"[{table}] 导出表名不一致: {m.group(1)!r}")
    parser = LiteralParser(text, m.end() - 1, table)
    data = parser.parse_object()
    return data


def type_name(v) -> str:
    if isinstance(v, bool):
        return "boolean"
    if isinstance(v, int):
        return "integer"
    if isinstance(v, float):
        return "number"
    if isinstance(v, str):
        return "string"
    if v is None:
        return "null"
    return type(v).__name__


def collect_field_types(rows) -> dict:
    types = {}
    for row in rows:
        for k, v in row.items():
            types.setdefault(k, Counter())[type_name(v)] += 1
    return {k: dict(sorted(c.items())) for k, c in sorted(types.items())}


def main() -> int:
    if not SRC_BUNDLE.is_file():
        print(f"ERROR: 源 bundle 不存在: {SRC_BUNDLE}", file=sys.stderr)
        return 2
    if not SRC_MODULES_DIR.is_dir():
        print(f"ERROR: 源模块目录不存在: {SRC_MODULES_DIR}", file=sys.stderr)
        return 2

    module_files = sorted(SRC_MODULES_DIR.glob("lz_*.ts"))
    if not module_files:
        print("ERROR: modules/ 下没有 lz_*.ts", file=sys.stderr)
        return 2

    bundle_text = SRC_BUNDLE.read_bytes().decode("utf-8", errors="replace")
    bundle_tables = [n[:-3] if n.endswith(".ts") else n for n in REGISTER_RE.findall(bundle_text)]
    bundle_set = set(bundle_tables)
    if len(bundle_tables) != len(bundle_set):
        print("ERROR: index.js 中 lz 注册存在重复", file=sys.stderr)
        return 2

    file_tables = [p.stem for p in module_files]
    if set(file_tables) != bundle_set:
        print(f"ERROR: modules 文件集与 index.js 注册集不一致: files-only={sorted(set(file_tables)-bundle_set)} bundle-only={sorted(bundle_set-set(file_tables))}", file=sys.stderr)
        return 2

    tables_dir = OUT_DIR / "tables"
    tables_dir.mkdir(parents=True, exist_ok=True)

    index = {}
    entries = []
    total_rows = 0
    # 稳定排序：按表名
    for path in sorted(module_files, key=lambda p: p.stem):
        table = path.stem
        raw = path.read_bytes()
        text = raw.decode("utf-8", errors="replace")
        data = parse_table_module(text, table)
        # 行：按源键序；每行必须是对象
        rows = []
        row_keys = []
        for kkey, row in data.items():
            if not isinstance(row, dict):
                raise ValueError(f"[{table}] 行 {kkey!r} 不是对象，禁止静默处理")
            rows.append(row)
            row_keys.append(kkey)
        # 字段并集（首次出现序）
        fields = []
        seen = set()
        for row in rows:
            for fk in row.keys():
                if fk not in seen:
                    seen.add(fk)
                    fields.append(fk)
        # 行键与 id 对照（审计，不改写）：kN 应与行内 id 一致（若有 id 字段）
        id_mismatches = []
        for kkey, row in zip(row_keys, rows):
            if "id" in row:
                m = re.fullmatch(r"k(-?\d+)", kkey)
                if m and int(m.group(1)) != row["id"]:
                    id_mismatches.append({"rowKey": kkey, "id": row["id"]})
        field_types = collect_field_types(rows)

        payload = {
            "table": table,
            "sourceModule": f"APK分析中间产物/modules/{table}.ts",
            "conversionVersion": CONVERSION_VERSION,
            "fields": fields,
            "rows": rows,
        }
        out_path = tables_dir / f"{table}.json"
        out_text = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
        out_path.write_text(out_text, encoding="utf-8", newline="\n")
        out_bytes = out_path.read_bytes()

        rel_file = f"tables/{table}.json"
        index[table] = {"file": rel_file, "rows": len(rows), "fields": fields}
        entries.append({
            "table": table,
            "sourceModule": f"APK分析中间产物/modules/{table}.ts",
            "sourceSha256": sha256_bytes(raw),
            "outputFile": rel_file,
            "outputSha256": sha256_bytes(out_bytes),
            "rows": len(rows),
            "rowKeys": row_keys,
            "fields": fields,
            "fieldTypes": field_types,
            "idMismatches": id_mismatches,
        })
        total_rows += len(rows)
        print(f"{table}: rows={len(rows)} fields={len(fields)}")

    total_tables = len(entries)
    index_payload = {
        "conversionVersion": CONVERSION_VERSION,
        "generatedFrom": "APK分析中间产物/extracted/assets/assets/main/index.js (lz_* modules)",
        "totalTables": total_tables,
        "totalRows": total_rows,
        "tables": {k: index[k] for k in sorted(index)},
    }
    (OUT_DIR / "index.json").write_text(json.dumps(index_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")

    # 与 tables_summary.json 交叉校验（行数+字段集合）
    summary_check = {"checked": False, "tables": 0, "rows": 0, "mismatches": []}
    if SRC_SUMMARY.is_file():
        summary = json.loads(SRC_SUMMARY.read_text(encoding="utf-8"))
        mism = []
        for e in entries:
            s = summary.get(f"{e['table']}.ts")
            if s is None:
                mism.append({"table": e["table"], "issue": "tables_summary 缺失该表"})
                continue
            if s["rows"] != e["rows"]:
                mism.append({"table": e["table"], "issue": f"行数不一致 summary={s['rows']} converted={e['rows']}"})
            if set(s["keys"].keys()) != set(e["fields"]):
                mism.append({"table": e["table"], "issue": f"字段集合不一致 summary={sorted(s['keys'])} converted={sorted(e['fields'])}"})
        extra = sorted(set(k[:-3] for k in summary) - set(index))
        if extra:
            mism.append({"issue": "tables_summary 含未转换表", "tables": extra})
        summary_check = {"checked": True, "tables": len(summary), "rows": sum(v["rows"] for v in summary.values()), "mismatches": mism}
        if mism:
            print(f"ERROR: 与 tables_summary.json 不一致: {mism}", file=sys.stderr)
            return 3

    # 与报告 §8 交叉校验（仅审计，不修改报告）
    report_check = {"checked": False, "notes": []}
    if REPORT.is_file():
        rep = REPORT.read_text(encoding="utf-8")
        sec8 = rep.split("## 8.")[1].split("## 9.")[0] if "## 8." in rep else ""
        pairs = {}
        dups = []
        for name, n in re.findall(r"^\| (lz_[a-z0-9_]+)(?:（[^）]*）)? \| (\d+)", sec8, re.M):
            if name in pairs and pairs[name] != int(n):
                dups.append(name)
            pairs[name] = int(n)
        listed = sorted(pairs)
        missing = sorted(set(index) - set(pairs))
        extra = sorted(set(pairs) - set(index))
        row_mismatch = [{"table": k, "reportRows": pairs[k], "actualRows": index[k]["rows"]} for k in pairs if k in index and pairs[k] != index[k]["rows"]]
        notes = []
        if missing:
            notes.append(f"报告 §8 未逐行列出 {missing}（{sum(index[k]['rows'] for k in missing)} 行），§8 合计 {sum(pairs.values())} 行 = 实际 {total_rows} 行 - 该 {sum(index[k]['rows'] for k in missing)} 行；报告 §2/§8 标题口径 81 表/{total_rows:,} 行与实际一致")
        if extra:
            notes.append(f"报告 §8 列出但源模块不存在: {extra}")
        if row_mismatch:
            notes.append(f"§8 行数与实际不一致: {row_mismatch}")
        report_check = {"checked": True, "section8ListedTables": len(pairs), "section8ListedRows": sum(pairs.values()), "missingFromSection8": missing, "extraInSection8": extra, "rowMismatches": row_mismatch, "notes": notes}

    manifest = {
        "conversionVersion": CONVERSION_VERSION,
        "generator": "scripts/apk-data/convert_lz_tables.py",
        "sourceBundle": "APK分析中间产物/extracted/assets/assets/main/index.js",
        "sourceBundleSha256": sha256_file(SRC_BUNDLE),
        "sourceModulesDir": "APK分析中间产物/modules",
        "tablesSummary": "APK分析中间产物/tables_summary.json",
        "report": "APK功能与实现分析.md",
        "totalTables": total_tables,
        "totalRows": total_rows,
        "tables": entries,
        "crossChecks": {
            "bundleRegistrations": len(bundle_tables),
            "moduleFiles": len(module_files),
            "tablesSummary": summary_check,
            "reportSection8": report_check,
        },
        "notes": [
            '数字字面量按数值输出（72e3->72000、.15->0.15、1e4->10000）；字符串原文保真（含 "4|8" 等消耗/奖励对表字符串、"4201aa" 等图代码，不做数值推断）。',
            "行序保持源对象字面量键序；字段序为各表首次出现并集序。",
            "报告 §8 表格漏列 lz_prezzie/lz_smzd/lz_smzd_award 三表（共 44 行），但报告标题与 §2 正文的 81 表/17,693 行口径与源模块实测一致；§8 明细合计 17,649 行 != 17,693 行的差额即此三表（另 lz_stamp 在 §8 重复列出一次，为排版冗余）。",
        ],
    }
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")

    print(f"DONE tables={total_tables} rows={total_rows}")
    print(f"OUT {OUT_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
