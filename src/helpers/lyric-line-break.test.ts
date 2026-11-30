import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calcBalancedBreaks,
  type LineBreakChild,
} from "./lyric-line-break";

function atoms(
  text: string,
  cjkWidth = 40,
  spaceWidth = 20,
): LineBreakChild[] {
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
    assert.ok(
      chars > 3 || breaks.length === 0,
      `段 [${from},${to}) 字数 ${chars} 过短`,
    );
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
