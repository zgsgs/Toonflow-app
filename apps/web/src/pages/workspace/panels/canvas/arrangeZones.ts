import { nextTick } from "vue";
import type { GraphNode } from "@vue-flow/core";
import type { useVueFlow } from "@vue-flow/core";
import { graphlib, layout } from "@dagrejs/dagre";
import { fitGroupBounds, getSelectionTree } from "./selectionNodes";

/** 资产区与生产区之间的分隔带宽度（画布单位），够连线穿过又不显得挤。 */
const ZONE_GAP = 600;
/** 资产单元之间的列间距。 */
const UNIT_GAP = 140;
/** 等素材量出尺寸的最长等待轮数（每轮一帧）。 */
const SETTLE_ROUNDS = 30;

type Flow = ReturnType<typeof useVueFlow>;
type Snapshot = { id: string; position: { x: number; y: number } };
type Unit = { root: GraphNode; children: GraphNode[]; width: number; height: number };

/** 等图片/音频节点量出真实尺寸：尺寸全为 0 或还在跳变时继续等，最多 SETTLE_ROUNDS 帧。 */
async function settleMeasurements(flow: Flow, getNodes: () => GraphNode[], signal?: AbortSignal) {
  let previous = "";
  for (let round = 0; round < SETTLE_ROUNDS; round += 1) {
    signal?.throwIfAborted();
    flow.updateNodeInternals(getNodes().map(node => node.id));
    await nextTick();
    await new Promise<void>(resolve => globalThis.requestAnimationFrame(() => resolve()));
    const signature = getNodes().map(node => `${Math.round(node.dimensions.width)}x${Math.round(node.dimensions.height)}`).join("|");
    const ready = getNodes().every(node => node.dimensions.width > 0 && node.dimensions.height > 0);
    if (ready && signature === previous) return;
    previous = signature;
  }
}

function measure(roots: GraphNode[], allNodes: GraphNode[]): Unit[] {
  return roots.map(root => {
    const children = allNodes.filter(node => node.parentNode === root.id);
    // ACT: 分组框偶尔小于子节点（子节点尺寸未测到时 fitGroupBounds 会跳过），这里按两者取大，保证不会压到邻居。
    const extents = children.filter(child => child.dimensions.width > 0 && child.dimensions.height > 0)
      .map(child => ({ right: child.position.x + child.dimensions.width, bottom: child.position.y + child.dimensions.height }));
    return {
      root,
      children,
      width: Math.max(root.dimensions.width, ...extents.map(extent => extent.right), 0),
      height: Math.max(root.dimensions.height, ...extents.map(extent => extent.bottom), 0),
    };
  });
}

/**
 * 分区整理：资产按「一类分组一列」排在左区，生产流程排在右区，中间留一条分隔带。
 *
 * ACT: 判定规则——生成类节点（type 含 Generation）或任何有上游输入的节点算生产，其余展示型节点算资产。
 * ACT: 整理会分两阶段收尾：图片/音频加载前后尺寸不同，加载完成后再按新尺寸重排一次，避免框变大后压住邻居。
 */
