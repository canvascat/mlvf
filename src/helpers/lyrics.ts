import type { LyricLine } from "@applemusic-like-lyrics/core";
import {
  parseLrc,
  parseLys,
  parseQrc,
  parseYrc,
} from "@applemusic-like-lyrics/lyric";
import { TTMLParser, toAmllLyrics } from "@applemusic-like-lyrics/ttml";
import { DOMParser as XmlDomParser } from "@xmldom/xmldom";
import { attachQrcAnnotations } from "./qrc-aux";

export type LyricFormat = "lrc" | "ttml" | "yrc" | "qrc" | "lys";

const FORMAT_BY_EXT: Record<string, LyricFormat> = {
  ".lrc": "lrc",
  ".ttml": "ttml",
  ".yrc": "yrc",
  ".qrc": "qrc",
  ".lys": "lys",
};

function extname(filePath: string): string {
  const clean = filePath.split("?")[0] ?? filePath;
  const base = clean.split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}

export function detectLyricFormat(filePath: string): LyricFormat {
  const format = FORMAT_BY_EXT[extname(filePath)];
  if (!format) {
    throw new Error(`不支持的歌词格式: ${extname(filePath) || "(无扩展名)"}`);
  }
  return format;
}

type MappableLyricLine = {
  words: Array<{
    startTime: number;
    endTime: number;
    word: string;
    romanWord?: string;
  }>;
  startTime: number;
  endTime: number;
  translatedLyric?: string;
  romanLyric?: string;
  isBG?: boolean;
  isDuet?: boolean;
};

export function mapLyric(line: MappableLyricLine): LyricLine {
  return {
    words: line.words.map((w) => ({ ...w, obscene: false })),
    startTime: line.words[0]?.startTime ?? line.startTime ?? 0,
    endTime:
      line.words[line.words.length - 1]?.endTime ??
      line.endTime ??
      Number.POSITIVE_INFINITY,
    translatedLyric: line.translatedLyric ?? "",
    romanLyric: line.romanLyric ?? "",
    isBG: line.isBG ?? false,
    isDuet: line.isDuet ?? false,
  };
}

const QRC_TRANSLATION_MARK = "[rmv-translation]";
const QRC_ROMAN_MARK = "[rmv-roman]";

/**
 * 歌词正文后面可以用 [rmv-translation] / [rmv-roman] 带上翻译和罗马音，按时间挂回对应的歌词行。
 * QRC 用它带翻译和罗马音；LRC、YRC 只认翻译。
 */
function splitLyricBundle(raw: string): {
  main: string;
  translation: string;
  roman: string;
} {
  const transAt = raw.indexOf(QRC_TRANSLATION_MARK);
  const romanAt = raw.indexOf(QRC_ROMAN_MARK);
  const cuts = [transAt, romanAt].filter((index) => index >= 0);
  const qrcEnd = cuts.length > 0 ? Math.min(...cuts) : raw.length;
  const sliceMark = (mark: string, start: number): string => {
    if (start < 0) {
      return "";
    }
    const from = start + mark.length;
    const next = cuts.filter((index) => index > start);
    const to = next.length > 0 ? Math.min(...next) : raw.length;
    return raw.slice(from, to);
  };
  return {
    main: raw.slice(0, qrcEnd),
    translation: sliceMark(QRC_TRANSLATION_MARK, transAt),
    roman: sliceMark(QRC_ROMAN_MARK, romanAt),
  };
}

function parsedLines(raw: string, format: "lrc" | "qrc"): LyricLine[] {
  const text = raw.trim();
  if (!text) {
    return [];
  }
  const parsed = format === "lrc" ? parseLrc(text) : parseQrc(text);
  return sanitizeLyricTimestamps(parsed.map(mapLyric));
}

function extractKanaTag(qrc: string): string {
  const matches = qrc.match(/\[kana:[^\]]*\]/gi);
  return matches?.[matches.length - 1] ?? "";
}

