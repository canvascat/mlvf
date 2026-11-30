# 歌词换行：优先不换行，断句处再折

日期：2026-11-30  
状态：待实现  
来源：AMLL 播放页中文歌词出现「崎 / 岖」类孤字换行；要求优先整行，放不下才从断句处折，≤3 字的行段算太短。

## 目标

右侧 `LyricPlayer` 歌词行：

1. **能放下就不换行**（总宽 ≤ 容器时不插 `<br>`）。
2. **放不下才换行**，且断点优先在断句处（空格、中英文标点）。
3. 换行后任一段（含末行）**≤3 个字**视为过短，算法应避开。
4. 验收例：「恩恩和怨怨 悲欢离合 走的好崎岖」应在「悲欢离合」后的空格断，或整行不折；不得单独留下「岖」或仅「崎岖」一行。

## 非目标

- 不改 `src/Player/Lyrics.tsx` 业务挂载逻辑，不靠 CSS `word-break` 硬拧。
- 不改海报格子歌词 `src/Playlist/lattice/lyrics.ts`（另一套 wrap）。
- 不改歌词文件本身（备料 qrc/yrc 内容不动）。
- 不升级 AMLL 大版本；本次用补丁固定 0.7.0 行为。

## 现状

换行在 `@applemusic-like-lyrics/core@0.7.0` 的 `calcBalancedBreaks`（`lyric-line-break.ts` → 打进 `dist/amll-core.mjs`）：

- CJK 先被拆成单字 atom，再 DP 平衡行宽。
- 行末空隙 `(containerWidth - w)²` 主导；空格/标点有奖励，CJK 词界惩罚偏轻。
- **没有**末行最短字数 / 孤儿惩罚，故会出现「走的好崎|岖」。

本仓库入口仍是 `src/Player/Lyrics.tsx` → `LyricPlayer` → `LineBalancer.balanceLineBreaks` → `calcBalancedBreaks`。

## 方案

对 `@applemusic-like-lyrics/core` 打 **`patch-package`**（或等价 postinstall 补丁），只改 `calcBalancedBreaks` 的代价函数，测宽与 `<br>` 应用路径不变。

### 断行策略（代价）

| 规则 | 行为 |
|------|------|
| 总宽 ≤ 容器 | 返回空断点列表（保持现状） |
| 断在空格 / 标点后 | 保持或略提高现有奖励，作为首选断点 |
| 断在非断句的 CJK 字间 | **大幅提高惩罚**，仅当某一不可断短语本身超宽时才可选用 |
| 断点后下一段字数 ≤3 | **追加重罚**（阈值 3），迫使断点挪到更早的断句，或取消该断使两段合并（若合并后仍 ≤ 容器） |
| 单短语仍超宽 | 走现有 overflow 路径，允许硬断/溢出，避免无解 |

「字数」按该段子节点文本去掉纯空白后的字符数计（与 CJK 单字 atom 一致）；英文词按 segment 文本长度，同一阈值 3。

### 落地文件

- 修改：`node_modules/@applemusic-like-lyrics/core/dist/amll-core.mjs`（及如需同步的 `.cjs`）
- 生成：`patches/@applemusic-like-lyrics+core+0.7.0.patch`
- `package.json`：确保有 `patch-package` 与 `postinstall` 应用补丁
- 可选：小测脚本或单元测，用固定 `children` 宽与容器宽断言断点索引（不依赖浏览器量字）

### 不采用

- 仅在 `applyBreaks` 后做并行后处理：易与「尽量填满」打架。
- 导出前改歌词文本插换行：与播放器内部再平衡冲突。

## 验收

1. 总宽未超：无 `<br>`。
2. 「…悲欢离合 走的好崎岖」超宽时：断在「合」后空格（或等价断句），末段「走的好崎岖」>3 字；不得「崎\\|岖」。
3. 连续短语无空格且整段略超宽：宁肯溢出或整段硬策略，也不落 ≤3 字孤行（除非单字/双字短语本身就是整段内容）。
4. Studio 预览《难以抗拒》对应行目视通过。

## 风险

- AMLL 小版本升级可能冲掉补丁，需重打 patch。
- 过强「只在断句断」时，无空格的长句可能更易溢出；溢出路经必须保留。
