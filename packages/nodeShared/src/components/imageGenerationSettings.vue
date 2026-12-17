<template>
  <el-popover v-model:visible="settingsVisible" trigger="click" placement="top-start" width="min(340px, calc(100vw - 24px))" :disabled="disabled" :showArrow="false" :popperStyle="{ padding: '14px' }">
    <template #reference>
      <el-button class="settingsButton" text size="small" :disabled="disabled" :aria-expanded="settingsVisible" aria-label="图片生成设置">
        <span class="ratioShape" :style="ratioStyle(ratio)" aria-hidden="true" />
        <span><template v-if="ratio">{{ ratio }} · </template><template v-if="size">{{ size }} · </template>1张</span>
        <component :is="settingsVisible ? IconChevronDown : IconChevronUp" :size="14" aria-hidden="true" />
      </el-button>
    </template>
    <div class="generationSettings nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop @wheel.stop>
      <div class="sectionLabel">
        分辨率
        <el-tooltip placement="top" :show-after="120" :hide-after="0" popper-class="sizeTierTip">
          <template #content>
            <div class="sizeTierHelp">
              <div v-for="item in sizes" :key="item" class="sizeTierRow">
                <span class="sizeTierName">{{ item }}</span>
                <span class="sizeTierPixels">{{ pixelsText(item) }}</span>
              </div>
              <div class="sizeTierNote">档位按比例换算宽高；实际像素以出图为准</div>
            </div>
          </template>
          <span class="helpIcon" tabindex="0" role="img" aria-label="分辨率档位对应的像素尺寸">
            <component :is="IconHelpCircle" :size="13" />
          </span>
        </el-tooltip>
      </div>
      <el-radio-group v-model="size" class="sizeOptions" :disabled="disabled" aria-label="图片分辨率">
        <el-radio-button v-for="item in sizes" :key="item" :value="item" :title="pixelsText(item)">{{ item }}</el-radio-button>
      </el-radio-group>
      <div class="sectionLabel">比例</div>
      <div class="ratioOptions" role="group" aria-label="图片比例">
        <el-button
          v-for="item in ratios"
          :key="item"
          class="ratioButton"
          :disabled="disabled"
          :aria-label="`比例 ${item}`"
          :aria-pressed="ratio === item"
          @click="ratio = item">
          <span class="ratioContent">
            <span class="ratioShape" :style="ratioStyle(item)" aria-hidden="true" />
            <span>{{ item }}</span>
          </span>
        </el-button>
      </div>
      <modelForm v-model="other" :rules="model?.rules" :disabled="disabled" />
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { ElButton, ElPopover, ElRadioGroup, ElRadioButton, ElTooltip } from "element-plus";
import { IconChevronDown, IconChevronUp, IconHelpCircle } from "@tabler/icons-vue";
import type { NodeMediaModel } from "@toonflow/nodes-scaffold/runtime";
import { isSizeTier, tierPixels } from "../imageSizeTiers";
import modelForm from "./modelForm.vue";

const props = defineProps<{ sizes: string[]; ratios: string[]; model?: NodeMediaModel; disabled?: boolean }>();
const settingsVisible = ref(false);
const size = defineModel<string>("size", { required: true });
const ratio = defineModel<string>("ratio", { required: true });
const other = defineModel<Record<string, unknown>>("other", { required: true });

function pixelsText(value: string) {
  if (!isSizeTier(value)) return value;
  const pixels = tierPixels(props.model?.modelId, value, ratio.value);
  return pixels ? pixels.replace("x", " × ") : `${ratio.value} 比例下的 ${value} 档`;
}

function ratioStyle(value: string) {
  const [width = 1, height = 1] = value.split(":").map(Number);
  return { width: `${16 * Math.min(width / height, 1)}px`, height: `${16 * Math.min(height / width, 1)}px` };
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

.helpIcon {
  display: inline-flex;
  align-items: center;
  margin-left: 4px;
  color: var(--el-text-color-placeholder);
  cursor: help;
  vertical-align: middle;

  &:hover,
  &:focus-visible {
    color: var(--el-text-color-regular);
    outline: none;
  }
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
  }

  .sizeOptions {
    display: flex;
    gap: 8px;
    margin-bottom: 14px;
    .el-radio-button {
      flex: 1;
      --el-radio-button-checked-bg-color: var(--el-fill-color);
      --el-radio-button-checked-text-color: var(--el-text-color-primary);
      --el-radio-button-checked-border-color: var(--el-text-color-regular);

      :deep(.el-radio-button__inner) {
        width: 100%;
        padding: 8px 12px;
        border: 1px solid var(--el-border-color);
        border-radius: var(--el-border-radius-base);
        box-shadow: none;

        &:hover { color: var(--el-text-color-primary); }
      }

      &.is-active :deep(.el-radio-button__inner) {
        border-color: var(--el-text-color-regular);
      }
    }
  }

  .ratioOptions {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;

    .ratioButton {
      height: 60px;
      margin: 0;
      padding: 8px 4px;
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
        gap: 8px;
        font-size: 12px;
      }
    }
  }
}
</style>

<style lang="scss">
.sizeTierTip {
  .sizeTierHelp {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    line-height: 1.5;
  }

  .sizeTierRow {
    display: flex;
    justify-content: space-between;
    gap: 12px;
  }

  .sizeTierName {
    color: var(--el-text-color-primary);
    font-weight: 600;
  }

  .sizeTierPixels {
    color: var(--el-text-color-regular);
    font-variant-numeric: tabular-nums;
  }

  .sizeTierNote {
    margin-top: 2px;
    color: var(--el-text-color-placeholder);
  }
}
</style>
