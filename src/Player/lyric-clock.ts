/** 一次前进超过这个间隔才当成跳转。逐帧时钟（约 16–42ms）必须留在下面。 */
export const LYRIC_SEEK_GAP_MS = 200;

/**
 * Remotion 每帧都会推一次播放进度。
 * 只有倒退或跨过多个帧才是跳转；逐帧前进要留给间奏三点沿歌曲时间演出。
 */
export function isLyricTimeSeek(previousMs: number, nextMs: number): boolean {
  if (nextMs < previousMs) {
    return true;
  }
  return nextMs - previousMs > LYRIC_SEEK_GAP_MS;
}

/**
 * 弹簧滚动跟着歌曲时间走才和成片对齐。
 * 预览是实时播放，墙上的动画循环已经和歌曲对齐，这里返回 0。
 * 导出每一帧的墙上时间远长于这一帧的歌曲时间，截图前弹簧会落到终点，滚动变成硬切。
 * 这时返回本帧的歌曲间隔，让播放器在截图前停在这一帧该有的位置。
 * 跳转不是逐帧过渡，返回 0，避免把整段间隔灌进弹簧。
 */
export function lyricSpringStepMs(
  rendering: boolean,
  previousMs: number,
  nextMs: number,
): number {
  if (!rendering || isLyricTimeSeek(previousMs, nextMs)) {
    return 0;
  }
  return nextMs - previousMs;
}
