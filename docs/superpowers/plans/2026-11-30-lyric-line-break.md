# Lyric Line Break Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** AMLL 歌词换行优先整行不折；超宽时从空格/标点断句处折，并避免 ≤3 字的短行段。

**Architecture:** 在仓库内实现可单测的纯函数 `calcBalancedBreaks`（对齐 AMLL 0.7.0 的 DP，按 spec 改代价）。用 `patch-package` 把同等逻辑打进 `@applemusic-like-lyrics/core@0.7.0` 的 `calcBalancedBreaks`，运行时仍走 `LyricPlayer`，不改 `Lyrics.tsx`。

**Tech Stack:** TypeScript、`node:test`、`node --import ./scripts/register-ts.mjs --test`、`patch-package`、`@applemusic-like-lyrics/core@0.7.0`。

## Global Constraints

- 规格：`docs/superpowers/specs/2026-11-30-lyric-line-break-design.md`
- 总宽 ≤ 容器：不断行。
- 必须换行：断点优先空格/标点；非断句 CJK 硬断重罚。
- 任一段（含末行）可见字数 ≤3 且不是整行唯一一段：重罚。
- 不改备料歌词文件，不改 `src/Playlist/lattice/lyrics.ts`。
- 固定依赖 `@applemusic-like-lyrics/core@0.7.0`；用 patch，不升主版本。
- 提交说明用 `:<gitmoji>: <type>: <简体中文>`；**仅在用户明确要求时 commit**。

## File Structure

- Create: `src/helpers/lyric-line-break.ts` — 纯函数断行（测试与文档化的算法源）
- Create: `src/helpers/lyric-line-break.test.ts` — 断行用例
- Modify: `node_modules/@applemusic-like-lyrics/core/dist/amll-core.mjs` — 同逻辑打进运行时
- Modify: `node_modules/@applemusic-like-lyrics/core/dist/amll-core.cjs` — 与 mjs 同步
- Create: `patches/@applemusic-like-lyrics+core+0.7.0.patch`
- Modify: `package.json` — 加 `patch-package` 与 `postinstall`

---

### Task 1: 可测的 `calcBalancedBreaks`

**Files:**
- Create: `src/helpers/lyric-line-break.ts`
- Test: `src/helpers/lyric-line-break.test.ts`

**Interfaces:**
- Consumes: 无
- Produces:
  - `export type LineBreakChild = { text: string; width: number; isSpace: boolean }`
  - `export function calcBalancedBreaks(children: readonly LineBreakChild[], containerWidth: number, fullText: string, segmenter?: Intl.Segmenter): number[]`
  - 返回值：需在其**前面**插 `<br>` 的子节点索引，升序（与 AMLL 一致）

算法要点（相对上游）：

```ts
const OVERFLOW_PENALTY_MULTIPLIER = 1e3;
const CJK_BREAK_PENALTY_RATIO = 1.2;      // 原 0.15，非断句硬断重罚
const NORMAL_BREAK_PENALTY_RATIO = 1.5;   // 原 0.5
const SPACE_BREAK_REWARD_RATIO = 0.5;     // 原 0.4
const PUNCTUATION_BREAK_REWARD_RATIO = 0.7; // 原 0.6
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
```

在 DP 算每段 `[i, j)` 的 `lineCost` 之后追加：

```ts
const chars = visibleCharCount(children, i, j);
if (chars <= ORPHAN_MAX_CHARS && !(i === 0 && j === n)) {
  lineCost += (containerWidth * ORPHAN_PENALTY_RATIO) ** 2;
}
```

其余结构（`prefixWidth`、`cjkBoundaries`、`nextBreak` 回溯）对齐上游 `calcBalancedBreaks`。`segmenter` 缺省时用 `new Intl.Segmenter(undefined, { granularity: "word" })`。

- [x] **Step 1: Write the failing test**

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calcBalancedBreaks,
  type LineBreakChild,
} from "./lyric-line-break";

function atoms(text: string, cjkWidth = 40, spaceWidth = 20): LineBreakChild[] {
  return [...text].map((ch) => ({
    text: ch,
    width: /\s/.test(ch) ? spaceWidth : cjkWidth,
    isSpace: /\s/.test(ch),
  }));
}

test("总宽未超则不断行", () => {
  const children = atoms("走的好崎岖");
  assert.deepEqual(calcBalancedBreaks(children, 400, "走的好崎岖"), []);
});

test("超宽时从空格断句，不在崎岖中间断出孤字", () => {
  const text = "恩恩和怨怨 悲欢离合 走的好崎岖";
  const children = atoms(text);
  const total = children.reduce((s, c) => s + c.width, 0);
  const containerWidth = total - 30;
  const breaks = calcBalancedBreaks(children, containerWidth, text);
  assert.ok(breaks.length >= 1);
  for (const b of breaks) {
    assert.equal(children[b - 1]?.isSpace, true, `断点 ${b} 前应是空格`);
  }
  const idxs = [0, ...breaks, children.length];
  for (let k = 0; k < idxs.length - 1; k++) {
    const from = idxs[k]!;
    const to = idxs[k + 1]!;
    const chars = children
      .slice(from, to)
      .map((c) => c.text)
      .join("")
      .replace(/\s/g, "").length;
    assert.ok(chars > 3 || breaks.length === 0, `段 [${from},${to}) 字数 ${chars} 过短`);
  }
});

