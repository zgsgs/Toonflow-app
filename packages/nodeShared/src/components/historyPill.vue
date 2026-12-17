<template>
  <stackPill
    v-if="total"
    class="historyPill"
    align="left"
    icon="history"
    label="历史"
    :hint="total > items.length ? `最近 ${items.length} 张，点击任意一张设为当前图片` : '点击任意一张，设为当前图片'"
    :items="items"
    :count="total"
    :activeUrl="currentUrl"
    :disabled="disabled"
    @select="select" />
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useNode } from "@vue-flow/core";
import { useNodeFiles } from "@toonflow/nodes-scaffold/workspaceFiles";
import type { NodeMediaValue } from "@toonflow/nodes-scaffold/values";
import { getMediaMimeType } from "../mediaTypes";
import stackPill, { type StackPillItem } from "./stackPill.vue";

const props = defineProps<{ current?: NodeMediaValue; disabled?: boolean }>();
const emit = defineEmits<{ select: [value: NodeMediaValue] }>();

const limit = 24;
const { id } = useNode();
const files = useNodeFiles();
const all = ref<StackPillItem[]>([]);
const total = computed(() => all.value.length);
const items = computed(() => all.value.slice(0, limit));
const currentUrl = computed(() => props.current?.url.replaceAll("\\", "/") ?? "");

async function load() {
  try {
    const { entries } = await files.getWorkspaceFiles().list(`assets/${id}`).catch((error: { response?: { data?: { data?: { code?: string } } } }) => {
      if (error.response?.data?.data?.code !== "ENOENT") throw error;
      return { entries: [] };
    });
    const result = new Map<string, StackPillItem>();
    for (const entry of entries) {
      const mimeType = getMediaMimeType({ name: entry.name, type: "" });
      if (entry.type !== "file" || !mimeType?.startsWith("image/")) continue;
      const url = entry.path.replaceAll("\\", "/");
      result.set(url, { url, mimeType });
    }
    // ACT: 当前输出可能引用目录外的旧文件，照样算作一条历史，避免胶囊数量与画面不一致。
    if (props.current && !result.has(currentUrl.value)) result.set(currentUrl.value, { url: currentUrl.value, mimeType: props.current.mimeType });
    all.value = [...result.values()].sort((left, right) => right.url.localeCompare(left.url, "zh-CN", { numeric: true }));
  } catch {
    // ACT: 历史只做展示，读取失败保留上一份列表，不打断画布操作。
  }
}

function select(index: number) {
  const item = items.value[index];
  if (item) emit("select", { url: item.url, mimeType: item.mimeType });
}

onMounted(() => { void load(); });
watch(currentUrl, () => { void load(); });
</script>

<style scoped lang="scss">
.historyPill { top: 8px; }
</style>
