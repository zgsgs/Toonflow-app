<template>
  <el-popover v-model:visible="settingsVisible" trigger="click" placement="top-start" width="min(380px, calc(100vw - 24px))" :disabled="disabled" :showArrow="false" :popperStyle="{ padding: '16px' }">
    <template #reference>
      <el-button class="settingsButton" text size="small" :disabled="disabled" :aria-expanded="settingsVisible" aria-label="音频生成设置">
        <icon-adjustments-horizontal :size="15" aria-hidden="true" />
        <span>{{ summaryLabel }}</span>
        <component :is="settingsVisible ? IconChevronDown : IconChevronUp" :size="14" aria-hidden="true" />
      </el-button>
    </template>
    <div class="generationSettings nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop @wheel.stop>
      <div class="settingsHeader">
        <icon-adjustments-horizontal :size="17" aria-hidden="true" />
        <span>音频参数</span>
      </div>
      <div class="settingsFields">
        <div class="settingField">
          <span class="fieldLabel">任务类型</span>
          <el-segmented v-model="task" :options="taskOptions" :disabled="disabled" block aria-label="音频任务类型" />
        </div>
        <div v-if="task !== 'generate'" class="settingTip">{{ taskHint }}</div>
        <div v-if="task === 'generate'" class="settingField">
          <span class="fieldLabel">语种</span>
          <el-segmented v-model="language" :options="languageOptions" :disabled="disabled" block aria-label="音频语种" />
        </div>
        <div v-if="task === 'dubbing'" class="settingField">
          <span class="fieldLabel">翻配目标语种</span>
          <el-select v-model="targetLanguage" :disabled="disabled" size="small" aria-label="翻配目标语种">
            <el-option v-for="item in dubbingLanguages" :key="item.value" :label="item.label" :value="item.value" />
          </el-select>
        </div>
        <div v-if="task === 'dubbing'" class="settingField">
          <span class="fieldLabel">人声增强</span>
          <el-segmented v-model="dialogueEnhancement" :options="enhancementOptions" :disabled="disabled" block aria-label="人声增强" />
        </div>
        <div class="settingField">
          <span class="fieldLabel">采样率</span>
          <el-segmented v-model="sampleRate" :options="sampleRates" :disabled="disabled" block aria-label="音频采样率" />
        </div>
        <div class="settingField">
          <span class="fieldLabel">输出格式</span>
          <el-segmented v-model="format" :options="formats" :disabled="disabled" block aria-label="音频输出格式" />
        </div>
      </div>
      <div class="settingsSummary">{{ languageLabel }} · {{ sampleRate / 1000 }} kHz · {{ formatLabels[format] ?? format }}</div>
      <modelForm v-model="other" :rules="model?.rules" :disabled="disabled" />
    </div>
  </el-popover>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElButton, ElOption, ElPopover, ElSegmented, ElSelect } from "element-plus";
import { IconAdjustmentsHorizontal, IconChevronDown, IconChevronUp } from "@tabler/icons-vue";
import type { NodeMediaModel } from "@toonflow/nodes-scaffold/runtime";
import modelForm from "@toonflow/node-shared/modelForm";
import { languageOptions, sampleRateOptions, formatOptions } from "../audioSettings";

defineProps<{ model?: NodeMediaModel; disabled?: boolean }>();
const settingsVisible = ref(false);
const language = defineModel<string>("language", { required: true });
const sampleRate = defineModel<number>("sampleRate", { required: true });
const format = defineModel<string>("format", { required: true });
const other = defineModel<Record<string, unknown>>("other", { required: true });
const formatLabels: Record<string, string> = { wav: "WAV", mp3: "MP3", pcm: "PCM", ogg_opus: "Ogg Opus" };
const sampleRates = sampleRateOptions.map(value => ({ label: `${value / 1000}k`, value }));
const formats = formatOptions.map(value => ({ label: value === "ogg_opus" ? "Opus" : formatLabels[value], value }));
const languageLabel = computed(() => languageOptions.find(item => item.value === language.value)?.label ?? language.value);

