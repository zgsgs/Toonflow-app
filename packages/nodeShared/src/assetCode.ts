/**
 * 资产编码识别。
 *
 * 编码约定：2~4 位大写前缀 + 1~3 位编号，前缀与编号之间可带一个连字符。
 *   CH01 角色卡   EX01 表情卡   SQ01 编队图
 *   PL01 比例图   ST01 状态卡   SD01 分镜
 *   SC01 场景     PR01 道具     TPL01 模板
 *   AU01 音频（干音/配音）      SFX01 音效   BGM01 配乐
 *
 * 用途：提示词里出现编码时自动定位画布上的对应资产并建立引用，
 * 免去手点 @ 菜单，粘贴一整套分镜提示词即可完成引用。
 */
const ASSET_CODE_PATTERN = /\b(CH|EX|SQ|PL|ST|SD|SC|PROP|PR|TPL|AU|AUD|SFX|SND|BGM)-?\d{1,3}\b/gi;

/** 从纯文本里提取资产编码，去重并统一大写，保持出现顺序。 */
export function extractAssetCodes(text: string): string[] {
  const codes: string[] = [];
  for (const match of text.matchAll(ASSET_CODE_PATTERN)) {
    const code = match[0].replace(/-/g, "").toUpperCase();
    if (!codes.includes(code)) codes.push(code);
  }
  return codes;
}

/** 判断某段文本里是否出现资产编码。 */
export function hasAssetCode(text: string): boolean {
  return extractAssetCodes(text).length > 0;
}
