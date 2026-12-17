import { nextTick } from "vue";
import type { useVueFlow } from "@vue-flow/core";

/**
 * 防堆叠开关：存在 localStorage，默认开。
 * 只管「手动拖动节点/分组后不许互相压住」，不干预新建节点的落点——新建节点落在鼠标或调用方给的位置。
 */
const OVERLAP_GUARD_KEY = "toonflow.canvas.overlapGuard";
/** 推开后两个节点之间保留的空隙（画布单位）。 */
const GAP = 24;
/** 互相挤压时最多迭代几轮，防止病态布局死循环。 */
const MAX_PASSES = 24;

type Flow = ReturnType<typeof useVueFlow>;

export function overlapGuardEnabled() {
  return localStorage.getItem(OVERLAP_GUARD_KEY) !== "0";
}

export function setOverlapGuardEnabled(enabled: boolean) {
  localStorage.setItem(OVERLAP_GUARD_KEY, enabled ? "1" : "0");
}

type Rect = { left: number; top: number; right: number; bottom: number };

function rectOf(node: { position: { x: number; y: number }; dimensions: { width: number; height: number } }): Rect {
  return {
    left: node.position.x,
    top: node.position.y,
    right: node.position.x + node.dimensions.width,
    bottom: node.position.y + node.dimensions.height,
  };
}

/**
 * 拖动结束后把重叠的兄弟节点错开。
 *
 * 只推动刚被拖动的节点（及其所在分组），不推邻居，避免用户没碰过的节点自己跳走。
 * 一次移动先算「和它压住的全部邻居」的外接框，再把节点整体挪到这个框最近的一侧，
 * 这样不会被夹在两个邻居中间来回弹（单对单地推开会导致震荡）。
 * 比较只在同一父级的兄弟之间进行：顶层对顶层、组内对组内，跨层级由分组框自身尺寸代表占用。
 */
export async function separateOverlaps(flow: Flow, movedIds: string[]) {
  if (!overlapGuardEnabled() || !movedIds.length) return [];
  const moved = new Set(movedIds);
  const nodes = flow.getNodes.value;
  const dragged = nodes.filter(node => moved.has(node.id) && !moved.has(node.parentNode ?? ""));
  const adjusted = new Set<string>();

  const intersects = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    let shifted = false;
    for (const node of dragged) {
      if (!node.dimensions.width || !node.dimensions.height) continue;
      const siblings = nodes.filter(item => item.id !== node.id
        && item.parentNode === node.parentNode
        && item.dimensions.width > 0 && item.dimensions.height > 0);
      const self = rectOf(node);
      const blocking = siblings.filter(sibling => intersects(self, rectOf(sibling)));
      if (!blocking.length) continue;

      // 压住的邻居先合成一个外接框，再把节点挪到它最近的一侧，一次到位。
      const blocker: Rect = {
        left: Math.min(...blocking.map(item => rectOf(item).left)),
        top: Math.min(...blocking.map(item => rectOf(item).top)),
        right: Math.max(...blocking.map(item => rectOf(item).right)),
        bottom: Math.max(...blocking.map(item => rectOf(item).bottom)),
      };
      const width = self.right - self.left;
      const height = self.bottom - self.top;
      const sidesOf = (rect: Rect) => [
        { x: rect.left - GAP - width, y: self.top },
        { x: rect.right + GAP, y: self.top },
        { x: self.left, y: rect.top - GAP - height },
        { x: self.left, y: rect.bottom + GAP },
      ];
      // 先试「挪出最近那个邻居」的四个方向，位移最小；都验证过不和任何兄弟压住才采用，
      // 实在找不到才退到外接框外侧，避免一拖就飞到很远的地方。
      const positions = [...blocking.flatMap(item => sidesOf(rectOf(item))), ...sidesOf(blocker)]
        .map(item => ({ ...item, cost: Math.abs(item.x - self.left) + Math.abs(item.y - self.top) }))
        .filter(item => !siblings.some(sibling => intersects(
          { left: item.x, top: item.y, right: item.x + width, bottom: item.y + height },
          rectOf(sibling),
        )))
        .sort((a, b) => a.cost - b.cost);
      const free = positions[0] ?? sidesOf(blocker)
        .map(item => ({ ...item, cost: Math.abs(item.x - self.left) + Math.abs(item.y - self.top) }))
        .sort((a, b) => a.cost - b.cost)[0]!;
      node.position = { x: free.x, y: free.y };
      adjusted.add(node.id);
      shifted = true;
    }
    if (!shifted) break;
    await nextTick();
    flow.updateNodeInternals(dragged.map(node => node.id));
    await nextTick();
  }
  return [...adjusted];
}