test("标点处可断，末段不超过 3 字不算合法目标", () => {
  const text = "不愿意从此朝朝暮暮，风风雨雨走崎岖";
  const children = atoms(text);
  const total = children.reduce((s, c) => s + c.width, 0);
  const breaks = calcBalancedBreaks(children, total - 80, text);
  assert.ok(breaks.length >= 1);
  assert.equal(children[breaks[0]! - 1]?.text, "，");
});
```

- [x] **Step 2: Run test to verify it fails**

Run: `node --import ./scripts/register-ts.mjs --test src/helpers/lyric-line-break.test.ts`  
Expected: FAIL，找不到 `./lyric-line-break`

- [x] **Step 3: Write minimal implementation**

在 `src/helpers/lyric-line-break.ts` 实现完整 `calcBalancedBreaks`（含上方常量、孤儿惩罚、加重的非断句惩罚）。可先从 `node_modules/@applemusic-like-lyrics/core/dist/amll-core.mjs` 约 6983–7037 行抄结构再改代价。

- [x] **Step 4: Run test to verify it passes**

Run: `node --import ./scripts/register-ts.mjs --test src/helpers/lyric-line-break.test.ts`  
Expected: PASS（3 tests）

- [x] **Step 5: Commit（仅用户要求时）**

```bash
git add src/helpers/lyric-line-break.ts src/helpers/lyric-line-break.test.ts
git commit -m "$(cat <<'EOF'
✨ feat(lyrics): 可测的断句优先歌词换行算法

EOF
)"
```

---

### Task 2: patch AMLL core 并接入 postinstall

**Files:**
- Modify: `node_modules/@applemusic-like-lyrics/core/dist/amll-core.mjs`（`calcBalancedBreaks` 及前置常量）
- Modify: `node_modules/@applemusic-like-lyrics/core/dist/amll-core.cjs`（同等改动）
- Create: `patches/@applemusic-like-lyrics+core+0.7.0.patch`
- Modify: `package.json`

**Interfaces:**
- Consumes: Task 1 中已验证的代价常量与孤儿逻辑
- Produces: 安装依赖后自动应用的 patch；Studio/`LyricPlayer` 无需改 import

改动清单（mjs/cjs 各一份）：

1. 将 `CJK_BREAK_PENALTY_RATIO` / `NORMAL_BREAK_PENALTY_RATIO` / `SPACE_BREAK_REWARD_RATIO` / `PUNCTUATION_BREAK_REWARD_RATIO` 改为与 Task 1 相同数值。
2. 增加 `ORPHAN_MAX_CHARS = 3`、`ORPHAN_PENALTY_RATIO = 2`。
3. 在 `calcBalancedBreaks` 内，`lineCost` 赋值后、`breakPenalty` 计算前，插入与 Task 1 相同的 `visibleCharCount` 孤儿惩罚（可内联小函数或直接循环计字）。
4. 不要改 `LineBalancer` 其它方法。

- [x] **Step 1: 改 dist 并生成 patch**

```bash
nub add -D patch-package
# 编辑 amll-core.mjs 与 amll-core.cjs 中 calcBalancedBreaks
npx patch-package @applemusic-like-lyrics/core
```

`package.json` scripts 增加：

```json
"postinstall": "patch-package"
```

- [x] **Step 2: 验证 patch 可重放**

```bash
rm -rf node_modules/@applemusic-like-lyrics/core
nub install
rg -n "ORPHAN_MAX_CHARS|ORPHAN_PENALTY_RATIO" node_modules/@applemusic-like-lyrics/core/dist/amll-core.mjs
```

Expected: 能搜到常量；`patches/@applemusic-like-lyrics+core+0.7.0.patch` 存在。

- [x] **Step 3: 回归纯函数测 + 目视**

Run: `node --import ./scripts/register-ts.mjs --test src/helpers/lyric-line-break.test.ts`  
Expected: PASS

目视：

```console
nub run export -- "预处理/周华健 & Friends/周华健, 李度 - 难以抗拒.json" --preview
```

找含「走的好崎岖」的行：不应再单独「岖」；优先整行或在「悲欢离合」后空格折。

- [x] **Step 4: Commit（仅用户要求时）**

```bash
git add package.json package-lock.json patches/@applemusic-like-lyrics+core+0.7.0.patch src/helpers/lyric-line-break.ts src/helpers/lyric-line-break.test.ts
git commit -m "$(cat <<'EOF'
🩹 fix(lyrics): AMLL 换行优先断句并避免 ≤3 字孤行

EOF
)"
```

（若 lock 文件名是 `npm-shrinkwrap` / `bun.lock` / `pnpm-lock.yaml`，以仓库实际为准；本仓用 `nub`，按 `nub install` 生成的锁文件加入。）

---

## Spec coverage

| Spec 要求 | Task |
|-----------|------|
| 能放下不换行 | Task 1 测试 + 算法 early return |
| 放不下从断句处换 | Task 1/2 提高空格标点奖励、加重 CJK 硬断 |
| ≤3 字太短 | Task 1/2 `ORPHAN_*` |
| patch 0.7.0，不改 Lyrics.tsx | Task 2 |
| 验收「崎岖」例 | Task 1 测试 + Task 2 预览 |

## Placeholder scan

无 TBD /「类似 Task N」占位。

## Type consistency

`LineBreakChild`、`calcBalancedBreaks(...) => number[]` 仅在 Task 1 定义；Task 2 只改上游打包代码，不重新导出类型。
