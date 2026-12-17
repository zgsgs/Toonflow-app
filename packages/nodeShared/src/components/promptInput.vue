<template>
  <div class="promptInputWrap nodrag nopan nowheel">
    <el-button
      class="translateButton"
      :class="{ hasExpand: expandable }"
      text
      circle
      :loading="translating"
      :title="langLabel === 'EN' ? '转为英文生成（再点切回中文编辑）' : '切回中文编辑（再点转回英文）'"
      :aria-label="langLabel === 'EN' ? '转为英文提示词' : '转为中文提示词'"
      @mousedown.prevent
      @click.stop="translatePrompt">
      <span v-if="!translating" class="langLabel">{{ langLabel }}</span>
    </el-button>
    <el-button v-if="expandable" class="expandButton" :icon="IconMaximize" text circle title="展开编辑提示词" aria-label="展开编辑提示词" @mousedown.prevent @click.stop="expanded = true" />
    <slot name="actions" />
    <teleport :to="expandedTarget || 'body'" :disabled="!expanded || !expandedTarget">
      <div ref="senderElement" class="promptInput nodrag nopan nowheel" :class="{ expandedInput: expanded }" @keydown.capture="handleMentionKey" @click.capture="previewReference" />
    </teleport>
  </div>
  <el-dialog v-if="expandable" v-model="expanded" class="promptEditorDialog" width="80%" alignCenter appendToBody :closeOnClickModal="false" @opened="sender?.focus('mark')" @close="expanded = false" @closed="sender?.focus('mark')">
    <template #header>
      <div class="promptEditorHeader">
        <span>生成提示词</span>
        <el-button class="editorTranslate" text :loading="translating" :title="langLabel === 'EN' ? '转为英文生成（再点切回中文编辑）' : '切回中文编辑（再点转回英文）'" @click="translatePrompt">{{ langLabel }}</el-button>
      </div>
    </template>
    <div ref="expandedTarget" class="promptExpandedTarget nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop />
  </el-dialog>
  <el-image-viewer v-if="previewUrl" :urlList="[previewUrl]" teleported @close="previewReferenceId = undefined" />
  <teleport :to="mentionTarget || 'body'">
    <promptReferenceMenu
      v-if="mentionVisible"
      ref="mentionMenu"
      :references="references"
      :materials="materials ?? []"
      :query="mentionQuery"
      :anchor="mentionAnchor"
      :zIndex="mentionZIndex"
      :busy="selectingReference"
      :hasAssetLibrary="!!selectAsset"
      @select="id => chooseReference(() => references.find(item => item.id === id))"
      @selectMaterial="id => chooseReference(() => selectMaterial?.(id))"
      @selectAsset="chooseReference(() => selectAsset?.())"
      @close="dismissMentionMenu" />
  </teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { ElButton, ElDialog, ElImageViewer, ElMessage, useZIndex } from "element-plus";
import { IconMaximize } from "@tabler/icons-vue";
import xSender, { type AnyTagProps, type MentionItem } from "x-sender";
import "x-sender/lib/XSender.css";
import type { MaterialMention, ReferenceMention } from "../useNodeReferences";
import { getPromptText } from "../promptText";
import { extractAssetCodes } from "../assetCode";
import promptReferenceMenu from "./promptReferenceMenu.vue";

type Reference = ReferenceMention;
const props = defineProps<{
  references: Reference[];
  materials?: MaterialMention[];
  selectMaterial?: (id: string) => Promise<Reference | undefined>;
  selectAsset?: () => Promise<Reference | undefined>;
  /** 资产编码自动引用：输入/粘贴编码后自动连线并把编码替换成引用标签。 */
  resolveCodes?: (codes: string[]) => Promise<Record<string, Reference>>;
  expandable?: boolean;
  placeholder?: string;
}>();
const model = defineModel<AnyTagProps[][]>({ required: true });
const text = defineModel<string>("text", { default: "" });
const senderElement = ref<HTMLElement>();
const expanded = ref(false);
const expandedTarget = ref<HTMLElement>();
const { nextZIndex } = useZIndex();
const mentionMenu = ref<InstanceType<typeof promptReferenceMenu>>();
const mentionTarget = ref<HTMLElement>();
const mentionVisible = ref(false);
const mentionQuery = ref("");
const mentionAnchor = ref({ left: 0, top: 0, bottom: 0 });
const mentionZIndex = ref(0);
const selectingReference = ref(false);
type MentionCursor = { gridIndex: number; childIndex: number; offset: number; text: string; start: number };
let mentionCursor: MentionCursor | undefined;
const previewReferenceId = ref<string>();
const translating = ref(false);
const previewUrl = computed(() => {
  const reference = props.references.find(item => item.id === previewReferenceId.value);
  return reference?.previewable === false ? "" : String(reference?.avatar ?? "");
});
let sender: xSender | undefined;
let resetTask: Promise<void> | undefined;

