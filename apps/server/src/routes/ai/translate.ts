import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";
import { validationOptions } from "@/lib/i18n";
import u from "@/utils";

// ACT: 提示词中英互译，固定走账号里已配置的线上文本模型（速度快、按量计费极低）。
const inputSchema = z.object({
  text: z.string().trim().min(1).max(20000),
  to: z.enum(["zh", "en"]).optional(),
});

// 依次尝试：Toonflow 账号文本（实测最快）→ 方舟轻量文本（走火山免费额度）→ 方舟其他档。
const CLOUD_PREFERRED = [
  { providerId: "Toonflow", modelId: "deepseek-v4.1-flash" },
  { providerId: "arkText", modelId: "doubao-seed-2-0-lite-260428" },
  { providerId: "arkText", modelId: "doubao-seed-2-1-lite-260915" },
  { providerId: "arkText", modelId: "doubao-seed-2-0-mini-260428" },
];

const SYSTEM_PROMPT = [
  "你是 AI 生成提示词的双语转换引擎。输入是一段图片/视频/音频生成提示词，其中可能夹带形如 [[T1]] 的占位标记或 {{ref 1}} 的引用标记。",
  "必须遵守：",
  "1. 只做语言转换，不增删信息、不解释、不加引号或任何前后缀。",
  "2. 所有 [[Tn]] 与 {{ref n}} 标记必须原样保留，数量一致，放在与原文语义对应的位置。",
  "3. 数字、比例（如 16:9）、分辨率、资产编码（如 CH01、SQ02、TPL-01）、专有名词、镜头术语原样保留。",
  "4. 保持原有换行结构。",
  "5. 中文转英文时，使用生成模型能直接理解的具体英文（材质、光线、镜头、构图、动作、服装细节），不要文学化意译；英文转中文时同样写具体可执行的描述。",
  "只输出译文本身。",
].join("\n");

function stripWrapper(value: string) {
  return value.replace(/^```[a-z]*\n?/i, "").replace(/```$/i, "").trim();
}

async function translateOnce(providerId: string, modelId: string, text: string, to: "zh" | "en", signal: AbortSignal) {
  const configured = await u.ai.getConfiguredModel(providerId, modelId);
  const stream = u.ai.streamAi(configured, {
    systemPrompt: SYSTEM_PROMPT,
    messages: [{ role: "user", timestamp: Date.now(), content: `翻译为${to === "en" ? "英文" : "中文"}：\n\n${text}` }],
  }, signal);
  let output = "";
  for await (const event of stream) {
    if (event.type === "text_delta" && event.delta) output += event.delta;
  }
  const message = await stream.result();
  if (message.stopReason === "error" || message.stopReason === "aborted") throw new Error(message.errorMessage || "模型请求失败");
  const finalText = output || message.content.filter(part => part.type === "text").map(part => (part as { text: string }).text).join("");
  return stripWrapper(finalText);
}

export default Router().post("/", validateFields(inputSchema.shape), async (req, res) => {
  const input = inputSchema.parse(req.body, validationOptions());
  const target = input.to ?? (/[\u4e00-\u9fff]/.test(input.text) ? "en" : "zh");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  const close = () => controller.abort();
  res.once("close", close);
  req.once("aborted", close);
  try {
    let lastError: unknown;
    for (const candidate of CLOUD_PREFERRED) {
      try {
        const translated = await translateOnce(candidate.providerId, candidate.modelId, input.text, target, controller.signal);
        if (!translated) throw new Error("翻译结果为空");
        if (!res.destroyed) {
          res.set("Cache-Control", "no-store").json(success({
            text: translated, to: target, engine: "cloud", providerId: candidate.providerId, model: candidate.modelId,
          }));
        }
        return;
      } catch (cause) {
        lastError = cause;
        if (controller.signal.aborted) return;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("线上文本模型不可用，请在设置中配置文本模型");
  } catch (cause) {
    if (controller.signal.aborted) return;
    throw cause;
  } finally {
    clearTimeout(timer);
    res.off("close", close);
    req.off("aborted", close);
  }
});
