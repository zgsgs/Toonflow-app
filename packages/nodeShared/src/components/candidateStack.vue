<template>
  <div ref="root" class="candidateStack" @pointerdown.stop @mouseenter="open" @mouseleave="scheduleClose">
    <button class="candidateTrigger" type="button" :aria-label="`${items.length} 张候选图`" :aria-expanded="visible" :title="`${items.length} 张候选图：悬停展开，点击设为画布主图`">
      <span class="candidateLayers" aria-hidden="true"><i v-for="layer in layers" :key="layer" /></span>
      <span class="candidateCount">{{ items.length }}</span>
    </button>
    <Teleport to="body">
      <div
        v-if="visible"
        class="candidatePanel"
        :style="panelStyle"
        @mouseenter="open"
        @mouseleave="scheduleClose"
        @pointerdown.stop>
        <p class="candidateHint">点击任意一张，设为画布主图</p>
        <div class="candidateGrid">
          <button
            v-for="(item, index) in items"
            :key="item.url"
            type="button"
            class="candidateItem"
            :class="{ active: index === main }"
            :title="index === main ? '当前主图' : `设为第 ${index + 1} 张为主图`"
            @click="select(index)">
            <img v-if="urls[index]" :src="urls[index]" :alt="`候选图 ${index + 1}`" draggable="false" />
            <span v-else class="candidateLoading" />
            <span class="candidateBadge">{{ index === main ? "主图" : index + 1 }}</span>
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useNodeFiles } from "@toonflow/nodes-scaffold/workspaceFiles";
import type { MediaCandidate } from "../useMediaCandidates";

const props = defineProps<{ items: MediaCandidate[]; main: number; disabled?: boolean }>();
const emit = defineEmits<{ select: [index: number] }>();

const files = useNodeFiles();
const urls = ref<string[]>([]);
const layers = computed(() => Math.min(props.items.length, 3));
const visible = ref(false);
const anchor = ref({ top: 0, left: 0 });
const root = ref<HTMLElement>();
let releases: Array<() => void> = [];
let closeTimer: ReturnType<typeof setTimeout> | undefined;

const panelWidth = 300;
const panelStyle = computed(() => ({ top: `${anchor.value.top}px`, left: `${anchor.value.left}px`, width: `${panelWidth}px` }));

function clearClose() {
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = undefined;
}

// ACT: 面板走 fixed + Teleport，避免被节点预览的 overflow 裁掉，也不受画布缩放影响。
function open() {
  if (props.disabled) return;
  clearClose();
  const rect = root.value?.querySelector<HTMLElement>(".candidateTrigger")?.getBoundingClientRect();
  if (rect) {
    const height = Math.min(320, Math.ceil(props.items.length / 2) * 148 + 52);
    anchor.value = {
      left: Math.max(8, rect.left - panelWidth - 8),
      top: Math.max(8, Math.min(rect.top, window.innerHeight - height - 8)),
    };
  }
  visible.value = true;
}

function scheduleClose() {
  clearClose();
  closeTimer = setTimeout(() => { visible.value = false; }, 180);
}

function select(index: number) {
  clearClose();
  visible.value = false;
  emit("select", index);
}

function releaseUrls() {
  for (const release of releases) release();
  releases = [];
}

watch(() => props.items, async items => {
  releaseUrls();
  urls.value = [];
  if (!items.length) { visible.value = false; return; }
  const workspace = files.getWorkspaceFiles();
  const resolved: string[] = [];
  for (const item of items) {
    const shared = workspace.acquireUrl?.(item.url, item.mimeType);
    if (!shared) { resolved.push(""); continue; }
    releases.push(() => shared.release());
    try { resolved.push(await shared.url); }
    catch { resolved.push(""); }
  }
  urls.value = resolved;
}, { immediate: true, deep: true });

onBeforeUnmount(() => {
  clearClose();
  releaseUrls();
});
</script>

<style scoped lang="scss">
.candidateStack {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 4;
}

.candidateTrigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 9px 4px 7px;
  border: 1px solid #ffffff2e;
  border-radius: 999px;
  background: #0b0d10cc;
  color: #fff;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  line-height: 1;
  backdrop-filter: blur(6px);
  transition: background 0.16s ease, transform 0.16s ease;

  &:hover { background: #0b0d10e6; transform: translateY(-1px); }
}

.candidateLayers {
  position: relative;
  display: inline-block;
  width: 14px;
  height: 14px;

  i {
    position: absolute;
    width: 10px;
    height: 10px;
    border: 1px solid #ffffffa6;
    border-radius: 2px;
    background: #ffffff24;

    &:nth-child(1) { top: 0; left: 0; }
    &:nth-child(2) { top: 2px; left: 2px; opacity: 0.75; }
    &:nth-child(3) { top: 4px; left: 4px; opacity: 0.5; }
  }
}

.candidateCount { font-variant-numeric: tabular-nums; }
</style>

<style lang="scss">
/* 面板 Teleport 到 body，样式必须脱离 scoped。 */
.candidatePanel {
  position: fixed;
  z-index: 3000;
  display: grid;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  background: var(--el-bg-color-overlay);
  box-shadow: var(--el-box-shadow-light);
}

.candidatePanel .candidateHint {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.candidatePanel .candidateGrid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.candidatePanel .candidateItem {
  position: relative;
  padding: 0;
  overflow: hidden;
  border: 2px solid transparent;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  aspect-ratio: 1 / 1;
  cursor: pointer;

  img { display: block; width: 100%; height: 100%; object-fit: cover; }
  &:hover { border-color: var(--el-color-primary-light-5); }
  &.active { border-color: var(--el-color-primary); }
}

.candidatePanel .candidateLoading {
  display: block;
  width: 100%;
  height: 100%;
  background: var(--el-fill-color);
}

.candidatePanel .candidateBadge {
  position: absolute;
  bottom: 4px;
  left: 4px;
  padding: 1px 5px;
  border-radius: 4px;
  background: #000000a6;
  color: #fff;
  font-size: 11px;
  line-height: 16px;
}
</style>