export function parseLyricText(raw: string, format: LyricFormat): LyricLine[] {
  let lines: MappableLyricLine[];
  const bundle = splitLyricBundle(raw);
  const body = bundle.main;
  switch (format) {
    case "lrc":
      lines = parseLrc(body);
      break;
    case "yrc":
      lines = parseYrc(body);
      break;
    case "qrc":
      lines = parseQrc(body);
      break;
    case "ttml":
      lines = toAmllLyrics(
        TTMLParser.parse(body, { domParser: new XmlDomParser() }),
      ).lines;
      break;
    case "lys":
      lines = parseLys(body);
      break;
  }
  const parsed = sanitizeLyricTimestamps(lines.map(mapLyric));
  if (format === "qrc") {
    return applyDuetSections(
      attachQrcAnnotations(parsed, {
        translations: parsedLines(bundle.translation, "lrc"),
        romans: parsedLines(bundle.roman, "qrc"),
        kana: extractKanaTag(body),
      }),
    );
  }
  if (
    (format === "lrc" || format === "yrc") &&
    bundle.translation.trim()
  ) {
    return applyDuetSections(
      attachQrcAnnotations(parsed, {
        translations: parsedLines(bundle.translation, "lrc"),
        romans: [],
        kana: "",
      }),
    );
  }
  return applyDuetSections(parsed);
}

const DUET_SPEAKER_NAME = "男声|女声|合唱|男|女|合|方|徐";
const DUET_SPEAKER = new RegExp(`^(?:${DUET_SPEAKER_NAME})$`);
const DUET_SPEAKER_EXACT = new RegExp(`^(${DUET_SPEAKER_NAME})[：:]$`);
const DUET_SPEAKER_GLUED = new RegExp(`^(${DUET_SPEAKER_NAME})[：:](.+)$`);
/** 单独成行的「李：」「周：」「品：」等角色标记，不含「词：李宗盛」这类正文 */
const ROLE_ONLY_LINE = /^[\u4e00-\u9fffA-Za-z]{1,3}[：:]$/;

function isBlankWord(word: string): boolean {
  return word.trim().length === 0;
}

function isColonWord(word: string): boolean {
  return /^[：:]+$/.test(word.trim());
}

function joinedWordText(words: LyricLine["words"]): string {
  return words
    .map((word) => word.word)
    .join("")
    .replace(/\s/g, "");
}

function isRoleOnlyLine(words: LyricLine["words"]): boolean {
  return ROLE_ONLY_LINE.test(joinedWordText(words));
}

function roleOnlySpeaker(words: LyricLine["words"]): string | undefined {
  const match = joinedWordText(words).match(/^([\u4e00-\u9fffA-Za-z]{1,3})[：:]$/);
  return match?.[1];
}

function normalizeSpeaker(label: string): string {
  if (label === "男声") return "男";
  if (label === "女声") return "女";
  if (label === "合唱") return "合";
  return label;
}

function isChorusSpeaker(label: string): boolean {
  return label === "合" || label === "合唱";
}

/**
 * 去掉行首角色标记。QQ QRC 常把「男：呼」粘成一个 timed 词，需从该词里剥前缀。
 */
function stripSpeakerPrefix(words: LyricLine["words"]): {
  words: LyricLine["words"];
  speaker?: string;
} {
  let index = 0;
  while (index < words.length && isBlankWord(words[index]?.word ?? "")) {
    index += 1;
  }
  const first = words[index];
  if (!first) {
    return { words };
  }
  const token = first.word.trim();

  const exact = token.match(DUET_SPEAKER_EXACT);
  if (exact) {
    return { words: words.slice(index + 1), speaker: exact[1] };
  }

  const glued = token.match(DUET_SPEAKER_GLUED);
  if (glued) {
    return {
      words: [{ ...first, word: glued[2]! }, ...words.slice(index + 1)],
      speaker: glued[1],
    };
  }

  if (!DUET_SPEAKER.test(token)) {
    return { words };
  }
  let colon = index + 1;
  while (colon < words.length && isBlankWord(words[colon]?.word ?? "")) {
    colon += 1;
  }
  if (colon < words.length && isColonWord(words[colon]?.word ?? "")) {
    return { words: words.slice(colon + 1), speaker: token };
  }
  return { words };
}

type PreparedDuetLine = {
  line: LyricLine;
  words: LyricLine["words"];
  section: number;
};

/**
 * 对唱行首的「方：」「徐：」「男：」「女：」「合：」以及单独的「李：」等角色行只用来分段。
 * 去掉标记后，仅当非合唱角色恰好两人时左右交替；三人或以上保持原排布。
 */
