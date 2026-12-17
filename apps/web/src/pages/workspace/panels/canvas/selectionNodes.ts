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

/**
 * 拖动结束后的收尾：可选把落在分组框里的节点归入该分组，最后让受影响的分组框贴合内容。
 *
 * ACT: 归组默认不做，只有按住 Alt 拖动才归组——否则用户只是想把分组挪开，
 * ACT: 一松手就被别的分组吞进去，画布会越理越乱。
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
  // 所有归属判断使用松手时的矩形，避免先贴合的组吸收原本不相交的节点。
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
  function intersects(node: GraphNode, group: GraphNode) {
    const a = rectangles.get(node.id)!;
    const b = rectangles.get(group.id)!;
    return a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0
      && a.x < b.x + b.width && a.x + a.width > b.x
      && a.y < b.y + b.height && a.y + a.height > b.y;
  }
  let reparented = false;
  const draggedRoots = getSelectionRoots(draggedNodes.filter(node => byId.get(node.id) === node), nodes);
  for (const node of draggedRoots) {
    const parent = byId.get(node.parentNode ?? "");
    ancestors(node).filter(ancestor => ancestor.type === "canvasGroup").forEach(ancestor => affected.add(ancestor));
    if (!options.adopt) continue;
    if (!node.dimensions.width || !node.dimensions.height) continue;
    const retainsParent = parent?.type === "canvasGroup" && intersects(node, parent);
    const target = groups.find(group => {
      const parents = ancestors(group);
      return group !== node && intersects(node, group) && !parents.includes(node) && (!retainsParent || parents.includes(parent));
    }) ?? (retainsParent ? parent : undefined);
    if (target === parent || (!target && parent?.type !== "canvasGroup")) continue;
    const position = rectangles.get(node.id)!;
    const parentPosition = target ? rectangles.get(target.id)! : { x: 0, y: 0 };
    node.parentNode = target?.id;
    node.position = { x: position.x - parentPosition.x, y: position.y - parentPosition.y };
    node.extent = undefined;
    node.expandParent = false;
    reparented = true;
    ancestors(node).filter(ancestor => ancestor.type === "canvasGroup").forEach(ancestor => affected.add(ancestor));
  }

  fitGroupBounds(nodes, affected);
  if (reparented) nodes.splice(0, nodes.length, ...getSelectionTree(nodes, nodes));
}