function closeMentionMenu() {
  mentionVisible.value = false;
}

async function dismissMentionMenu() {
  closeMentionMenu();
  await nextTick();
  sender?.focus("mark");
}

function updateMentionMenu() {
  const instance = sender;
  if (!instance || props.materials === undefined || selectingReference.value || instance.chatEditor.isComposition) return;
  if (document.activeElement && mentionMenu.value?.contains(document.activeElement)) return;
  const selection = instance.getSelection();
  const editor = instance.chatElement.richText;
  if (!selection.isCollapsed || !selection.rangeCount || !editor.contains(selection.focusNode)) return closeMentionMenu();
  const cursor = instance.getCurrentNode();
  if (cursor.instance?.type !== "Write") return closeMentionMenu();
  const before = cursor.instance.text.slice(0, cursor.offset);
  const start = before.lastIndexOf("@");
  if (start < 0 || /\s/.test(before.slice(start + 1))) return closeMentionMenu();
  const gridIndex = instance.chatEditor.NODES.indexOf(cursor.instance.context);
  const childIndex = cursor.instance.context.children.indexOf(cursor.instance);
  if (gridIndex < 0 || childIndex < 0) return closeMentionMenu();
  mentionCursor = { gridIndex, childIndex, offset: cursor.offset, text: cursor.instance.text, start };
  const range = selection.getRangeAt(0);
  const rect = range.getClientRects()[0] ?? editor.getBoundingClientRect();
  mentionAnchor.value = { left: rect.left, top: rect.top, bottom: rect.bottom };
  mentionQuery.value = before.slice(start + 1);
  mentionTarget.value = expanded.value && expandedTarget.value ? expandedTarget.value : editor.closest<HTMLElement>(".el-dialog") ?? document.body;
  if (!mentionVisible.value) mentionZIndex.value = nextZIndex();
  mentionVisible.value = true;
}

async function chooseReference(select: () => Reference | undefined | Promise<Reference | undefined>) {
  const instance = sender;
  const cursor = mentionCursor;
  if (!instance || !cursor || selectingReference.value) return;
  selectingReference.value = true;
  closeMentionMenu();
  try {
    const reference = await select();
    await nextTick();
    await instance.nextTick();
    if (resetTask) await resetTask;
    if (sender !== instance) return;
    const current = instance.chatEditor.NODES[cursor.gridIndex]?.children[cursor.childIndex];
    if (current?.type !== "Write" || current.text !== cursor.text) return;
    current.focus(cursor.offset);
    if (!reference) return;
    const resolved = props.references.find(item => item.id === reference.id);
    if (!resolved) return;
    await instance.backspace(cursor.start - cursor.offset);
    if (sender === instance) await instance.setHtml(referenceHtml(resolved));
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "引用素材失败");
  } finally {
    selectingReference.value = false;
  }
}

// ACT: 资产编码引用——粘贴或手打 CH01/SC03 这类唯一编码时，自动连线并在原位换成引用标签。
let linkingCodes = false;
let linkTimer: ReturnType<typeof setTimeout> | undefined;
const warnedCodes = new Set<string>();

function scheduleLinkAssetCodes(delay = 220) {
  if (!props.resolveCodes) return;
  if (linkTimer) clearTimeout(linkTimer);
  linkTimer = setTimeout(() => { void linkAssetCodes(); }, delay);
}

