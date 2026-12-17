<template>
  <el-popover v-model:visible="settingsVisible" trigger="click" placement="top-start" width="min(340px, calc(100vw - 24px))" :disabled="disabled" :showArrow="false" :popperStyle="{ padding: '14px' }">
    <template #reference>
      <el-button class="settingsButton" text size="small" :disabled="disabled" :aria-expanded="settingsVisible" aria-label="视频生成设置">
        <span class="ratioShape" :style="ratioStyle(ratio)" aria-hidden="true" />
        <span>{{ [draft ? '样片' : '', ratio, resolution, duration && !retake ? `${duration}秒` : ''].filter(Boolean).join(' · ') }}</span>
        <component :is="settingsVisible ? IconChevronDown : IconChevronUp" :size="14" aria-hidden="true" />
      </el-button>
    </template>
    <div class="generationSettings nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop @wheel.stop>
      <template v-if="modes.length">
        <div class="sectionLabel">怎么生成</div>
        <div class="choiceGroup" role="group" aria-label="视频生成模式">
          <el-button v-for="item in modes" :key="item.value" class="choiceButton" :disabled="disabled" :aria-pressed="mode === item.value" @click="mode = item.value">
            {{ item.label }}
          </el-button>
        </div>
        <div v-if="modeHint" class="modeHint">{{ modeHint }}</div>
      </template>

      <template v-if="durations.length">
        <div class="sectionLabel">时长 <span class="valueText">{{ duration }} 秒</span></div>
        <el-slider
          :model-value="duration ?? durations[0]"
          :min="durations[0]"
          :max="durations[durations.length - 1]"
          :step="1"
          :show-tooltip="false"
          :disabled="disabled"
          :show-input="false"
          aria-label="视频时长"
          @update:model-value="setDuration" />
      </template>

      <template v-if="qualityOptions.length">
        <div class="sectionLabel">画质</div>
        <div class="choiceGroup" role="group" aria-label="视频画质">
          <el-button v-for="item in qualityOptions" :key="item" class="choiceButton" :disabled="disabled" :aria-pressed="quality === item" @click="setQuality(item)">
            {{ qualityLabel(item) }}
          </el-button>
        </div>
      </template>

      <template v-if="!retake">
        <div class="audioOption draftOption">
          <span class="sectionLabel draftLabel">
            样片模式
            <el-tooltip placement="top" effect="dark" :teleported="false" :show-after="120">
              <template #content>
                <div class="draftTip">{{ draftTip }}</div>
              </template>
              <span class="draftIcon" :class="{ warning: !supportsDraft }" :aria-label="draftTip" tabindex="0">
                <component :is="supportsDraft ? IconInfoCircle : IconAlertTriangle" :size="13" />
              </span>
            </el-tooltip>
            <span class="valueText">{{ draft ? "开 · 480p 预览" : "关 · 出成片" }}</span>
          </span>
          <el-switch v-model="draft" :disabled="disabled || !supportsDraft" aria-label="样片模式" />
        </div>
      </template>

      <template v-if="ratios.length && !retake">
        <div class="sectionLabel">画面比例</div>
        <div class="ratioOptions" role="group" aria-label="视频比例">
          <el-button v-for="item in ratios" :key="item" class="ratioButton" :disabled="disabled" :aria-label="`比例 ${item}`" :aria-pressed="ratio === item" @click="ratio = item">
            <span class="ratioContent">
              <span class="ratioShape" :style="ratioStyle(item)" aria-hidden="true" />
              <span>{{ item }}</span>
            </span>
          </el-button>
        </div>
      </template>

      <div v-if="model?.audio === 'optional'" class="audioOption">
        <span class="sectionLabel">生成音频</span>
        <el-switch v-model="generateAudio" :disabled="disabled" aria-label="生成音频" />
      </div>

      <modelForm v-model="other" :rules="formRules" :disabled="disabled" />
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElButton, ElPopover, ElSlider, ElSwitch, ElTooltip } from "element-plus";
import { IconAlertTriangle, IconChevronDown, IconChevronUp, IconInfoCircle } from "@tabler/icons-vue";
import type { NodeMediaModel } from "@toonflow/nodes-scaffold/runtime";
import modelForm from "@toonflow/node-shared/modelForm";

// 片段重拍的时长由选区决定、比例跟随原视频，不提供这两项选择。
const props = defineProps<{ model?: NodeMediaModel; disabled?: boolean; ratios: string[]; retake?: boolean; referenceCount?: number }>();
const settingsVisible = ref(false);
const duration = defineModel<number | undefined>("duration", { required: true });
const resolution = defineModel<string>("resolution", { required: true });
const ratio = defineModel<string>("ratio", { required: true });
const mode = defineModel<string>("mode", { required: true });
const generateAudio = defineModel<boolean>("generateAudio", { required: true });
const other = defineModel<Record<string, unknown>>("other", { required: true });
const modeLabels: Record<string, string> = {
  text: "文生视频", singleImage: "单图参考", startEndRequired: "首尾帧必填", endFrameOptional: "尾帧可选", startFrameOptional: "首帧可选",
};
const modes = computed(() => (props.model?.mode ?? []).map(item => ({
  value: JSON.stringify(item),
  label: Array.isArray(item) ? "混合参考" : modeLabels[item] ?? item,
})));
const modeHint = computed(() => {
  if (!Array.isArray(modes.value.find(item => item.value === mode.value)?.value)) return "";
  return (props.referenceCount ?? 0) > 0 ? "" : "混合参考：接上参考图 / 视频 / 音频就按参考生成；没接时按文生视频处理。";
});
const mappings = computed(() => props.model?.durationResolutionMap ?? []);
const durations = computed(() => props.retake ? [] : [...new Set(mappings.value.flatMap(item => item.duration))].sort((a, b) => a - b));

