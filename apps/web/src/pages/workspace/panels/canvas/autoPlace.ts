import type { useVueFlow } from "@vue-flow/core";

/** 自动避让开关：存在 localStorage，默认开。关掉后程序建节点就落在调用方给的位置。 */
const AUTO_PLACE_KEY = "toonflow.canvas.autoPlace";
/** 新节点与已有节点之间至少留出的空隙。 */
const MARGIN = 40;

type Flow = ReturnType<typeof useVueFlow>;
type Rect = { x: number; y: number; width: number; height: number };
type Size = { width: number; height: number };

export function autoPlaceEnabled() {
  return localStorage.getItem(AUTO_PLACE_KEY) !== "0";
}

export function setAutoPlaceEnabled(enabled: boolean) {
  localStorage.setItem(AUTO_PLACE_KEY, enabled ? "1" : "0");
}

function occupiedRects(flow: Flow): Rect[] {
  return flow.getNodes.value
    .filter(node => !node.parentNode)
    .map(node => ({
      x: node.position.x,
      y: node.position.y,
      width: node.dimensions.width || 320,
      height: node.dimensions.height || 240,
    }));
}

function overlaps(candidate: Rect, rects: Rect[]) {
  return rects.some(rect =>
    candidate.x < rect.x + rect.width + MARGIN &&
    candidate.x + candidate.width + MARGIN > rect.x &&
    candidate.y < rect.y + rect.height + MARGIN &&
    candidate.y + candidate.height + MARGIN > rect.y
  );
}

/**
 * 找一个不压住已有节点的落点。
 *
 * ACT: 从期望位置开始按同心方环向外找（每次外扩一个节点间距），最多找 40 环；
 * 全被占满时退回期望位置右下方偏一格，保证不会和已有节点完全重合。
 */
export function findFreeSpot(flow: Flow, preferred: { x: number; y: number }, size: Size = { width: 320, height: 240 }) {
  const rects = occupiedRects(flow);
  const step = Math.max(80, Math.round(Math.min(size.width, size.height) / 3));
  const fits = (x: number, y: number) => !overlaps({ x, y, ...size }, rects);
  if (fits(preferred.x, preferred.y)) return preferred;

  for (let ring = 1; ring <= 40; ring += 1) {
    for (let dx = -ring; dx <= ring; dx += 1) {
      for (const dy of [-ring, ring]) {
        const candidate = { x: preferred.x + dx * step, y: preferred.y + dy * step };
        if (fits(candidate.x, candidate.y)) return candidate;
      }
    }
    for (let dy = -ring + 1; dy <= ring - 1; dy += 1) {
      for (const dx of [-ring, ring]) {
        const candidate = { x: preferred.x + dx * step, y: preferred.y + dy * step };
        if (fits(candidate.x, candidate.y)) return candidate;
      }
    }
  }
  return { x: preferred.x + step, y: preferred.y + step };
}
