import { toSimplified } from "./traditional-to-simplified";

export { toSimplified };

const KANA = /[\u3040-\u30ff\u31f0-\u31ff]/;

/** 标签里偶发把 GBK 歌手名按 Latin-1 读出，例如「周杰伦」变成「ÖÜ½ÜÂ×」。已有汉字则不动。 */
export function repairLegacyChinese(value: string): string {
  const text = value.trim();
  if (!text || /[\u3400-\u9fff]/.test(text)) {
    return text;
  }
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code > 0xff) {
      return text;
    }
    bytes.push(code);
  }
  if (!bytes.some((byte) => byte >= 0x80)) {
    return text;
  }
  const decoded = new TextDecoder("gb18030").decode(Uint8Array.from(bytes));
  if (/[\u3400-\u9fff]/.test(decoded) && !decoded.includes("\uFFFD")) {
    return decoded;
  }
  return text;
}

/** 标题、歌手、专辑、歌词或文件名里有假名，就按日文处理。 */
export function textIsJapanese(
  parts: readonly (string | undefined | null)[],
): boolean {
  return parts.some((part) => Boolean(part && KANA.test(part)));
}

/**
 * 先还原乱码。日文保持原文，避免把「奇跡」收成「奇迹」。
 * 没有假名、也没有标成日文时，再把繁体转成简体。
 */
export function prepareDisplayText(
  value: string,
  options?: { japanese?: boolean },
): string {
  const repaired = repairLegacyChinese(value);
  if (!repaired || options?.japanese || KANA.test(repaired)) {
    return repaired;
  }
  return toSimplified(repaired);
}

/**
 * QQ 用单个数字表示「覆盖几个汉字」，无读音时会写成连续的 `1`（空单位），
 * 例如标题里的中文译名 `1ま11111し`。这是合法格式，不能整行丢掉。
 * 保留此函数供旧测试与调用方兼容，始终视为未损坏。
 */
export function kanaTagIsCorrupt(line: string): boolean {
  void line;
  return false;
}

const TRANSLATION_MARK = "[rmv-translation]";
const ROMAN_MARK = "[rmv-roman]";

export function sanitizeLyric(
  content: string,
  options?: { japanese?: boolean },
): string {
  let japaneseBody = Boolean(options?.japanese);
  return content
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed === TRANSLATION_MARK) {
        japaneseBody = false;
        return line;
      }
      if (trimmed === ROMAN_MARK) {
        japaneseBody = Boolean(options?.japanese);
        return line;
      }
      return prepareDisplayText(line, { japanese: japaneseBody });
    })
    .join("\n");
}
