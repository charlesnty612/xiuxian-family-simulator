import type { RoleInfo1Row } from "../../core/types.js";

/**
 * 家谱血脉树布局（原作 SJHomehMap：自族长沿 child[] 递归、夫妇并排、子女挂其下；
 * 原作 Buchheim 算法在网页版简化为整宽均分布局，语义不变：子树不重叠、父母居中于子女之上）。
 * 纯函数：只读 roleInfo1.objs 与根 id，输出每个人的中心坐标与连线。
 */

export const TREE_SLOT_W = 150;
export const TREE_ROW_H = 118;
export const TREE_NODE_H = 64;

export interface PersonNode {
  id: number;
  x: number;
  y: number;
  depth: number;
  role: "primary" | "spouse";
  unitPrimaryId: number;
}

export interface TreeEdge {
  fromUnitPrimaryId: number;
  toUnitPrimaryId: number;
  parentCenterX: number;
  parentY: number;
  childCenterX: number;
  childY: number;
}

export interface FamilyLayout {
  persons: PersonNode[];
  edges: TreeEdge[];
  width: number;
  height: number;
  rootId: number | null;
}

interface CoupleUnit {
  primaryId: number;
  spouseId: number | null;
  children: CoupleUnit[];
  width: number;
}

function rowOf(objs: Record<string, RoleInfo1Row>, id: number): RoleInfo1Row | undefined {
  return objs[String(id)];
}

export function layoutFamilyTree(
  objs: Record<string, RoleInfo1Row>,
  rootId: number,
  /** 槽宽：默认 150（480 基准与横屏）；手机窄屏传 112 让 3 张节点卡一屏放得下。 */
  slotW: number = TREE_SLOT_W,
): FamilyLayout {
  const root = rowOf(objs, rootId);
  if (!root) return { persons: [], edges: [], width: 0, height: 0, rootId: null };

  const visited = new Set<number>();

  function build(primaryId: number): CoupleUnit {
    const primary = rowOf(objs, primaryId) as RoleInfo1Row;
    visited.add(primaryId);
    let spouseId: number | null = null;
    const peiou = primary.peiou;
    if (typeof peiou === "number" && peiou !== primaryId && rowOf(objs, peiou) && !visited.has(peiou)) {
      spouseId = peiou;
      visited.add(peiou);
    }
    const childIds: number[] = [];
    const seen = new Set<number>();
    const collect = (ids: unknown): void => {
      if (!Array.isArray(ids)) return;
      for (const cid of ids) {
        if (typeof cid !== "number" || seen.has(cid)) continue;
        seen.add(cid);
        if (!rowOf(objs, cid)) continue;
        if (visited.has(cid)) continue;
        childIds.push(cid);
      }
    };
    collect(primary.child);
    if (spouseId !== null) collect(rowOf(objs, spouseId)?.child);
    const children = childIds.map((cid) => build(cid));
    const ownWidth = slotW * (spouseId !== null ? 2 : 1);
    const childrenWidth = children.reduce((sum, c) => sum + c.width, 0);
    return { primaryId, spouseId, children, width: Math.max(ownWidth, childrenWidth) };
  }

  const tree = build(rootId);
  const persons: PersonNode[] = [];
  const edges: TreeEdge[] = [];
  let maxDepth = 0;

  function place(unit: CoupleUnit, left: number, depth: number): number {
    maxDepth = Math.max(maxDepth, depth);
    const centerX = left + unit.width / 2;
    const y = depth * TREE_ROW_H + TREE_NODE_H / 2;
    const primaryX = unit.spouseId !== null ? centerX - slotW / 2 : centerX;
    persons.push({ id: unit.primaryId, x: primaryX, y, depth, role: "primary", unitPrimaryId: unit.primaryId });
    if (unit.spouseId !== null) {
      persons.push({ id: unit.spouseId, x: centerX + slotW / 2, y, depth, role: "spouse", unitPrimaryId: unit.primaryId });
    }
    const childrenWidth = unit.children.reduce((sum, c) => sum + c.width, 0);
    let childLeft = centerX - childrenWidth / 2;
    for (const child of unit.children) {
      const childCenterX = place(child, childLeft, depth + 1);
      edges.push({
        fromUnitPrimaryId: unit.primaryId,
        toUnitPrimaryId: child.primaryId,
        parentCenterX: centerX,
        parentY: y,
        childCenterX,
        childY: (depth + 1) * TREE_ROW_H + TREE_NODE_H / 2,
      });
      childLeft += child.width;
    }
    return centerX;
  }

  place(tree, 0, 0);
  persons.sort((a, b) => a.depth - b.depth || a.x - b.x);
  return { persons, edges, width: tree.width, height: (maxDepth + 1) * TREE_ROW_H, rootId };
}
