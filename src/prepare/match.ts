import {
  hasWordLevelTiming,
  lyricFormatRank,
  lyricSelectionRank,
} from "./lyric-quality";
import { toSimplified } from "./traditional-to-simplified";
import type { LyricCandidate, ProviderLyric, TrackQuery } from "./types";

const LYRIC_FORMAT_PREFERENCES = ["krc", "ttml", "yrc", "qrc", "lys", "lrc"] as const;

export type LyricFormatPreference = (typeof LYRIC_FORMAT_PREFERENCES)[number];

export function parseLyricFormatPreference(value: string): LyricFormatPreference {
  const normalized = value.trim().toLowerCase();
  if ((LYRIC_FORMAT_PREFERENCES as readonly string[]).includes(normalized)) {
    return normalized as LyricFormatPreference;
  }
  throw new Error(`不支持的歌词格式: ${value}`);
}

export function lyricMatchesPreference(
  hit: ProviderLyric,
  preference: LyricFormatPreference,
): boolean {
  if (preference === "krc") {
    return hit.source === "kugou" && hit.format === "yrc";
  }
  return hit.format === preference;
}

const NAME_CONTAIN_MIN_RATIO = 0.34;
const DURATION_CLOSE_MS = 5000;
const DURATION_FAR_MS = 20000;

/** 当前运行时的 NFKC 不会把 U+FA11「﨑」收成「崎」。 */
const COMPAT_IDEOGRAPHS: Record<string, string> = {
  "\uFA11": "\u5D0E",
};

export function normalize(text: string | undefined | null): string {
  if (!text) {
    return "";
  }
  const folded = text.normalize("NFKC").replace(/[\uFA11]/g, (char) => {
    return COMPAT_IDEOGRAPHS[char] ?? char;
  });
  return folded
    .toLowerCase()
    .replace(/[、&;，,/|()·・\s\-_'"`~!?？！.。]+/g, "");
}

/** 去掉括号里的译名、版本和合作者，再拿来对歌名。 */
function nameCore(text: string | undefined | null): string {
  let value = text ?? "";
  for (let i = 0; i < 4; i += 1) {
    const next = value.replace(/\s*[(（][^()（）]*[)）]\s*/g, " ");
    if (next === value) {
      break;
    }
    value = next;
  }
  return normalize(value);
}

const NAME_PAREN_SKIP = new Set([
  "日文",
  "live",
  "remix",
  "instrumental",
  "inst",
  "karaoke",
]);

/** 括号内外的歌名片段；「中文 (日文)」才能对上「日文原题 (中文译名)」。 */
function nameTokens(text: string | undefined | null): string[] {
  const raw = text ?? "";
  const tokens = new Set<string>();
  const core = nameCore(raw);
  if (core) {
    tokens.add(core);
  }
  for (const match of raw.matchAll(/[(（]([^()（）]+)[)）]/g)) {
    const part = normalize(match[1]);
    if (!part || NAME_PAREN_SKIP.has(part) || part.startsWith("livein")) {
      continue;
    }
    tokens.add(part);
  }
  const full = normalize(raw);
  if (full) {
    tokens.add(full);
  }
  return [...tokens];
}

function editDistance(left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  if (!left.length) {
    return right.length;
  }
  if (!right.length) {
    return left.length;
  }
  const prev = Array.from({ length: right.length + 1 }, (_, i) => i);
  const curr = new Array<number>(right.length + 1);
  for (let i = 1; i <= left.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
    }
    for (let j = 0; j <= right.length; j += 1) {
      prev[j] = curr[j]!;
    }
  }
  return prev[right.length]!;
}

/** 两段歌名是否够像：全等、互相包含，或短串编辑距离很小。 */
function nameTokensRelate(left: string, right: string): boolean {
  if (!left || !right) {
    return false;
  }
  if (left === right) {
    return true;
  }
  if (bothContains(left, right)) {
    const longer = Math.max(left.length, right.length);
    const shorter = Math.min(left.length, right.length);
    return shorter / longer >= NAME_CONTAIN_MIN_RATIO;
  }
  const longer = Math.max(left.length, right.length);
  if (longer < 4 || Math.abs(left.length - right.length) > 2) {
    return false;
  }
  // 「任时光在身旁流逝」对「任时光从身边流逝」这类译名差一两字
  return editDistance(left, right) <= 2;
}

function titlesRelate(
  trackTitle: string,
  candidateTitle: string,
): { exact: boolean; soft: boolean } {
  const trackName = normalize(trackTitle);
  const candName = normalize(candidateTitle);
  const trackCore = nameCore(trackTitle);
  const candCore = nameCore(candidateTitle);
  const trackSimple = normalize(toSimplified(trackTitle));
  const candSimple = normalize(toSimplified(candidateTitle));
  const exact =
    (candName.length > 0 && candName === trackName) ||
    (candCore.length > 0 && candCore === trackCore) ||
    (trackSimple.length > 0 && trackSimple === candSimple);
  if (exact) {
    return { exact: true, soft: true };
  }
  const trackTokens = nameTokens(trackTitle);
  const candTokens = nameTokens(candidateTitle);
  for (const left of trackTokens) {
    for (const right of candTokens) {
      if (nameTokensRelate(left, right)) {
        return { exact: false, soft: true };
      }
    }
  }
  return { exact: false, soft: false };
}

/** 本地专辑名和在线专辑名是否同一张。波浪号和空格不算差别。 */
export function albumNamesMatch(
  left: string | undefined | null,
  right: string | undefined | null,
): boolean {
  const album = (value: string | undefined | null) =>
    normalize(value).replace(/[～〜]/g, "");
  const a = album(left);
  const b = album(right);
  return Boolean(a) && a === b;
}

export function buildSearchKeyword(query: TrackQuery): string {
  return [query.album, query.title, query.artist]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" ");
}