export function applyDuetSections(lines: readonly LyricLine[]): LyricLine[] {
  let section = 0;
  const speakers = new Set<string>();
  const prepared: PreparedDuetLine[] = [];

  for (const line of lines) {
    if (isRoleOnlyLine(line.words)) {
      const label = roleOnlySpeaker(line.words);
      if (label) {
        speakers.add(normalizeSpeaker(label));
      }
      section += 1;
      continue;
    }
    const stripped = stripSpeakerPrefix(line.words);
    const words = stripped.words;
    if (stripped.speaker) {
      speakers.add(normalizeSpeaker(stripped.speaker));
      section += 1;
    }
    const visible = words.some((word) => !isBlankWord(word.word));
    if (!visible) {
      continue;
    }
    prepared.push({ line, words, section });
  }

  const pairedSpeakers = [...speakers].filter((label) => !isChorusSpeaker(label));
  const useSideLayout = pairedSpeakers.length === 2;

  return prepared.map(({ line, words, section: lineSection }) => {
    const first = words[0];
    const last = words[words.length - 1];
    return {
      ...line,
      words,
      startTime: first?.startTime ?? line.startTime,
      endTime: last?.endTime ?? line.endTime,
      isDuet: useSideLayout
        ? lineSection === 0
          ? line.isDuet
          : lineSection % 2 === 0
        : false,
    };
  });
}

export function shiftLyricLines(
  lines: readonly LyricLine[],
  offsetMs: number,
): LyricLine[] {
  if (!offsetMs) {
    return sanitizeLyricTimestamps(lines);
  }
  return sanitizeLyricTimestamps(
    lines.map((line) => ({
      ...line,
      startTime: shiftTime(line.startTime, offsetMs),
      endTime: shiftTime(line.endTime, offsetMs),
      words: line.words.map((word) => ({
        ...word,
        startTime: shiftTime(word.startTime, offsetMs),
        endTime: shiftTime(word.endTime, offsetMs),
        ruby: word.ruby?.map((ruby) => ({
          ...ruby,
          startTime: shiftTime(ruby.startTime, offsetMs),
          endTime: shiftTime(ruby.endTime, offsetMs),
        })),
      })),
    })),
  );
}

export function sanitizeLyricTimestamps(
  lines: readonly LyricLine[],
): LyricLine[] {
  return lines.flatMap((line) => {
    const words = line.words
      .map((word) => ({
        ...word,
        startTime: clampNonNegativeTime(word.startTime),
        endTime: clampNonNegativeTime(word.endTime),
        ruby: word.ruby
          ?.map((ruby) => ({
            ...ruby,
            startTime: clampNonNegativeTime(ruby.startTime),
            endTime: clampNonNegativeTime(ruby.endTime),
          }))
          .filter((ruby) => !endedAtOrBeforeZero(ruby.endTime)),
      }))
      .filter((word) => !endedAtOrBeforeZero(word.endTime));
    const startTime = clampNonNegativeTime(line.startTime);
    const endTime = clampNonNegativeTime(line.endTime);
    if (endedAtOrBeforeZero(endTime)) {
      return [];
    }
    if (Number.isFinite(endTime) && startTime > endTime) {
      return [];
    }
    return [{ ...line, startTime, endTime, words }];
  });
}

function clampNonNegativeTime(value: number): number {
  if (!Number.isFinite(value)) {
    return value;
  }
  return Math.max(0, value);
}

function endedAtOrBeforeZero(endTime: number): boolean {
  return Number.isFinite(endTime) && endTime <= 0;
}

function shiftTime(value: number, offsetMs: number): number {
  if (!Number.isFinite(value)) {
    return value;
  }
  return value + offsetMs;
}

export async function loadLyricLines(
  lyricsFileUrl: string,
  abortSignal?: AbortSignal,
): Promise<LyricLine[]> {
  const response = await fetch(lyricsFileUrl, { signal: abortSignal });
  if (!response.ok) {
    throw new Error(
      `无法读取歌词文件: ${lyricsFileUrl} (${response.status})`,
    );
  }
  const raw = await response.text();
  return parseLyricText(raw, detectLyricFormat(lyricsFileUrl));
}