async function linkAssetCodes() {
  const instance = sender;
  if (!instance || !props.resolveCodes || linkingCodes) return;
  const codes = extractAssetCodes(getPromptText(instance.getModel()));
  if (!codes.length) return;
  linkingCodes = true;
  closeMentionMenu();
  try {
    const resolved = await props.resolveCodes(codes);
    const entries = Object.entries(resolved);
    if (sender !== instance) return;
    if (!entries.length) {
      const fresh = codes.filter(code => !warnedCodes.has(code));
      codes.forEach(code => warnedCodes.add(code));
      if (fresh.length) ElMessage.warning(`未匹配到资产编码：${fresh.join(" / ")}（确认资产在画布上且标签带编码）`);
      return;
    }
    Object.keys(resolved).forEach(code => warnedCodes.delete(code));
    const next = instance.getModel().map(line => line.map(tag => {
      if (tag.type !== "Write") return tag;
      let value = tag.text;
      for (const [code, reference] of entries) {
        const matched = /^([A-Z]+)(\d+)$/.exec(code);
        if (!matched) continue;
        const pattern = new RegExp(`\\b${matched[1]}-?0*${matched[2]}\\b`, "gi");
        value = value.replace(pattern, reference.value);
      }
      return value === tag.text ? tag : { ...tag, text: value };
    }));
    syncModel(next);
    ElMessage.success(`已自动引用 ${entries.length} 个资产：${entries.map(([code]) => code).join(" / ")}`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "按编码引用资产失败");
  } finally {
    linkingCodes = false;
  }
}

function previewReference(event: MouseEvent) {  const tag = event.target instanceof Element ? event.target.closest<HTMLElement>(".imageReference[data-reference-id]") : null;
  const reference = props.references.find(item => item.id === tag?.dataset.referenceId);
  if (!reference?.avatar || reference.previewable === false) return;
  event.preventDefault();
  event.stopPropagation();
  sender?.bus.emit(xSender.EventSet.EVENT_COMMON_DIALOG_CLOSE);
  closeMentionMenu();
  previewReferenceId.value = reference.id;
}

function referenceHtml(reference: Reference) {
  const tag = document.createElement("span");
  tag.className = "imageReference";
  tag.dataset.referenceId = reference.id;
  tag.dataset.value = reference.value;
  if (reference.avatar) {
    if (reference.previewable !== false) tag.classList.add("previewable");
    const image = document.createElement("img");
    image.src = String(reference.avatar);
    image.alt = "";
    image.draggable = false;
    tag.append(image);
  }
  tag.append(document.createTextNode(reference.label || reference.name));
  return tag.outerHTML;
}

// ACT: 中英互译时把参考标签、@素材等非文本节点抽成 [[Tn]] 占位，译文只换文字，标签原样复位。
function tokenize(value: AnyTagProps[][]) {
  const tags: AnyTagProps[] = [];
  const plain = value.map(line => line.map(tag => {
    if (tag.type === "Write") return tag.text;
    tags.push(tag);
    return `[[T${tags.length}]]`;
  }).join("")).join("\n");
  return { plain, tags };
}

function rebuild(translated: string, tags: AnyTagProps[]): AnyTagProps[][] {
  return translated.split(/\r?\n/).map(line => {
    const parts = line.split(/\[\[T(\d+)\]\]/g);
    const result: AnyTagProps[] = [];
    parts.forEach((part, index) => {
      if (index % 2 === 0) {
        if (part) result.push({ type: "Write", text: part });
        return;
      }
      const tag = tags[Number(part) - 1];
      if (tag) result.push(tag);
    });
    return result.length ? result : [{ type: "Write", text: "" }];
  });
}

// ACT: 中英两份稿各存一份；未改动的稿直接切换，改过的稿才重新翻译，避免来回翻造成语义漂移。
const pair: { zh?: { text: string; tags: AnyTagProps[] }; en?: { text: string; tags: AnyTagProps[] } } = {};
let lastApplied = "";

function isChinese(value: string) {
  const plain = value.replace(/\[\[T\d+\]\]/g, "");
  const cjk = (plain.match(/[\u4e00-\u9fff]/g) ?? []).length;
  return cjk > 0 && cjk * 6 >= plain.replace(/\s/g, "").length;
}

