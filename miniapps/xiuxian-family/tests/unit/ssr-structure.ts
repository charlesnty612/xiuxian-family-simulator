/**
 * SSR 结构断言小工具（node 环境，无 jsdom）。
 *
 * 只做一件事：把 renderToStaticMarkup 出来的 HTML 串解析成节点树，
 * 以便断言「某元素是不是某容器的后代」「某元素的 class / style / data-testid 是什么」。
 * 这是纯正则的极简解析器，只认标签名、class、data-testid、style 与自闭合；
 * 不处理注释、不处理属性里的 `>`（产品 SSR 里没有这种写法），够用即可，不引入新依赖。
 */

export interface MiniNode {
  tag: string;
  cls: string[];
  testid: string;
  attrs: Record<string, string>;
  parent: MiniNode | null;
  children: MiniNode[];
}

const VOID_TAGS = new Set(["img", "br", "hr", "input", "meta", "link", "source", "path", "circle", "rect", "use"]);

export function parseHtml(html: string): MiniNode[] {
  const roots: MiniNode[] = [];
  const stack: MiniNode[] = [];
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|[^<>])*?)(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html)) !== null) {
    const closing = m[1] === "/";
    const tag = m[2].toLowerCase();
    const attrText = m[3] || "";
    const selfClose = m[4] === "/";
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const attrs: Record<string, string> = {};
    const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*"([^"]*)")?/g;
    let a: RegExpExecArray | null;
    while ((a = attrRe.exec(attrText)) !== null) attrs[a[1].toLowerCase()] = a[2] ?? "";
    const node: MiniNode = {
      tag,
      cls: (attrs.class ?? "").split(/\s+/).filter(Boolean),
      testid: attrs["data-testid"] ?? "",
      attrs,
      parent: stack.length > 0 ? stack[stack.length - 1] : null,
      children: [],
    };
    if (node.parent) node.parent.children.push(node);
    else roots.push(node);
    if (!selfClose && !VOID_TAGS.has(tag)) stack.push(node);
  }
  return roots;
}

export function walk(roots: MiniNode[], visit: (n: MiniNode) => void): void {
  for (const n of roots) {
    visit(n);
    walk(n.children, visit);
  }
}

export function byTestId(roots: MiniNode[], testid: string): MiniNode | undefined {
  let hit: MiniNode | undefined;
  walk(roots, (n) => {
    if (!hit && n.testid === testid) hit = n;
  });
  return hit;
}

export function byClass(roots: MiniNode[], cls: string): MiniNode[] {
  const out: MiniNode[] = [];
  walk(roots, (n) => {
    if (n.cls.includes(cls)) out.push(n);
  });
  return out;
}

/** 从父到根的祖先链（不含自身）。 */
export function ancestors(node: MiniNode): MiniNode[] {
  const out: MiniNode[] = [];
  let cur = node.parent;
  while (cur) {
    out.push(cur);
    cur = cur.parent;
  }
  return out;
}

export function ancestorClasses(node: MiniNode): string {
  return ancestors(node).map((n) => n.cls.join(".")).join(" | ");
}

/** 取出 @media (query) 的整块花括号内容，用于断言断点里到底写了什么。 */
export function mediaBlock(css: string, query: string): string {
  const at = css.indexOf("@media (" + query + ")");
  if (at < 0) throw new Error("找不到媒体查询 @media (" + query + ")");
  const open = css.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  throw new Error("@media (" + query + ") 花括号未闭合");
}