const taskOptions = [
  { label: "生成音频", value: "generate" },
  { label: "音频分轨", value: "separate" },
  { label: "视频翻配", value: "dubbing" },
];
const task = computed<string>({
  get: () => String(other.value.task ?? "generate"),
  set: value => { other.value = { ...other.value, task: value }; },
});
const targetLanguage = computed<string>({
  get: () => String(other.value.targetLanguage ?? "en"),
  set: value => { other.value = { ...other.value, targetLanguage: value }; },
});
const dialogueEnhancement = computed<string>({
  get: () => String(other.value.dialogueEnhancement ?? ""),
  set: value => { other.value = { ...other.value, dialogueEnhancement: value }; },
});
const enhancementOptions = [
  { label: "关闭", value: "" },
  { label: "轻", value: "low" },
  { label: "中", value: "medium" },
  { label: "强", value: "high" },
];
// 方舟 Seed-Audio 1.5 视频翻配：中/英源视频可翻配到 30 个目标语种
const dubbingLanguages = [
  { label: "中文", value: "zh" }, { label: "英语", value: "en" }, { label: "日语", value: "ja" },
  { label: "韩语", value: "ko" }, { label: "德语", value: "de" }, { label: "法语", value: "fr" },
  { label: "巴西葡语", value: "pt-BR" }, { label: "泰语", value: "th" }, { label: "印尼语", value: "id" },
  { label: "越南语", value: "vi" }, { label: "马来语", value: "ms" }, { label: "菲律宾语", value: "fil" },
  { label: "意大利语", value: "it" }, { label: "俄语", value: "ru" }, { label: "荷兰语", value: "nl" },
  { label: "波兰语", value: "pl" }, { label: "土耳其语", value: "tr" }, { label: "瑞典语", value: "sv" },
  { label: "西班牙语（西班牙）", value: "es-ES" }, { label: "西班牙语（墨西哥）", value: "es-MX" },
  { label: "阿语", value: "ar" }, { label: "葡葡", value: "pt-PT" }, { label: "芬兰语", value: "fi" },
  { label: "丹麦语", value: "da" }, { label: "挪威语", value: "no" }, { label: "捷克语", value: "cs" },
  { label: "匈牙利语", value: "hu" }, { label: "希腊语", value: "el" }, { label: "罗马尼亚语", value: "ro" },
  { label: "印地语", value: "hi" },
];
const taskHint = computed(() => task.value === "separate"
  ? "接 1 段音频，提示词写清拆成几轨（人声 / 音乐 / 音效），输出最多 6 条音轨"
  : "接 1 段带人声的视频，按目标语种逐句翻配，画面不变");
const summaryLabel = computed(() => {
  if (task.value === "separate") return "分轨 · " + sampleRate.value / 1000 + "k · " + format.value;
  if (task.value === "dubbing") return "翻配 → " + (dubbingLanguages.find(item => item.value === targetLanguage.value)?.label ?? targetLanguage.value);
  return languageLabel.value + " · " + sampleRate.value / 1000 + "k · " + format.value;
});
</script>

<style scoped lang="scss">
.settingsButton {
  flex-shrink: 0;
  :deep(> span) { gap: 6px; }
}

.generationSettings {
  text-align: left;

  .settingsHeader {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-bottom: 12px;
    margin-bottom: 14px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    color: var(--el-text-color-primary);
    font-size: 13px;
    font-weight: 600;
  }

  .settingTip {
    margin: -4px 0 2px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    line-height: 1.5;
  }

  .settingsFields {
    display: flex;
    flex-direction: column;
    gap: 14px;

    .settingField {
      display: flex;
      align-items: center;
      gap: 12px;

      .fieldLabel {
        flex: 0 0 60px;
        color: var(--el-text-color-secondary);
        font-size: 12px;
      }

      .el-segmented {
        flex: 1;
        min-width: 0;
        --el-border-radius-base: 8px;
        --el-segmented-item-selected-bg-color: var(--el-fill-color-darker);
        --el-segmented-item-selected-color: var(--el-text-color-primary);

        :deep(.el-segmented__item) { min-width: 0; padding: 0 6px; }
        :deep(.el-segmented__item-label) { font-size: 12px; }
      }
    }
  }

  .settingsSummary {
    margin-top: 14px;
    color: var(--el-text-color-placeholder);
    font-size: 11px;
    line-height: 18px;
    text-align: right;
  }
}
</style>
