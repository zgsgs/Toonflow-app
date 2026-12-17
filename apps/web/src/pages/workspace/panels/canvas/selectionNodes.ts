import type { GraphNode } from "@vue-flow/core";

export function getSelectionRoots(selection: GraphNode[], nodes: GraphNode[]) {
  const selected = new Map(selection.map(node => [node.id, node]));
  const byId = new Map(nodes.map(node => [node.id, node]));
  return [...selected.values()].filter(node => {
    const visited = new Set([node.id]);
    let parentId = node.parentNode;
    while (parentId && !visited.has(parentId)) {
      if (selected.has(parentId)) return false;
      visited.add(parentId);
      parentId = byId.get(parentId)?.parentNode;
    }
    return true;
  });
}

// ACT: 只选中一个分组时，排列的对象是组内子节点，否则打组后按钮会因为"只有一个根节点"而永远不可用。
export function getArrangeTargets(selection: GraphNode[], nodes: GraphNode[]) {
  const roots = getSelectionRoots(selection, nodes);
  if (roots.length === 1 && roots[0]!.type === "canvasGroup") {
    const children = nodes.filter(node => node.parentNode === roots[0]!.id && !node.hidden);
    if (children.length >= 2) return children;
  }
  return roots;
}

export function getSelectionTree(selection: GraphNode[], nodes: GraphNode[]) {
  const children = new Map<string, GraphNode[]>();
  for (const node of nodes) {
    if (!node.parentNode) continue;
    const siblings = children.get(node.parentNode) ?? [];
    siblings.push(node);
    children.set(node.parentNode, siblings);
  }
  const result: GraphNode[] = [];
  const visited = new Set<string>();
  function visit(node: GraphNode) {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    result.push(node);
    children.get(node.id)?.forEach(visit);
  }
  getSelectionRoots(selection, nodes).forEach(visit);
  selection.forEach(visit);
  return result;
}

/**
 * 让分组框贴合内容。
 *
 * ACT: shrink=false 时只允许放大不允许缩小——自动整理发生在图片还没加载完的时候，
 * ACT: 那时量到的尺寸偏小，按它缩小会把素材裁掉，所以自动流程只放大、缩小编排交给人工。
 */
export function fitGroupBounds(nodes: GraphNode[], groups: Set<GraphNode>, options: { shrink?: boolean } = {}) {
  for (const group of getSelectionTree([...groups], nodes).reverse()) {
    if (!groups.has(group)) continue;
    const children = nodes.filter(node => node.parentNode === group.id);
    if (!children.length || children.some(node => !node.dimensions.width || !node.dimensions.height)) continue;
    const left = Math.min(...children.map(node => node.position.x)) - 24;
    const top = Math.min(...children.map(node => node.position.y)) - 40;
    const fittedWidth = Math.max(...children.map(node => node.position.x + node.dimensions.width)) - left + 24;
    const fittedHeight = Math.max(...children.map(node => node.position.y + node.dimensions.height)) - top + 24;
    const current = typeof group.style === "function" ? group.style(group) : group.style;
    const keepWidth = Number.parseFloat(String(current?.width ?? "")) || 0;
    const keepHeight = Number.parseFloat(String(current?.height ?? "")) || 0;
    const shrink = options.shrink !== false;
    const width = shrink ? fittedWidth : Math.max(fittedWidth, keepWidth);
    const height = shrink ? fittedHeight : Math.max(fittedHeight, keepHeight);
    if (left || top) {
      group.position = { x: group.position.x + left, y: group.position.y + top };
      for (const child of children) child.position = { x: child.position.x - left, y: child.position.y - top };
    }
    const style = typeof group.style === "function" ? group.style(group) : group.style;
    group.style = { ...style, width: `${width}px`, height: `${height}px` };
    group.dimensions = { width, height };
  }
}

/** 判定归属的面积门槛：节点落在分组里的面积占比达到这个比例才算「进组」，低于它就算「出组」。 */
const MEMBERSHIP_RATIO = 0.5;

/**
 * 拖动结束后的收尾：按「1/2 法则」判定节点进出分组，最后让受影响的分组框贴合内容。
 *
 * ACT: 节点与分组框的交接面积 ≥ 50% 节点面积 → 归属该分组（分组框随之贴合包住它）；
 * ACT: 已经属于某分组、松手时交接面积 < 50% → 脱离该分组，落点按绝对坐标保留，分组框收回到剩下的内容。
 * ACT: 普通节点进出分组全自动判定，不用按键；分组之间的嵌套仍然只认 Alt，避免拖分组时被别的分组吞掉。
 */