// 按钮显示“点下去会变成哪种语言”：中文稿显示 EN，英文稿显示 中。
const langLabel = computed(() => (isChinese(getPromptText(model.value)) ? "EN" : "中"));

async function translatePrompt() {
  if (translating.value) return;
  const { plain, tags } = tokenize(sender?.getModel() ?? model.value);
  if (!plain.replace(/\[\[T\d+\]\]/g, "").trim()) {
    ElMessage.warning("提示词为空，先写点内容再翻译");
    return;
  }
  const current = isChinese(plain) ? "zh" : "en";
  const other = current === "zh" ? "en" : "zh";
  // 只有内容被改过（与上次切换/翻译后不同）才作废另一份稿。
  if (plain !== lastApplied) delete pair[other];
  pair[current] = { text: plain, tags };
  const counterpart = pair[other];
  if (counterpart) {
    model.value = rebuild(counterpart.text, counterpart.tags);
    lastApplied = counterpart.text;
    ElMessage.success(other === "en" ? "已切回英文稿（原文未改，瞬间切回）" : "已切回中文稿（原文未改，瞬间切回）");
    return;
  }
  translating.value = true;
  try {
    const response = await fetch("/api/ai/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-toonflow-workspace": "1" },
      body: JSON.stringify({ text: plain, to: other }),
    });
    const payload = await response.json() as { code?: number; message?: string; data?: { text?: string } };
    if (payload.code !== 200) throw new Error(payload.message || "翻译失败");
    const translated = String(payload.data?.text ?? "").trim();
    if (!translated) throw new Error("翻译结果为空");
    const missing = tags.map((_, index) => `[[T${index + 1}]]`).filter(marker => !translated.includes(marker));
    if (missing.length) throw new Error("译文丢失了参考标记，已保留原文，请重试");
    pair[other] = { text: translated, tags };
    model.value = rebuild(translated, tags);
    lastApplied = translated;
    ElMessage.success(other === "en" ? "已转为英文（再点切回中文）" : "已转为中文（再点切回英文）");
  } catch (error) {
    ElMessage.error(error instanceof Error ? `翻译失败：${error.message}` : "翻译失败");
  } finally {
    translating.value = false;
  }
}

function normalizeModel(value: AnyTagProps[][]): AnyTagProps[][] {
  if (!value.length) return [[{ type: "Write", text: "" }]];
  return value.map(line => {
    const tags = line.flatMap((tag): AnyTagProps[] => {
      if (tag.type === "Write") return tag.text.split(/(\{\{ref \d+\}\})/g).map(text => {
        const reference = props.references.find(item => item.value === text);
        return reference
          ? { type: "Custom", html: `<span style="display: inline-block;">${referenceHtml(reference)}</span>` }
          : { type: "Write", text };
      });
      if (tag.type !== "Custom") return [tag];
      const template = document.createElement("template");
      template.innerHTML = tag.html;
      const id = template.content.querySelector<HTMLElement>(".imageReference[data-reference-id]")?.dataset.referenceId;
      if (!id) return [tag];
      const reference = props.references.find(item => item.id === id);
      if (!reference) return [];
      return [{ type: "Custom", html: `<span style="display: inline-block;">${referenceHtml(reference)}</span>` }];
    });
    const next: AnyTagProps[] = [{ type: "Write", text: "" }];
    for (const tag of tags) {
      const previous = next[next.length - 1];
      if (tag.type === "Write" && previous.type === "Write") previous.text += tag.text;
      else {
        if (tag.type !== "Write" && previous.type !== "Write") next.push({ type: "Write", text: "" });
        next.push(tag);
      }
    }
    if (next[next.length - 1].type !== "Write") next.push({ type: "Write", text: "" });
    return next;
  });
}

function releaseNodeFocus(instance: xSender) {
  // ACT: 1.4.6 的排队输入回调仍会聚焦旧 Write；仅让即将移除的节点失效，库支持取消回调后可移除。
  for (const grid of instance.chatEditor.NODES) {
    for (const node of grid.children) {
      if (node.type === "Write" || node.type === "Input") node.focus = () => {};
    }
  }
}

