<template>
  <div ref="root" class="stackPill" :class="align" @pointerdown.stop @mouseenter="open" @mouseleave="scheduleClose">
    <button
      class="stackTrigger"
      :class="{ open: visible }"
      type="button"
      :aria-label="triggerLabel"
      :aria-expanded="visible"
      :title="triggerLabel"
      :disabled="disabled">
      <IconHistory v-if="icon === 'history'" class="stackIcon" :size="11" stroke="2" aria-hidden="true" />
      <span v-else class="stackLayers" aria-hidden="true"><i /></span>
      <span v-if="label" class="stackLabel">{{ label }}</span>
      <span class="stackCount">{{ count ?? items.length }}</span>
    </button>
    <Teleport to="body">
      <div
        v-if="visible"
        class="stackPanel"
        :style="panelStyle"
        @mouseenter="open"
        @mouseleave="scheduleClose"
        @pointerdown.stop>
        <p class="stackHint">{{ hint }}</p>
        <div class="stackList">
          <button
            v-for="(item, index) in items"
            :key="item.url"
            type="button"
            class="stackItem"
            :class="{ active: isActive(index, item) }"
            :title="isActive(index, item) ? '当前展示' : hint"
            @click="select(index)">
            <img v-if="urls[index]" :src="urls[index]" :alt="`${label || '图片'} ${index + 1}`" draggable="false" />
            <span v-else class="stackLoading" />
            <span class="stackBadge">{{ isActive(index, item) ? "当前" : index + 1 }}</span>
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { IconHistory } from "@tabler/icons-vue";
import { useNodeFiles } from "@toonflow/nodes-scaffold/workspaceFiles";

export type StackPillItem = { url: string; mimeType: string };

const props = withDefaults(defineProps<{
  items: StackPillItem[];
  label?: string;
  hint?: string;
  activeUrl?: string;
  activeIndex?: number;
  count?: number;
  align?: "left" | "right";
  icon?: "layers" | "history";
  disabled?: boolean;
}>(), { label: "", hint: "点击任意一张，设为当前图片", activeUrl: "", activeIndex: 0, align: "right", icon: "layers" });

const emit = defineEmits<{ select: [index: number] }>();

const files = useNodeFiles();
const urls = ref<string[]>([]);
const visible = ref(false);
const anchor = ref({ top: 0, left: 0 });
const root = ref<HTMLElement>();
let releases: Array<() => void> = [];
let closeTimer: ReturnType<typeof setTimeout> | undefined;

const panelWidth = 340;
const triggerLabel = computed(() => `${props.label || "多张图片"} ${props.count ?? props.items.length} 张：悬停展开，点击设为当前图片`);
const panelStyle = computed(() => ({ top: `${anchor.value.top}px`, left: `${anchor.value.left}px`, width: `${panelWidth}px` }));

function isActive(index: number, item: StackPillItem) {
  if (props.activeUrl) return item.url === props.activeUrl;
  return index === props.activeIndex;
}

function clearClose() {
  if (closeTimer) clearTimeout(closeTimer);
  closeTimer = undefined;
}

// ACT: 面板走 fixed + Teleport，避免被节点预览的 overflow 裁掉，也不受画布缩放影响。
function open() {
  if (props.disabled) return;
  clearClose();
  const rect = root.value?.querySelector<HTMLElement>(".stackTrigger")?.getBoundingClientRect();
  if (rect) {
    const height = Math.min(420, window.innerHeight * 0.7);
    // ACT: 面板贴着胶囊朝画布空白一侧展开，尽量不压住正在看的图。
    const left = props.align === "left" ? rect.right + 8 : rect.left - panelWidth - 8;
    anchor.value = {
      left: Math.max(8, Math.min(left, window.innerWidth - panelWidth - 8)),
      top: Math.max(8, Math.min(rect.top - 6, window.innerHeight - height - 8)),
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
.stackPill {
  position: absolute;
  top: 6px;
  z-index: 5;

  &.right { right: 6px; }
  &.left { left: 6px; }
}

.stackTrigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 18px;
  padding: 0 6px 0 5px;
  border: 1px solid #ffffff26;
  border-radius: 999px;
  background: #0b0d10b8;
  color: #ffffffd9;
  cursor: pointer;
  font: inherit;
  font-size: 10px;
  line-height: 1;
  backdrop-filter: blur(6px);
  transition: background 0.16s ease;

  &:hover:not(:disabled) { background: #0b0d10e6; }
  &:disabled { cursor: default; opacity: 0.6; }
}

.stackLayers {
  position: relative;
  display: inline-block;
  width: 9px;
  height: 9px;

  i {
    position: absolute;
    inset: 0;
    border: 1px solid #ffffffa6;
    border-radius: 1.5px;
    background: #ffffff24;
    box-shadow: 2px 2px 0 -0.5px #0b0d10, 2px 2px 0 0.5px #ffffff59;
  }
}

.stackIcon { opacity: 0.85; }
.stackLabel { letter-spacing: 0.02em; }
.stackCount { font-variant-numeric: tabular-nums; }
</style>

<style lang="scss">
/* 面板 Teleport 到 body，样式必须脱离 scoped。 */
.stackPanel {
  position: fixed;
  z-index: 3000;
  display: grid;
  gap: 8px;
  max-height: 70vh;
  overflow-y: auto;
  padding: 10px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
  background: var(--el-bg-color-overlay);
  box-shadow: 0 12px 32px #00000059;
}

.stackPanel .stackHint {
  position: sticky;
  top: 0;
  margin: 0;
  padding-bottom: 2px;
  background: var(--el-bg-color-overlay);
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.stackPanel .stackList {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

/* ACT: 每张图按原始比例完整显示，不裁切；超出高度由面板滚动承担。 */
.stackPanel .stackItem {
  position: relative;
  padding: 0;
  overflow: hidden;
  border: 2px solid transparent;
  border-radius: 8px;
  background: var(--el-fill-color-light);
  cursor: pointer;

  img { display: block; width: 100%; height: auto; }
  &:hover { border-color: var(--el-color-primary-light-5); }
  &.active { border-color: var(--el-color-primary); }
}

.stackPanel .stackLoading {
  display: block;
  width: 100%;
  aspect-ratio: 3 / 4;
  background: var(--el-fill-color);
}

.stackPanel .stackBadge {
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