function bothContains(left: string, right: string): boolean {
  return (
    left.length > 0 &&
    right.length > 0 &&
    (left.includes(right) || right.includes(left))
  );
}

function splitArtists(text: string | undefined | null): string[] {
  return (text ?? "")
    .split(/[、&;，,/|·・]+/g)
    .map(normalize)
    .filter(Boolean);
}

function queryArtists(query: TrackQuery): string[] {
  return splitArtists(query.artist);
}

function artistMatches(
  candidateArtist: string | undefined | null,
  trackArtists: readonly string[],
): { exact: boolean; contains: boolean } {
  if (trackArtists.length === 0) {
    return { exact: false, contains: false };
  }
  const candFull = normalize(candidateArtist);
  const candParts = splitArtists(candidateArtist);
  if (!candFull) {
    return { exact: false, contains: false };
  }
  const exact = trackArtists.some(
    (artist) => candFull === artist || candParts.some((part) => part === artist),
  );
  if (exact) {
    return { exact: true, contains: false };
  }
  const contains = trackArtists.some(
    (artist) =>
      artist.length >= 2 &&
      (bothContains(candFull, artist) ||
        candParts.some((part) => bothContains(part, artist))),
  );
  return { exact: false, contains };
}

function durationClose(
  leftMs?: number,
  rightMs?: number,
  tolMs = DURATION_CLOSE_MS,
): boolean {
  if (!leftMs || !rightMs) {
    return false;
  }
  return Math.abs(leftMs - rightMs) <= tolMs;
}

function durationFar(
  leftMs?: number,
  rightMs?: number,
  tolMs = DURATION_FAR_MS,
): boolean {
  if (!leftMs || !rightMs) {
    return false;
  }
  return Math.abs(leftMs - rightMs) > tolMs;
}

/**
 * 硬性条件不满足返回 -1；否则分数越高越优先。
 */
export function scoreCandidate(
  candidate: LyricCandidate,
  query: TrackQuery,
): number {
  const trackArtists = queryArtists(query);
  const trackAlbum = normalize(query.album);
  const trackDuration = query.durationMs;
  const candAlbum = normalize(candidate.album);

  const name = titlesRelate(query.title, candidate.name);
  if (!name.soft) {
    return -1;
  }
  const nameExact = name.exact;

  if (durationFar(candidate.duration, trackDuration)) {
    return -1;
  }

  const artist = artistMatches(candidate.artist, trackArtists);
  if (trackArtists.length > 0 && !artist.exact && !artist.contains) {
    return -1;
  }
  if (
    !nameExact &&
    !artist.exact &&
    !artist.contains &&
    !durationClose(candidate.duration, trackDuration)
  ) {
    return -1;
  }

  let score = nameExact ? 10 : 4;
  if (artist.exact) {
    score += 5;
  } else if (artist.contains) {
    score += 2;
  }
  if (trackAlbum && candAlbum) {
    if (candAlbum === trackAlbum) {
      score += 8;
    } else if (
      bothContains(candAlbum, trackAlbum) &&
      Math.min(candAlbum.length, trackAlbum.length) >= 4
    ) {
      // 「传奇的诞生」对上「邓丽君-传奇的诞生」这类包含关系
      score += 5;
    }
  }
  if (durationClose(candidate.duration, trackDuration)) {
    score += 3;
  }
  return score;
}

