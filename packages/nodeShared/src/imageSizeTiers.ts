// 分辨率档位 → 宽高像素的展示用映射。
// 数据来源：火山方舟《图片生成教程》分辨率与宽高映射表（2026-12）。后端 provider 内有一份等价实现，
// 改档位官方映射时两处一起更新：data/providers/arkMedia.ts 的 SIZE_TIERS。
type TierTable = Record<string, Record<string, string>>;

const SEEDREAM_40: TierTable = {
  "1K": { "1:1": "1024x1024", "4:3": "1152x864", "3:4": "864x1152", "16:9": "1280x720", "9:16": "720x1280", "3:2": "1248x832", "2:3": "832x1248", "21:9": "1512x648" },
  "2K": { "1:1": "2048x2048", "4:3": "2304x1728", "3:4": "1728x2304", "16:9": "2848x1600", "9:16": "1600x2848", "3:2": "2496x1664", "2:3": "1664x2496", "21:9": "3136x1344" },
  "4K": { "1:1": "4096x4096", "4:3": "4704x3520", "3:4": "3520x4704", "16:9": "5504x3040", "9:16": "3040x5504", "3:2": "4992x3328", "2:3": "3328x4992", "21:9": "6240x2656" },
};

const SEEDREAM_5: TierTable = {
  "1K": { "1:1": "1024x1024", "4:3": "1152x864", "3:4": "864x1152", "16:9": "1424x800", "9:16": "800x1424", "3:2": "1248x832", "2:3": "832x1248", "21:9": "1568x672" },
  "1.5K": { "1:1": "1536x1536", "4:3": "1792x1344", "3:4": "1344x1792", "16:9": "2048x1152", "9:16": "1152x2048", "3:2": "1872x1248", "2:3": "1248x1872", "21:9": "2352x1008" },
  "2K": { "1:1": "2048x2048", "4:3": "2368x1776", "3:4": "1776x2368", "16:9": "2816x1584", "9:16": "1584x2816", "3:2": "2496x1664", "2:3": "1664x2496", "21:9": "3136x1344" },
};

const TIER_PATTERN = /^\d+(?:\.\d+)?K$/i;

export function isSizeTier(value: string) {
  return TIER_PATTERN.test(String(value ?? "").trim());
}

function tableOf(modelId?: string): TierTable | undefined {
  const id = String(modelId ?? "").toLowerCase();
  if (!id.includes("seedream")) return undefined;
  return id.includes("seedream-4-0") ? SEEDREAM_40 : SEEDREAM_5;
}

/** 档位 + 比例 → 具体宽高；不是档位或没有对应映射时返回 undefined。 */
export function tierPixels(modelId: string | undefined, tier: string, ratio: string): string | undefined {
  const table = tableOf(modelId);
  if (!table) return undefined;
  const key = String(tier ?? "").trim().toUpperCase();
  const pixelsByRatio = table[key];
  if (!pixelsByRatio) return undefined;
  return pixelsByRatio[ratio] ?? pixelsByRatio["1:1"];
}

/** 老画布里写死的像素值（如 1920x1080）按长边折算成档位，用于选项迁移。 */
export function tierOfPixels(value: string): string | undefined {
  const matched = /^(\d+)\s*[x×*]\s*(\d+)$/.exec(String(value ?? "").trim());
  if (!matched) return undefined;
  const longEdge = Math.max(Number(matched[1]), Number(matched[2]));
  if (longEdge >= 3500) return "4K";
  if (longEdge >= 1900) return "2K";
  if (longEdge >= 1400) return "1.5K";
  return "1K";
}