function syncModel(value = sender?.getModel() ?? model.value) {
  // 输入法组字时只同步文本，等 compositionend 后再替换参考标签，保留正在编辑的 DOM。
  const next = sender?.chatEditor.isComposition ? value : normalizeModel(value);
  if (sender && JSON.stringify(sender.getModel()) !== JSON.stringify(next)) {
    const instance = sender;
    const editor = instance.chatElement.richText;
    const selection = instance.getSelection();
    const focused = document.activeElement === editor;
    const endpoints = focused ? [selection.anchorNode, selection.focusNode].map((node, index) => {
      const gridIndex = instance.chatEditor.NODES.findIndex(grid => grid.$el.contains(node));
      const grid = instance.chatEditor.NODES[gridIndex];
      const childIndex = grid?.children.findIndex(child => child.$el.contains(node)) ?? -1;
      const child = grid?.children[childIndex];
      return {
        gridIndex, childIndex,
        text: child?.type === "Write" || child?.type === "Input" ? child.text : undefined,
        offset: index ? selection.focusOffset : selection.anchorOffset,
      };
    }) : [];
    releaseNodeFocus(instance);
    const task = instance.reset({ chatNode: next, clearHistory: false });
    resetTask = task;
    void task.finally(() => { if (resetTask === task) resetTask = undefined; });
    // ACT: reset 同步重建 DOM，但下一帧会强制移到末尾；在此恢复选区，并在 reset 完成前抑制该次聚焦。
    const last = instance.chatEditor.NODES.at(-1)?.children.at(-1);
    if (last?.type === "Write") {
      Object.assign(instance.getCurrentNode(), { instance: last, node: last.$el.children[0].firstChild, offset: last.text.length || 1 });
    }
    const restored = endpoints.map(endpoint => {
      const target = instance.chatEditor.NODES[endpoint.gridIndex]?.children[endpoint.childIndex];
      if ((target?.type !== "Write" && target?.type !== "Input") || target.text !== endpoint.text) return;
      const node = target.type === "Write" ? target.$el.children[0].firstChild : target.$el.children[0].children[0].firstChild;
      if (node?.nodeType !== Node.TEXT_NODE || endpoint.offset > (node.textContent?.length ?? 0)) return;
      return { target, node, offset: endpoint.offset };
    });
    const [anchor, focus] = restored;
    if (anchor && focus) {
      focus.target.focus(focus.offset);
      selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
    } else if (focused && last?.type === "Write") last.focus(-1);
  }
  updateModel(next);
}

function getStoredModel(value: AnyTagProps[][]): AnyTagProps[][] {
  return value.map(line => line.map(tag => {
    if (tag.type !== "Custom") return tag;
    const template = document.createElement("template");
    template.innerHTML = tag.html;
    // 参考缩略图及其临时地址只用于显示，不进入持久化模型。
    const images = template.content.querySelectorAll(".imageReference img");
    if (!images.length) return tag;
    for (const image of images) image.remove();
    return { ...tag, html: template.innerHTML };
  }));
}

function updateModel(value: AnyTagProps[][]) {
  const next = getStoredModel(value);
  // ACT: 旧模型中的预览地址随下次实际编辑清理，避免仅打开文档就触发保存。
  if (JSON.stringify(getStoredModel(model.value)) !== JSON.stringify(next)) model.value = next;
  text.value = getPromptText(next);
}

watch(model, (value) => {
  if (sender && JSON.stringify(getStoredModel(value)) !== JSON.stringify(getStoredModel(sender.getModel()))) syncModel(value);
}, { deep: true });

watch(() => props.references, async (options) => {
  const instance = sender;
  if (!instance) return;
  instance.bus.emit(xSender.EventSet.EVENT_COMMON_DIALOG_CLOSE);
  if (props.materials === undefined) instance.updateConfig({ mentionConfig: { dialogTitle: "选择参考", callEvery: false, options } });
  // 等库将本帧的输入 DOM 写回模型后再更新参考，避免用旧文本重建输入框。
  await instance.nextTick();
  if (sender === instance) syncModel();
}, { deep: true });

