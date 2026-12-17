export default {
  id: "arkMedia",
  label: "火山方舟 · 豆包生图",
  version: "2.0.0",
  readme: "通过火山方舟 OpenAI 兼容 images/generations 接口调用豆包 Seedream 生图模型。API Key 在下方表单填写，可在方舟控制台创建。已实测支持文生图；尺寸声明为实际验证通过的 1024x1024、2048x2048、1920x1080、1080x1920。",
  rules: [
    { type: "input", field: "apiKey", title: "API Key", value: "", props: { type: "password", showPassword: true, autocomplete: "off" } },
    { type: "input", field: "baseUrl", title: "API 地址", value: "https://ark.cn-beijing.volces.com/api/v3", props: { autocomplete: "off" } },
  ],
  models: [
    { id: "doubao-seedream-4-0-20260415", label: "Seedream 4.0", type: "image", mode: ["text"], imageSizes: ["1024x1024", "2048x2048", "1920x1080", "1080x1920"], imageRatios: ["1:1", "16:9", "9:16"] },
    { id: "doubao-seedream-5-0-flash-260915", label: "Seedream 5.0 Flash", type: "image", mode: ["text"], imageSizes: ["1024x1024", "2048x2048", "1920x1080", "1080x1920"], imageRatios: ["1:1", "16:9", "9:16"] },
    { id: "doubao-seedream-5-0-pro-260628", label: "Seedream 5.0 Pro", type: "image", mode: ["text"], imageSizes: ["1024x1024", "2048x2048", "1920x1080", "1080x1920"], imageRatios: ["1:1", "16:9", "9:16"] },
  ],
  async generateImage(this: { config: { apiKey?: string; baseUrl?: string }; signal?: AbortSignal; tool: { fetch: typeof fetch } }, request: { model: string; prompt: string; images?: unknown[]; mask?: unknown; n?: number; ratio?: string; size?: string; quality?: string; outputFormat?: string; other?: Record<string, unknown> }): Promise<{ mediaType: "image"; type: "url"; url: string }[]> {
    this.signal?.throwIfAborted();
    const apiKey = String(this.config.apiKey ?? "").trim();
    if (!apiKey) throw new Error("请填写火山方舟 API Key");
    if (!request.prompt?.trim()) throw new Error("提示词不能为空");
    if (request.images?.length || request.mask) throw new Error("此供应商当前仅支持文生图，不支持参考图或遮罩");
    if (request.quality !== undefined || request.outputFormat !== undefined || Object.keys(request.other ?? {}).length) {
      throw new Error("此供应商不支持画质、输出格式或额外参数");
    }
    const supportedModels = ["doubao-seedream-4-0-20260415", "doubao-seedream-5-0-flash-260915", "doubao-seedream-5-0-pro-260628"];
    if (!supportedModels.includes(request.model)) throw new Error("不支持的模型：" + request.model);
    const sizeMap: Record<string, string> = { "1:1": "1024x1024", "16:9": "1920x1080", "9:16": "1080x1920" };
    const size = request.size || (request.ratio ? sizeMap[request.ratio] : "1024x1024") || "1024x1024";
    const allowedSizes = ["1024x1024", "2048x2048", "1920x1080", "1080x1920"];
    if (!allowedSizes.includes(size)) throw new Error("不支持的尺寸：" + size);
    const n = request.n ?? 1;
    if (n !== 1) throw new Error("此供应商当前仅支持一次生成一张");
    const base = String(this.config.baseUrl ?? "https://ark.cn-beijing.volces.com/api/v3").replace(/\/$/, "");
    const signal = AbortSignal.any([AbortSignal.timeout(180000), ...(this.signal ? [this.signal] : [])]);
    const response = await this.tool.fetch(base + "/images/generations", {
      method: "POST",
      headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ model: request.model, prompt: request.prompt, size, n: 1 }),
      signal,
    });
    if (!response.ok) throw new Error("方舟生图请求失败，HTTP " + response.status);
    const result: unknown = await response.json();
    if (!result || typeof result !== "object" || !("data" in result) || !Array.isArray(result.data) || result.data.length === 0) {
      throw new Error("方舟未返回图片数据");
    }
    const assets: { mediaType: "image"; type: "url"; url: string }[] = [];
    for (const item of result.data) {
      if (!item || typeof item !== "object" || !("url" in item) || typeof item.url !== "string" || !URL.canParse(item.url)) continue;
      const protocol = new URL(item.url).protocol;
      if (protocol !== "https:" && protocol !== "http:") continue;
      assets.push({ mediaType: "image", type: "url", url: item.url });
    }
    if (!assets.length) throw new Error("方舟返回的图片地址无效");
    signal.throwIfAborted();
    return assets;
  },
};