function resolutionsFor(value: number | undefined) {
  return [...new Set(mappings.value.filter(item => value !== undefined && item.duration.includes(value)).flatMap(item => item.resolution))];
}

// 供应商用规则声明「本模型支持样片」，节点把它提升成画质里的一个独立选项，避免埋在通用表单里不好找。
const supportsDraft = computed(() => {
  const byRule = (props.model?.rules ?? []).some(rule => rule.field === "draft");
  // 兜底：provider 的 rules 未必传到节点，直接认模型 ID，保证样片入口永远能找到。
  const byId = /seedance-2-5-260628/.test(props.model?.modelId ?? "");
  return byRule || byId;
});
const formRules = computed(() => (props.model?.rules ?? []).filter(rule => rule.field !== "draft"));
const draftTip = computed(() => {
  if (!supportsDraft.value) return "当前模型不支持样片，换成 Seedance 2.5 才有。";
  return draft.value
    ? "样片只出 480p 预览，便宜又快；看完满意就关掉它，再点 720p / 1080p / 4K 出成片。"
    : "先花小钱出一版 480p 预览，确认镜头和动作，再关掉样片出正式画质。";
});
const draft = computed({
  get: () => other.value?.draft === true,
  set: (value: boolean) => {
    other.value = { ...other.value, draft: value };
    if (value) resolution.value = "480p";
  },
});

const qualityOptions = computed(() => resolutionsFor(duration.value));
const quality = computed(() => resolution.value);

function qualityLabel(value: string) {
  return value === "4k" ? "4K" : value;
}

function setQuality(value: string) {
  draft.value = false;
  resolution.value = value;
}

// 时长用滑杆，落在模型允许的秒数上（避免拖出不支持的值）。
function setDuration(value: number | number[]) {
  const target = Array.isArray(value) ? value[0] : value;
  if (!durations.value.length) return;
  const next = durations.value.reduce((best, item) => Math.abs(item - target) < Math.abs(best - target) ? item : best, durations.value[0]);
  duration.value = next;
}

// 换模型或改时长后，当前分辨率/模式可能不再可用，就近修正。
watch([durations, () => props.model?.modelId], () => {
  if (!durations.value.length) return;
  if (duration.value === undefined || !durations.value.includes(duration.value)) duration.value = durations.value[0];
}, { immediate: true });
watch(qualityOptions, list => {
  if (list.length && !list.includes(quality.value)) setQuality(list[0]);
}, { immediate: true });
watch(supportsDraft, value => {
  if (!value && other.value?.draft) {
    const next = { ...other.value };
    delete next.draft;
    other.value = next;
  }
});
watch(modes, list => {
  if (list.length && !list.some(item => item.value === mode.value)) mode.value = list[0].value;
}, { immediate: true });

function ratioStyle(value: string) {
  const [width, height] = value.split(":").map(Number);
  const aspect = width / height;
  if (!Number.isFinite(aspect) || aspect <= 0) return { display: "none" };
  return { width: `${16 * Math.min(aspect, 1)}px`, height: `${16 * Math.min(1 / aspect, 1)}px` };
}
</script>

<style scoped lang="scss">
.ratioShape {
  display: inline-block;
  flex-shrink: 0;
  border: 1px solid currentColor;
  border-radius: 2px;
  box-sizing: border-box;
}

.settingsButton {
  flex-shrink: 0;
  :deep(> span) { gap: 6px; }
}

.generationSettings {
  text-align: left;

  .sectionLabel {
    margin-bottom: 8px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    font-weight: 500;

    .valueText {
      margin-left: 6px;
      color: var(--el-text-color-primary);
      font-weight: 600;
    }
  }

  .modeHint {
    margin: -6px 0 12px;
    color: var(--el-text-color-placeholder);
    font-size: 11px;
    line-height: 1.5;
  }

  .choiceGroup {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 14px;
  }

  .choiceButton {
    height: 30px;
    margin: 0;
    padding: 0 10px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    --el-button-bg-color: var(--el-fill-color-light);
    --el-button-hover-bg-color: var(--el-fill-color);
    --el-button-hover-text-color: var(--el-text-color-primary);
    --el-button-hover-border-color: var(--el-border-color-darker);

    &[aria-pressed="true"] {
      color: var(--el-text-color-primary);
      border-color: var(--el-text-color-regular);
      background: var(--el-fill-color);
    }
  }

  :deep(.el-slider) {
    margin: 0 6px 20px;
    width: auto;
  }

  .ratioOptions {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 6px;

    .ratioButton {
      height: 56px;
      margin: 0;
      padding: 8px 2px;
      color: var(--el-text-color-secondary);
      --el-button-bg-color: var(--el-fill-color-light);
      --el-button-hover-bg-color: var(--el-fill-color);
      --el-button-hover-text-color: var(--el-text-color-primary);
      --el-button-hover-border-color: var(--el-border-color-darker);

      &[aria-pressed="true"] {
        color: var(--el-text-color-primary);
        border-color: var(--el-text-color-regular);
        background: var(--el-fill-color);
      }

      .ratioContent {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        font-size: 11px;
      }
    }
  }

  .audioOption {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 14px;
    .sectionLabel { margin: 0; }
  }

  .draftLabel {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .draftIcon {
    display: inline-flex;
    align-items: center;
    color: var(--el-text-color-placeholder);
    cursor: help;
    outline: none;

    &:hover, &:focus-visible { color: var(--el-text-color-regular); }
    &.warning { color: var(--el-color-warning); }
  }
}
</style>