export function pickBestCandidate(
  candidates: readonly LyricCandidate[],
  query: TrackQuery,
): LyricCandidate | null {
  let best: LyricCandidate | null = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    const score = scoreCandidate(candidate, query);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

export function durationDeltaMs(
  candidate: LyricCandidate,
  query: TrackQuery,
): number | undefined {
  if (!candidate.duration || !query.durationMs) {
    return undefined;
  }
  return Math.abs(candidate.duration - query.durationMs);
}

export function needsLyricAlign(
  candidate: LyricCandidate | undefined,
  query: TrackQuery,
): boolean {
  const delta = candidate ? durationDeltaMs(candidate, query) : undefined;
  return delta === undefined || delta > DURATION_CLOSE_MS;
}

const DURATION_SIMILAR_MS = 2000;

export function shouldSearchLyrics(
  embedded?: { format: ProviderLyric["format"] },
): boolean {
  return embedded?.format !== "ttml";
}

function queryForLyricScore(
  hit: ProviderLyric,
  query: TrackQuery,
): TrackQuery {
  if (hit.source === "apple-ttml") {
    return { ...query, durationMs: undefined };
  }
  return query;
}

/** 逐字稿：格式档位高于 LRC，且内容带字级时间。 */
export function isWordLevelLyric(hit: ProviderLyric): boolean {
  if (lyricSelectionRank(hit) <= lyricFormatRank("lrc")) {
    return false;
  }
  return hasWordLevelTiming(hit.content, hit.format);
}

function shouldReplaceLyricPick(
  hit: ProviderLyric,
  best: ProviderLyric,
  hitDelta: number,
  bestDelta: number,
  hitRank: number,
  bestRank: number,
  hitScore: number,
  bestScore: number,
): boolean {
  const hitWord = isWordLevelLyric(hit);
  const bestWord = isWordLevelLyric(best);
  if (hitWord && !bestWord) {
    return true;
  }
  if (!hitWord && bestWord) {
    return false;
  }
  const closer = hitDelta < bestDelta - DURATION_SIMILAR_MS;
  const farther = hitDelta > bestDelta + DURATION_SIMILAR_MS;
  if (closer) {
    return true;
  }
  if (farther) {
    return false;
  }
  if (hitRank === bestRank && hitDelta < bestDelta) {
    return true;
  }
  if (hitRank === bestRank && hitDelta > bestDelta) {
    return false;
  }
  if (hitRank > bestRank) {
    return true;
  }
  if (hitRank < bestRank) {
    return false;
  }
  return hitScore > bestScore;
}

function selectAmongEligible(
  hits: readonly ProviderLyric[],
  query: TrackQuery,
): ProviderLyric | null {
  let best: ProviderLyric | null = null;
  let bestDelta = Number.POSITIVE_INFINITY;
  let bestRank = -1;
  let bestScore = -1;

  for (const hit of hits) {
    const score = scoreCandidate(
      hit.candidate,
      queryForLyricScore(hit, query),
    );
    if (score < 0) {
      continue;
    }
    const delta =
      durationDeltaMs(hit.candidate, query) ?? Number.POSITIVE_INFINITY;
    const rank = lyricSelectionRank(hit);
    if (
      !best ||
      shouldReplaceLyricPick(
        hit,
        best,
        delta,
        bestDelta,
        rank,
        bestRank,
        score,
        bestScore,
      )
    ) {
      best = hit;
      bestDelta = delta;
      bestRank = rank;
      bestScore = score;
    }
  }
  return best;
}

function durationIsGuaranteed(
  hit: ProviderLyric,
  query: TrackQuery,
): boolean {
  const delta = durationDeltaMs(hit.candidate, query);
  return delta === undefined || delta <= DURATION_CLOSE_MS;
}

function selectLyric(
  hits: readonly ProviderLyric[],
  query: TrackQuery,
  requireCloseDuration = true,
): ProviderLyric | null {
  const eligible = hits.filter(
    (hit) =>
      scoreCandidate(hit.candidate, queryForLyricScore(hit, query)) >= 0,
  );
  const wordEligible = eligible.filter((hit) => {
    if (!isWordLevelLyric(hit)) {
      return false;
    }
    return requireCloseDuration
      ? durationIsGuaranteed(hit, query)
      : true;
  });
  const word = selectAmongEligible(wordEligible, query);
  if (word) {
    return word;
  }
  const line = eligible.filter((hit) => !isWordLevelLyric(hit));
  return selectAmongEligible(line, query);
}

export function pickBestLyric(
  hits: readonly ProviderLyric[],
  query: TrackQuery,
  preference?: LyricFormatPreference,
): ProviderLyric | null {
  if (!preference) {
    return selectLyric(hits, query, true);
  }
  const preferred = hits.filter((hit) =>
    lyricMatchesPreference(hit, preference),
  );
  return (
    selectLyric(preferred, query, false) ??
    selectLyric(hits, query, true)
  );
}
