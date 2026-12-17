import { nextTick } from "vue";
import type { useVueFlow } from "@vue-flow/core";
import { graphlib, layout } from "@dagrejs/dagre";
import { fitGroupBounds, getSelectionTree } from "./selectionNodes";

/** 资产区与生产区之间的分隔带宽度（画布单位），够连线穿过又不显得挤。 */
const ZONE_GAP = 600;
/** 资产单元之间的竖向间距。 */
const UNIT_GAP = 140;

type Flow = ReturnType<typeof useVueFlow>;
type Snapshot = { id: string; position: { x: number; y: number } }[];

/**
 * 分区整理：把「资产」放左区、把「生产流程」放右区，中间留一条分隔带。
 *
 * 判定规则：生成类节点（type 含 Generation）或任何有上游输入的节点算生产；其余展示型节点算资产。
 * 分组框整体移动，组内节点保持现有相对位置（Vue Flow 里子节点坐标相对父节点）。
 */
export async function arrangeCanvasByZones(flow: Flow, signal?: AbortSignal, getNodes = () => flow.getNodes.value) {
  signal?.throwIfAborted();
  await nextTick();
  flow.updateNodeInternals(getNodes().map(node => node.id));
  await nextTick();
  signal?.throwIfAborted();

  const allNodes = getNodes();
  const snapshot: Snapshot = allNodes.map(node => ({ id: node.id, position: { ...node.position } }));
  if (!allNodes.length) return { snapshot, viewport: { ...flow.viewport.value }, arrangedNodeIds: [] as string[] };

  // ACT: 分列前先把每个分组框贴合到实际内容。框比内容大就会把邻居推远、框比内容小就会盖住邻居，
  // ACT: 贴合后按框打包才能真正做到互不遮挡（含嵌套分组，从最内层往外逐层贴合）。
  fitGroupBounds(allNodes, new Set(allNodes.filter(node => node.type === "canvasGroup")));
  await nextTick();
  flow.updateNodeInternals(allNodes.map(node => node.id));
  await nextTick();
  signal?.throwIfAborted();

  const roots = allNodes.filter(node => !node.parentNode);
  const units = roots.map(root => {
    const children = allNodes.filter(node => node.parentNode === root.id);
    // ACT: 分组框偶尔仍小于子节点（子节点尺寸未测到时 fitGroupBounds 会跳过），这里按两者取大，保证不会压到邻居。
    const extents = children.filter(child => child.dimensions.width > 0 && child.dimensions.height > 0)
      .map(child => ({ right: child.position.x + child.dimensions.width, bottom: child.position.y + child.dimensions.height }));
    const width = Math.max(root.dimensions.width, ...extents.map(extent => extent.right));
    const height = Math.max(root.dimensions.height, ...extents.map(extent => extent.bottom));
    return { root, children, width, height };
  });

  const incoming = new Set(flow.getEdges.value.map(edge => `${edge.target}`));
  const producedRootIds = new Set<string>();
  const rootOf = new Map<string, string>();
  for (const node of getSelectionTree(allNodes, allNodes)) {
    const rootId = node.parentNode ? rootOf.get(node.parentNode) : node.id;
    if (rootId) rootOf.set(node.id, rootId);
  }

  const isProduced = (id: string) => {
    const node = allNodes.find(item => item.id === id);
    if (!node) return false;
    const type = String(node.type ?? "");
    if (/generation/i.test(type)) return true;
    return incoming.has(id);
  };

  for (const unit of units) {
    const members = [unit.root.id, ...unit.children.map(child => child.id)];
    if (members.some(isProduced)) producedRootIds.add(unit.root.id);
  }

  const assets = units.filter(unit => !producedRootIds.has(unit.root.id));
  const produced = units.filter(unit => producedRootIds.has(unit.root.id));
  if (!assets.length || !produced.length) {
    throw new Error("当前画布只有一类节点，无法分区：请确认既有素材类节点，也有生成类节点");
  }

  const origin = {
    x: Math.min(...roots.map(node => node.position.x)),
    y: Math.min(...roots.map(node => node.position.y)),
  };

  // ACT: 左区按当前上下顺序分列排资产，单列超过 COLUMN_LIMIT 就换下一列，避免排成一条又长又细的竖线。
  // ACT: 空分组（没有子节点）单独排在最后一列，避免一个 3000 高的空框把真正的资产挤到下一列。
  const hasContent = (unit: typeof assets[number]) => unit.children.length > 0;
  const filled = assets.filter(hasContent).sort((left, right) => left.root.position.y - right.root.position.y);
  const empty = assets.filter(unit => !hasContent(unit)).sort((left, right) => right.height - left.height);
  const assetSorted = [...filled, ...empty];
  const COLUMN_LIMIT = 2200;
  const positions: Snapshot = [];
  let columnX = origin.x;
  let columnY = origin.y;
  let columnWidth = 0;
  for (const unit of assetSorted) {
    if (!hasContent(unit) && columnY > origin.y) {
      columnX += columnWidth + UNIT_GAP;
      columnY = origin.y;
      columnWidth = 0;
    }
    if (columnY > origin.y && columnY + unit.height - origin.y > COLUMN_LIMIT) {
      columnX += columnWidth + UNIT_GAP;
      columnY = origin.y;
      columnWidth = 0;
    }
    positions.push({ id: unit.root.id, position: { x: columnX, y: columnY } });
    columnY += unit.height + UNIT_GAP;
    columnWidth = Math.max(columnWidth, unit.width);
  }
  const assetColumnWidth = columnX + columnWidth - origin.x;

  // ACT: 右区按连通关系重新做一次从左到右的流程排布，只算生产单元。
  const graph = new graphlib.Graph();
  const nodeGap = 96;
  const rankGap = 200;
  graph.setGraph({ rankdir: "LR", rankalign: "top", nodesep: nodeGap, ranksep: rankGap, edgesep: 32 });
  graph.setDefaultEdgeLabel(() => ({}));
  const producedIds = new Set(produced.map(unit => unit.root.id));
  for (const unit of produced) {
    graph.setNode(unit.root.id, { width: unit.width, height: unit.height });
  }
  flow.getEdges.value.forEach(edge => {
    const source = rootOf.get(edge.source) ?? edge.source;
    const target = rootOf.get(edge.target) ?? edge.target;
    if (source !== target && producedIds.has(source) && producedIds.has(target)) graph.setEdge(source, target);
  });
  layout(graph);

  const rightOrigin = origin.x + assetColumnWidth + ZONE_GAP;
  for (const unit of produced) {
    const node = graph.node(unit.root.id);
    if (!node) continue;
    positions.push({
      id: unit.root.id,
      position: { x: rightOrigin + node.x - node.width / 2, y: origin.y + node.y - node.height / 2 },
    });
  }

  positions.forEach(({ id, position }) => {
    if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) throw new Error(`节点 ${id} 的排列位置无效`);
    flow.updateNode(id, { position });
  });
  await nextTick();
  signal?.throwIfAborted();
  await flow.fitView({ duration: 0, nodes: allNodes.map(node => node.id) });
  signal?.throwIfAborted();

  return { snapshot, viewport: { ...flow.viewport.value }, arrangedNodeIds: roots.map(node => node.id) };
}
