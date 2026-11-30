export type LineBreakChild = {
  text: string;
  width: number;
  isSpace: boolean;
};

const OVERFLOW_PENALTY_MULTIPLIER = 1e3;
/** 非断句 CJK 硬断重罚（上游 0.15） */
const CJK_BREAK_PENALTY_RATIO = 1.2;
const NORMAL_BREAK_PENALTY_RATIO = 1.5;
const SPACE_BREAK_REWARD_RATIO = 0.5;
const PUNCTUATION_BREAK_REWARD_RATIO = 0.7;
const ORPHAN_MAX_CHARS = 3;
const ORPHAN_PENALTY_RATIO = 2.0;
const PUNCTUATION_REGEX = /[,;:!?，。；：！？、）】》」』’”)[\]}>~…]$/;

function isCJK(char: string): boolean {
  return /^[\p{Unified_Ideograph}\u0800-\u9FFC]+$/u.test(char);
}

function visibleCharCount(
  children: readonly LineBreakChild[],
  from: number,
  to: number,
): number {
  let n = 0;
  for (let i = from; i < to; i++) {
    n += [...children[i]!.text.replace(/\s/g, "")].length;
  }
  return n;
}

/**
 * 计算平衡断点：优先不换行；超宽时优先空格/标点；避免 ≤3 字短行段。
 * @returns 需在其前面插入 `<br>` 的子节点索引，升序
 */
export function calcBalancedBreaks(
  children: readonly LineBreakChild[],
  containerWidth: number,
  fullText: string,
  segmenter?: Intl.Segmenter,
): number[] {
  const n = children.length;
  if (n === 0 || containerWidth <= 0) return [];

  const wordSegmenter =
    segmenter ??
    (typeof Intl !== "undefined" && Intl.Segmenter
      ? new Intl.Segmenter(undefined, { granularity: "word" })
      : undefined);

  const cjkBoundaries = new Set<number>();
  if (wordSegmenter) {
    let offset = 0;
    for (const { segment, isWordLike } of wordSegmenter.segment(fullText)) {
      if (offset > 0 && isWordLike) {
        if ([...segment].some((ch) => isCJK(ch))) cjkBoundaries.add(offset);
      }
      offset += segment.length;
    }
  }

  const charOffsets = new Int32Array(n + 1);
  const prefixWidth = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    charOffsets[i + 1] = charOffsets[i]! + children[i]!.text.length;
    prefixWidth[i + 1] = prefixWidth[i]! + children[i]!.width;
  }
  if (prefixWidth[n]! <= containerWidth) return [];

  const dp = new Float64Array(n + 1).fill(Number.POSITIVE_INFINITY);
  const nextBreak = new Int32Array(n + 1).fill(-1);
  dp[n] = 0;
  const PENALTY_CJK = (containerWidth * CJK_BREAK_PENALTY_RATIO) ** 2;
  const PENALTY_NORMAL = (containerWidth * NORMAL_BREAK_PENALTY_RATIO) ** 2;

  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j <= n; j++) {
      const w = prefixWidth[j]! - prefixWidth[i]!;
      let lineCost = 0;
      if (w > containerWidth) {
        if (j === i + 1) {
          lineCost = (w - containerWidth) ** 2 * OVERFLOW_PENALTY_MULTIPLIER;
        } else {
          continue;
        }
      } else {
        lineCost = (containerWidth - w) ** 2;
      }

      const chars = visibleCharCount(children, i, j);
      if (chars <= ORPHAN_MAX_CHARS && !(i === 0 && j === n)) {
        lineCost += (containerWidth * ORPHAN_PENALTY_RATIO) ** 2;
      }

      let breakPenalty = 0;
      if (j < n) {
        const prevChild = children[j - 1]!;
        if (PUNCTUATION_REGEX.test(prevChild.text)) {
          breakPenalty = -(
            (containerWidth * PUNCTUATION_BREAK_REWARD_RATIO) **
            2
          );
        } else if (prevChild.isSpace) {
          breakPenalty = -((containerWidth * SPACE_BREAK_REWARD_RATIO) ** 2);
        } else if (cjkBoundaries.has(charOffsets[j]!)) {
          breakPenalty = PENALTY_CJK;
        } else {
          breakPenalty = PENALTY_NORMAL;
        }
      }

      const totalCost = lineCost + breakPenalty + dp[j]!;
      if (totalCost < dp[i]!) {
        dp[i] = totalCost;
        nextBreak[i] = j;
      }
    }
  }

  const breaks: number[] = [];
  let curr = 0;
  while (curr < n) {
    curr = nextBreak[curr]!;
    if (curr > 0 && curr < n) breaks.push(curr);
  }
  return breaks;
}
