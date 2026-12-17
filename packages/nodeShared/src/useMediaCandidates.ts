import { computed } from "vue";

export type MediaCandidate = { url: string; mimeType: string };

type CandidateData = { candidates?: MediaCandidate[]; mainCandidate?: number };

/**
 * 单次生成的多张候选图（MJ 类模型一次回 4 张）：全部留在节点里，画布只接当前主图。
 * 跨次生成的历史由节点自带的历史记录承担，这里不累积。
 */
export function useMediaCandidates(data: { value: CandidateData }, limit = 8) {
  const candidates = computed(() => data.value.candidates ?? []);
  const main = computed(() => data.value.mainCandidate ?? 0);

  function unique(items: MediaCandidate[]) {
    return items
      .filter((item, index, list) => list.findIndex(other => other.url === item.url) === index)
      .slice(0, limit);
  }

  /** 收下一批候选；currentUrl 命中哪张就把哪张设为主图（画布输出不变）。 */
  function adopt(items: MediaCandidate[], currentUrl?: string) {
    const next = unique(items);
    data.value.candidates = next.length > 1 ? next : undefined;
    const index = currentUrl ? next.findIndex(item => item.url === currentUrl) : -1;
    data.value.mainCandidate = index > 0 ? index : 0;
    return next.length > 1;
  }

  function apply(items: MediaCandidate[]) {
    // ACT: 每轮生成覆盖上一轮候选；同地址去重，超出上限的尾部直接丢弃。
    const next = unique(items);
    data.value.candidates = next.length > 1 ? next : undefined;
    data.value.mainCandidate = 0;
    return next[0];
  }

  /**
   * 任务由别处发起（节点工具 / Agent）或页面重开时，节点自己的内存里没有这批候选，
   * 按任务 ID 回读一次结果，把同批多图补成候选。
   */
  async function hydrate(directory: unknown, taskId: unknown, currentUrl?: string) {
    if (typeof directory !== "string" || typeof taskId !== "string" || !directory || !taskId) return false;
    try {
      const response = await fetch("/api/ai/media/tasks/status", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-toonflow-workspace": "1" },
        body: JSON.stringify({ directory, taskIds: [taskId] }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return false;
      const payload = await response.json() as { data?: { taskId?: string; result?: { data?: { path?: string; mimeType?: string; mediaType?: string }[] } }[] };
      const entry = Array.isArray(payload?.data) ? payload.data.find(item => item?.taskId === taskId) : undefined;
      const assets = entry?.result?.data;
      if (!Array.isArray(assets)) return false;
      const images = assets
        .filter(item => item?.mediaType === "image" && typeof item?.path === "string")
        .map(item => ({ url: item.path as string, mimeType: item.mimeType || "image/png" }));
      if (images.length < 2) return false;
      if (JSON.stringify(images) === JSON.stringify(candidates.value)) return true;
      return adopt(images, currentUrl);
    } catch {
      // ACT: 回读失败不影响画布已有输出，下次生成时会再补。
      return false;
    }
  }

  function select(index: number) {
    const picked = candidates.value[index];
    if (!picked) return undefined;
    data.value.mainCandidate = index;
    return picked;
  }

  function clear() {
    data.value.candidates = undefined;
    data.value.mainCandidate = 0;
  }

  return { candidates, main, apply, adopt, hydrate, select, clear };
}
