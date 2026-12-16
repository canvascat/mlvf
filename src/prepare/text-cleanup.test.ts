import assert from "node:assert/strict";
import { test } from "node:test";
import {
  kanaTagIsCorrupt,
  prepareDisplayText,
  repairLegacyChinese,
  sanitizeLyric,
  textIsJapanese,
} from "./text-cleanup";

test("Latin-1 读出的 GBK 还原成汉字", () => {
  const mojibake = String.fromCharCode(0xd6, 0xdc, 0xbd, 0xdc, 0xc2, 0xd7);
  assert.equal(repairLegacyChinese(mojibake), "周杰伦");
  assert.equal(repairLegacyChinese("周杰伦"), "周杰伦");
  assert.equal(repairLegacyChinese("Jay Chou"), "Jay Chou");
});

test("没有假名的繁体转成简体，日文歌词保持原文", () => {
  assert.equal(prepareDisplayText("織田哲郎"), "织田哲郎");
  assert.equal(prepareDisplayText("這是繁體歌詞"), "这是繁体歌词");
  assert.equal(prepareDisplayText("心疼妳的过去"), "心疼你的过去");
  assert.equal(prepareDisplayText("負けないで"), "負けないで");
  assert.equal(
    prepareDisplayText("ZARD BEST The Single Collection ～軌跡～"),
    "ZARD BEST The Single Collection ～轨迹～",
  );
});

test("日文歌即使标题没有假名也不转简体", () => {
  assert.equal(prepareDisplayText("奇跡", { japanese: true }), "奇跡");
  assert.equal(prepareDisplayText("手嶌葵", { japanese: true }), "手嶌葵");
  assert.equal(
    textIsJapanese(["03. 奇跡.flac", "01. 風につつまれて.flac"]),
    true,
  );
  assert.equal(textIsJapanese(["奇迹", "手嶌葵", "Aoi Works"]), false);
});

test("日文歌词正文保持原文，中文翻译仍转简体", () => {
  const cleaned = sanitizeLyric(
    "[ti:奇跡]\n[0,1000]負けないで\n[rmv-translation]\n[ti:這首歌]\n[00:00.00]奇跡便會降臨",
    { japanese: true },
  );
  assert.equal(
    cleaned,
    "[ti:奇跡]\n[0,1000]負けないで\n[rmv-translation]\n[ti:这首歌]\n[00:00.00]奇迹便会降临",
  );
});

test("连续空注音单位是合法假名，整行保留", () => {
  assert.equal(kanaTagIsCorrupt("[kana:1ま11111し1さか]"), false);
  assert.equal(kanaTagIsCorrupt("[kana:1ゆ1おも1し(3248,89)ょ]"), false);
  assert.equal(kanaTagIsCorrupt("[kana:1だ1111う1た1だ1じ1ぶん]"), false);
  const cleaned = sanitizeLyric(
    "[kana:1ま11111し1さか]\n[0,1000]負けないで\n[ti:這首歌]",
  );
  assert.equal(
    cleaned,
    "[kana:1ま11111し1さか]\n[0,1000]負けないで\n[ti:这首歌]",
  );
});