export function finishGroupDrag(nodes: GraphNode[], draggedNodes: GraphNode[], options: { adopt?: boolean } = {}) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const affected = new Set<GraphNode>();
  function ancestors(node: GraphNode) {
    const result: GraphNode[] = [];
    const visited = new Set([node.id]);
    let parent = byId.get(node.parentNode ?? "");
    while (parent && !visited.has(parent.id)) {
      visited.add(parent.id);
      result.push(parent);
      parent = byId.get(parent.parentNode ?? "");
    }
    return result;
  }
  // 所有归属判断使用松手时的绝对矩形，避免先贴合的组吸收原本不相交的节点。
  const rectangles = new Map(nodes.map(node => {
    const parents = ancestors(node);
    const position = parents.reduce((point, parent) => ({ x: point.x + parent.position.x, y: point.y + parent.position.y }), { ...node.position });
    return [node.id, { ...position, ...node.dimensions, depth: parents.length }];
  }));
  const groups = nodes.filter(node => node.type === "canvasGroup" && !node.hidden).sort((a, b) => {
    const first = rectangles.get(a.id)!;
    const second = rectangles.get(b.id)!;
    return second.depth - first.depth || first.width * first.height - second.width * second.height;
  });
  /** 节点落在分组框内的面积，占节点自身面积的比例（0…1）。 */
  function coverage(node: GraphNode, group: GraphNode) {
    const a = rectangles.get(node.id)!;
    const b = rectangles.get(group.id)!;
    if (!(a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0)) return 0;
    const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    if (width <= 0 || height <= 0) return 0;
    return (width * height) / (a.width * a.height);
  }
  /** 把节点挂到 target 下（target 为空即脱离到画布根层），位置按绝对坐标重新换算。 */
  function reparent(node: GraphNode, target: GraphNode | undefined) {
    const position = rectangles.get(node.id)!;
    const parentPosition = target ? rectangles.get(target.id)! : { x: 0, y: 0 };
    node.parentNode = target?.id;
    node.position = { x: position.x - parentPosition.x, y: position.y - parentPosition.y };
    node.extent = undefined;
    node.expandParent = false;
  }
  let reparented = false;
  const draggedRoots = getSelectionRoots(draggedNodes.filter(node => byId.get(node.id) === node), nodes);
  for (const node of draggedRoots) {
    if (!node.dimensions.width || !node.dimensions.height) continue;
    const parent = byId.get(node.parentNode ?? "");
    const parentIsGroup = parent?.type === "canvasGroup";
    ancestors(node).filter(ancestor => ancestor.type === "canvasGroup").forEach(ancestor => affected.add(ancestor));
    if (node.type === "canvasGroup") {
      // 分组嵌套不自动判定，只有明确按住 Alt 才归组，否则拖两个分组互相靠近就被吞掉。
      if (!options.adopt) continue;
      const target = groups.find(group => group !== node && coverage(node, group) >= MEMBERSHIP_RATIO
        && !ancestors(group).includes(node) && !ancestors(node).some(ancestor => ancestor.id === group.id)) ?? (parentIsGroup ? parent : undefined);
      if (target === parent || (!target && !parentIsGroup)) continue;
      reparent(node, target);
      reparented = true;
      ancestors(node).filter(ancestor => ancestor.type === "canvasGroup").forEach(ancestor => affected.add(ancestor));
      continue;
    }
    // 普通节点：先判「出组」，再判「进组」。
    if (parentIsGroup && coverage(node, parent) < MEMBERSHIP_RATIO) {
      const grandParent = byId.get(parent.parentNode ?? "");
      reparent(node, grandParent);
      affected.add(parent);
      reparented = true;
    }
    const owner = byId.get(node.parentNode ?? "");
    if (owner?.type === "canvasGroup" && coverage(node, owner) >= MEMBERSHIP_RATIO) continue;
    const target = groups.find(group => group.id !== node.parentNode && coverage(node, group) >= MEMBERSHIP_RATIO
      && !ancestors(group).includes(node) && !ancestors(node).some(ancestor => ancestor.id === group.id));
    if (!target) continue;
    reparent(node, target);
    affected.add(target);
    reparented = true;
    ancestors(node).filter(ancestor => ancestor.type === "canvasGroup").forEach(ancestor => affected.add(ancestor));
  }

  // 出组的分组框要收回、进组的分组框要包住，两者都按内容重新贴合。
  fitGroupBounds(nodes, affected);
  if (reparented) nodes.splice(0, nodes.length, ...getSelectionTree(nodes, nodes));
}

/**
 * 拖动结束后被防堆叠推开的节点，可能已经挪出了刚归入的分组框。
 * 这里把它们的祖先分组按「只放大不缩小」重新贴合一次，让框把节点仍包在里面。
 */
export function growGroupsAround(nodes: GraphNode[], nodeIds: string[]) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const groups = new Set<GraphNode>();
  for (const id of nodeIds) {
    const visited = new Set<string>([id]);
    let parent = byId.get(byId.get(id)?.parentNode ?? "");
    while (parent && !visited.has(parent.id)) {
      visited.add(parent.id);
      if (parent.type === "canvasGroup") groups.add(parent);
      parent = byId.get(parent.parentNode ?? "");
    }
  }
  if (groups.size) fitGroupBounds(nodes, groups, { shrink: false });
}