watch(senderElement, (element, _previous, onCleanup) => {
  if (!element) return;
  const popup = document.createElement("div");
  popup.className = "textNodeMentions nodrag nopan nowheel";
  popup.style.zIndex = String(nextZIndex());
  document.body.appendChild(popup);
  const initialModel: AnyTagProps[][] = model.value.length ? model.value : text.value.split("\n").map(text => [{ type: "Write", text }]);
  const instance = new xSender(element, {
    autoFocus: false,
    placeholder: props.placeholder ?? "描述生成风格提示词；输入 @ 引用参考，或直接粘贴 CH01 / SC03 这类资产编码自动引用",
    chatStyle: { minHeight: "70px", maxHeight: "180px", fontSize: "14px", lineHeight: "1.6" },
    getPopupContainer: () => popup,
    // ACT: XSender 1.4.6 不支持分组候选渲染，扩展引用菜单由 Vue 管理，标签仍走编辑器公开 API。
    ...(props.materials === undefined ? { mentionConfig: { dialogTitle: "选择参考", callEvery: false, options: props.references } } : {}),
    keyboardSendFun: () => false,
    keyboardWrapFun: event => event.key === "Enter" && !event.isComposing,
  });
  sender = instance;
  // ACT: 弹窗只移动现有编辑器，保留参考标签、光标与撤销记录。
  const stopExpandedWatch = watch([expanded, expandedTarget], async ([visible, target]) => {
    instance.bus.emit(xSender.EventSet.EVENT_COMMON_DIALOG_CLOSE);
    closeMentionMenu();
    instance.updateConfig({ chatStyle: { minHeight: visible ? "100%" : "70px", maxHeight: visible ? "100%" : "180px" } });
    if (!visible || !target) return;
    await nextTick();
    if (sender !== instance || !expanded.value) return;
    popup.style.zIndex = String(nextZIndex());
  });
  const editor = instance.chatElement.richText;
  // ACT: 1.4.6 未检查卸载节点和空 Range 矩形；只适配当前实例，升级到库内修复后可移除。
  const chatEditor = instance.chatEditor as typeof instance.chatEditor & {
    focusFirst(): void;
    focusLast(): void;
    focusMark(): void;
    cursorView(): void;
    insertNodes(nodes: AnyTagProps[][]): Promise<void>;
  };
  for (const method of ["focusFirst", "focusLast", "focusMark"] as const) {
    const focus = chatEditor[method].bind(chatEditor);
    chatEditor[method] = () => {
      if (sender !== instance || !editor.isConnected || !editor.getClientRects().length) return;
      if (method === "focusLast" && resetTask) return;
      if (method === "focusMark" && !editor.contains(instance.getCurrentNode().node)) return chatEditor.focusLast();
      focus();
    };
  }
  const cursorView = chatEditor.cursorView.bind(chatEditor);
  chatEditor.cursorView = () => {
    const selection = instance.getSelection();
    if (sender !== instance || !editor.isConnected || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer) || !range.getClientRects().length || !editor.parentElement?.getClientRects().length) return;
    cursorView();
  };
  const insertNodes = chatEditor.insertNodes.bind(chatEditor);
  chatEditor.insertNodes = async nodes => {
    // 选区粘贴会先异步删除，再插入；关闭输入框后不再创建并聚焦新节点。
    if (sender === instance && editor.isConnected) await insertNodes(nodes);
  };
  editor.setAttribute("role", "textbox");
  editor.setAttribute("aria-label", "生成提示词");
  editor.setAttribute("aria-multiline", "true");
  instance.bus.on("textPrompt", xSender.EventSet.EVENT_COMMON_CHANGE, () => {
    syncModel();
    updateMentionMenu();
    scheduleLinkAssetCodes();
  });
  syncModel(initialModel);
  // ACT: XSender 1.4.6 默认复制标签名称；复用库截取的选区模型，仅覆盖纯文本，保留富文本粘贴。
  const copyText = (event: ClipboardEvent) => {
    const copied = event.clipboardData?.getData("application/chat-nodes");
    if (copied) event.clipboardData?.setData("text/plain", getPromptText(JSON.parse(copied)));
  };
  editor.addEventListener("copy", copyText);
  editor.addEventListener("cut", copyText);
  // 粘贴一大段提示词后立刻解析编码，比等输入事件更及时。
  const pasteCodes = () => scheduleLinkAssetCodes(80);
  editor.addEventListener("paste", pasteCodes);
  const updateMentionCursor = (event: KeyboardEvent | MouseEvent) => {
    if (event instanceof KeyboardEvent && ["Escape", "Enter", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    void instance.nextTick(() => { if (sender === instance) updateMentionMenu(); });
  };
  editor.addEventListener("keyup", updateMentionCursor);
  editor.addEventListener("click", updateMentionCursor);
  const selectReference = (event: MouseEvent) => {
    const item = (event.target as Element).closest<HTMLElement>(".chat-mention-dialog-item");
    if (!item) return;
    event.preventDefault();
    event.stopPropagation();
    const reference = props.references.find(reference => reference.id === item.dataset.id);
    if (reference) void insertReference(reference);
  };
  const closeOutside = (event: PointerEvent) => {
    if (!element.contains(event.target as Node) && !popup.contains(event.target as Node) && !mentionMenu.value?.contains(event.target as Node)) {
      instance.bus.emit(xSender.EventSet.EVENT_COMMON_DIALOG_CLOSE);
      closeMentionMenu();
    }
  };
  // ACT: XSender 1.4.6 的候选默认插入 Mention；捕获选择事件改用公开 setHtml，库支持自定义渲染后可替换。
  popup.addEventListener("click", selectReference, true);
  document.addEventListener("pointerdown", closeOutside, true);
  onCleanup(() => {
    stopExpandedWatch();
    updateModel(instance.getModel());
    releaseNodeFocus(instance);
    sender = undefined;
    closeMentionMenu();
    editor.removeEventListener("copy", copyText);
    editor.removeEventListener("cut", copyText);
    editor.removeEventListener("paste", pasteCodes);
    if (linkTimer) clearTimeout(linkTimer);
    editor.removeEventListener("keyup", updateMentionCursor);
    editor.removeEventListener("click", updateMentionCursor);
    document.removeEventListener("pointerdown", closeOutside, true);
    popup.removeEventListener("click", selectReference, true);
    // ACT: 1.4.6 的 destroy 会删除排队回调仍需用到的字段；先走公开清理事件，库修复后可直接 destroy。
    instance.bus.offKeyEvent("textPrompt");
    instance.bus.emit(xSender.EventSet.EVENT_COMMON_DIALOG_CLOSE);
    if (props.materials === undefined) instance.updateConfig({ mentionConfig: { dialogTitle: "选择参考", callEvery: false, options: [] } });
    instance.bus.emit(xSender.EventSet.EVENT_COMMON_DESTROY);
    popup.remove();
  });
});

async function insertReference(reference: MentionItem) {
  const instance = sender;
  if (!instance) return;
  const cursor = instance.getCurrentNode();
  const before = cursor.node.textContent?.slice(0, cursor.offset) ?? "";
  const start = before.lastIndexOf("@");
  if (start < 0) return;
  instance.bus.emit(xSender.EventSet.EVENT_COMMON_DIALOG_CLOSE);
  await instance.backspace(start - before.length);
  const current = props.references.find(item => item.id === reference.id);
  if (sender === instance && current) await instance.setHtml(referenceHtml(current));
}

function handleMentionKey(event: KeyboardEvent) {
  if (mentionVisible.value && mentionMenu.value?.handleKeydown(event)) return;
  if (!sender || event.isComposing || !["ArrowUp", "ArrowDown", "Enter", "Escape"].includes(event.key)) return;
  const dialog = sender.chatElement.dialogRoot.querySelector<HTMLElement>(".chat-mention-dialog-wrap");
  if (!dialog?.getClientRects().length) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === "Escape") {
    sender.bus.emit(xSender.EventSet.EVENT_COMMON_DIALOG_CLOSE);
    return;
  }
  // ACT: 1.4.6 的候选键盘监听在 window，会被骨架截断；只适配当前实例，库支持局部键盘 API 后可替换。
  const items = Array.from(dialog.querySelectorAll<HTMLElement>(".chat-mention-dialog-item")).filter(item => item.getClientRects().length);
  if (!items.length) return;
  const active = Math.max(0, items.findIndex(item => item.classList.contains("active")));
  if (event.key === "Enter") {
    items[active]?.click();
    return;
  }
  const next = (active + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
  items.forEach((item, index) => item.classList.toggle("active", index === next));
  items[next]?.scrollIntoView({ block: "nearest" });
}
</script>

<style scoped lang="scss">
.promptInputWrap {
  position: relative;
  margin: 12px 0 16px;

  .expandButton {
    position: absolute;
    top: 2px;
    right: 10px;
    z-index: 11;
    width: 24px;
    height: 24px;
    padding: 4px;
    color: var(--el-text-color-secondary);
  }

  .translateButton {
    position: absolute;
    top: 2px;
    right: 10px;
    z-index: 11;
    width: 24px;
    height: 24px;
    padding: 4px;
    color: var(--el-text-color-secondary);

    // ACT: 有展开按钮时，翻译按钮下移一行，和展开按钮同一条竖列，避免挤在同一行。
    &.hasExpand { top: 30px; }

    &:hover { color: var(--el-color-primary); }

    .langLabel {
      font-size: 10px;
      font-weight: 600;
      line-height: 1;
      letter-spacing: 0.2px;
    }
  }

  // ACT: 右侧只留图标实际占用的宽度（图标 24px + 右边距 10px），不再多留一段空白。
  &:has(.expandButton) .promptInput {
    :deep(.chat-rich-text > [contenteditable]),
    :deep(.chat-placeholder-wrap) { padding-right: 40px; }
  }

  &:not(:has(.expandButton)):has(.translateButton) .promptInput {
    :deep(.chat-rich-text > [contenteditable]),
    :deep(.chat-placeholder-wrap) { padding-right: 36px; }
  }

  &:not(:has(.expandButton)):not(:has(.translateButton)) .promptInput {
    :deep(.chat-rich-text > [contenteditable]),
    :deep(.chat-placeholder-wrap) { padding-right: 12px; }
  }
}

:global(.promptEditorHeader) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

:global(.promptEditorDialog) {
  display: flex;
  flex-direction: column;
  height: 80vh;
}

:global(.promptEditorDialog .el-dialog__body) { flex: 1; min-height: 0; }
.promptExpandedTarget { height: 100%; }

.promptInput,
:global(.textNodeMentions) {
  --chat-primary: var(--el-color-primary);
  --chat-text: var(--el-text-color-primary);
  --chat-text-secondary: var(--el-text-color-regular);
  --chat-text-placeholder: var(--el-text-color-placeholder);
  --chat-box: var(--el-bg-color-overlay);
  --chat-card: var(--el-fill-color-light);
  --chat-highlight: var(--el-color-primary-light-3);
  --chat-highlight-card: var(--el-fill-color);
  --chat-box-shadow: var(--el-box-shadow-light);
  --chat-rect-padding: 0px;
}

:global(.textNodeMentions) {
  position: fixed;
  inset: 0;
  pointer-events: none;
}

:global(.textNodeMentions .chat-dialog-wrap .chat-mention-dialog-wrap.chat-view-show) {
  animation: none;
}

.promptInput {
  display: block;
  cursor: text;
  -webkit-user-select: text;
  user-select: text;

  &.expandedInput {
    height: 100%;
    margin: 0;
  }

  // 最小高度加在滚动容器上，让编辑区撑满它，点击文字以外的空白也能聚焦。
  &:deep(.chat-rich-text) {
    display: flex;
    flex-direction: column;
  }

  &:deep(.chat-rich-text > [contenteditable]) {
    flex: 1 0 auto;
  }

  &:deep(.imageReference) {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin: 0 3px;
    padding: 2px 6px 2px 2px;
    border: 1px solid var(--el-border-color-lighter);
    border-radius: var(--el-border-radius-base);
    background: var(--el-fill-color-light);
    color: var(--el-text-color-primary);
    font-size: 12px;
    line-height: 18px;
    white-space: nowrap;
    vertical-align: middle;

    &.previewable {
      cursor: zoom-in;
    }

    img {
      width: 18px;
      height: 18px;
      flex-shrink: 0;
      object-fit: cover;
      border-radius: 3px;
      pointer-events: none;
    }
  }

  &:deep(.chat-placeholder-wrap) {
    font-style: normal;
    -webkit-user-select: none;
    user-select: none;
  }
}
</style>