export async function arrangeCanvasByZones(flow: Flow, signal?: AbortSignal, getNodes = () => flow.getNodes.value) {
  signal?.throwIfAborted();
  await settleMeasurements(flow, getNodes, signal);

  const allNodes = getNodes();
  const snapshot: Snapshot[] = allNodes.map(node => ({ id: node.id, position: { ...node.position } }));
  if (!allNodes.length) return { snapshot, viewport: { ...flow.viewport.value }, arrangedNodeIds: [] as string[] };

  const groups = new Set(allNodes.filter(node => node.type === "canvasGroup"));
  fitGroupBounds(allNodes, groups, { shrink: false });
  await nextTick();

  const roots = allNodes.filter(node => !node.parentNode);
  const incoming = new Set(flow.getEdges.value.map(edge => `${edge.target}`));
  const rootOf = new Map<string, string>();
  for (const node of getSelectionTree(allNodes, allNodes)) {
    const rootId = node.parentNode ? rootOf.get(node.parentNode) : node.id;
    if (rootId) rootOf.set(node.id, rootId);
  }
  const isProduced = (node: GraphNode) => /generation/i.test(String(node.type ?? "")) || incoming.has(node.id);

  const units = measure(roots, allNodes);
  const producedRootIds = new Set(units.filter(unit =>
    [unit.root, ...unit.children].some(isProduced)).map(unit => unit.root.id));
  const assets = units.filter(unit => !producedRootIds.has(unit.root.id));
  const produced = units.filter(unit => producedRootIds.has(unit.root.id));
  if (!assets.length || !produced.length) {
    throw new Error("当前画布只有一类节点，无法分区：请确认既有素材类节点，也有生成类节点");
  }

  const origin = {
    x: Math.min(...roots.map(node => node.position.x)),
    y: Math.min(...roots.map(node => node.position.y)),
  };

  /**
   * ACT: 资产列顺序按分组标题里的编号固定排，不再看当前上下位置，整理几次结果都一样。
   * 例外：文本资产钉最左、分镜资产钉最右（用户指定），没编号的分组排在分镜之前、
   * 有编号的按号排；空分组也照号排，方便照着编号往回填内容。
   * 分组本身没编号时（外层套了一层「分组」）向下取第一个子分组的标题。
   */
  const unitLabel = (unit: Unit) => {
    const own = String((unit.root.data as { label?: string } | undefined)?.label ?? "");
    if (/\d/.test(own)) return own;
    const child = unit.children.find(item => /\d/.test(String((item.data as { label?: string } | undefined)?.label ?? "")));
    return String((child?.data as { label?: string } | undefined)?.label ?? own);
  };
  const orderKey = (unit: Unit) => {
    const label = unitLabel(unit);
    if (/文本/.test(label)) return -1000;
    if (/分镜/.test(label)) return 10_000;
    const matched = label.match(/(\d+)/);
    return matched ? Number(matched[1]) : 5000;
  };
  const assetOrder = [...assets]
    .sort((left, right) => orderKey(left) - orderKey(right) || left.root.position.x - right.root.position.x)
    .map(unit => unit.root.id);

  // ACT: 生产区的位置一次算好（dagre 从左到右），后续只整体右移，保持流程图形状不变。
  const graph = new graphlib.Graph();
  graph.setGraph({ rankdir: "LR", rankalign: "top", nodesep: 96, ranksep: 200, edgesep: 32 });
  graph.setDefaultEdgeLabel(() => ({}));
  const producedIds = new Set(produced.map(unit => unit.root.id));
  for (const unit of produced) graph.setNode(unit.root.id, { width: unit.width, height: unit.height });
  for (const edge of flow.getEdges.value) {
    const source = rootOf.get(edge.source) ?? edge.source;
    const target = rootOf.get(edge.target) ?? edge.target;
    if (source !== target && producedIds.has(source) && producedIds.has(target)) graph.setEdge(source, target);
  }
  layout(graph);
  const producedOffsets = produced.flatMap(unit => {
    const node = graph.node(unit.root.id);
    return node ? [{ id: unit.root.id, x: node.x - node.width / 2, y: node.y - node.height / 2, width: unit.width }] : [];
  });

  /**
   * 按当前尺寸重新分列。
   * 资产列：一类一组、从左到右按 assetOrder；生产区：接在资产区右边界 + ZONE_GAP 之后。
   */
  async function pack(withView: boolean) {
    const current = measure(getNodes().filter(node => !node.parentNode), getNodes());
    const byId = new Map(current.map(unit => [unit.root.id, unit]));
    const ordered = assetOrder.map(id => byId.get(id)).filter((unit): unit is Unit => Boolean(unit));
    let columnX = origin.x;
    for (const unit of ordered) {
      flow.updateNode(unit.root.id, { position: { x: columnX, y: origin.y } });
      columnX += unit.width + UNIT_GAP;
    }
    const rightOrigin = columnX - UNIT_GAP + ZONE_GAP;
    for (const offset of producedOffsets) flow.updateNode(offset.id, { position: { x: rightOrigin + offset.x, y: origin.y + offset.y } });
    await nextTick();
    if (withView) await flow.fitView({ duration: 0, nodes: getNodes().map(node => node.id) });
  }

  await pack(true);
  signal?.throwIfAborted();

  // ACT: 素材真正的尺寸要等图片解码完才准，加载完成后再贴合 + 重排两次，列间距按新宽度重算，不会因为框变宽而互相压住。
  // 两次必须串行：并行 setTimeout 会在第一次的 pack 还没落地时被第二次的贴合插入，
  // 贴合会把分组框挪去包住凸出的子节点，结果分组跑偏、列错位。
  const refitLater = async (delayMs: number) => {
    await new Promise<void>(resolve => globalThis.setTimeout(resolve, delayMs));
    if (signal?.aborted) return;
    fitGroupBounds(getNodes(), groups, { shrink: false });
    await nextTick();
    await pack(false);
  };
  void refitLater(600).then(() => refitLater(1200)).catch(() => {});

  return { snapshot, viewport: { ...flow.viewport.value }, arrangedNodeIds: roots.map(node => node.id) };
}
