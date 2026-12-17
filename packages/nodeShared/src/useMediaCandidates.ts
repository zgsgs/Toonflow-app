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

  function apply(items: MediaCandidate[]) {
    // ACT: 每轮生成覆盖上一轮候选；同地址去重，超出上限的尾部直接丢弃。
    const unique = items
      .filter((item, index, list) => list.findIndex(other => other.url === item.url) === index)
      .slice(0, limit);
    data.value.candidates = unique.length > 1 ? unique : undefined;
    data.value.mainCandidate = 0;
    return unique[0];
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

  return { candidates, main, apply, select, clear };
}
