import assert from "node:assert/strict";
import { test } from "node:test";
import {
  albumNamesMatch,
  buildSearchKeyword,
  parseLyricFormatPreference,
  pickBestCandidate,
  pickBestLyric,
  needsLyricAlign,
  shouldSearchLyrics,
} from "./match";
import type { LyricCandidate, ProviderLyric, TrackQuery } from "./types";

const query: TrackQuery = {
  title: "我愿意",
  artist: "王菲",
  album: "菲卖品 王菲精选",
  durationMs: 274_000,
};

function candidate(partial: Partial<LyricCandidate>): LyricCandidate {
  return {
    name: "我愿意",
    artist: "王菲",
    ...partial,
  };
}

test("兼容汉字和原字算同一个歌手", () => {
  const picked = pickBestCandidate(
    [
      candidate({
        name: "きょうの空にまるい月（feat.手嶌葵）",
        artist: "江崎文武",
        album: "Aoi WorksIII～best collection 2019-2025～",
        duration: 345_000,
      }),
    ],
    {
      title: "きょうの空にまるい月(feat.手嶌葵)",
      artist: "江﨑文武",
      album: "Aoi WorksIII～best collection 2019-2025～",
      durationMs: 346_000,
    },
  );
  assert.equal(picked?.artist, "江崎文武");
});

test("简体查询能对上同一首的日文原题", () => {
  const picked = pickBestCandidate(
    [
      candidate({
        name: "奇跡",
        artist: "手嶌葵",
        album: "Aoi WorksIII～best collection 2019-2025～",
        duration: 91_000,
      }),
    ],
    {
      title: "奇迹",
      artist: "手嶌葵",
      album: "Aoi WorksIII～best collection 2019-2025～",
      durationMs: 91_533,
    },
  );
  assert.equal(picked?.name, "奇跡");
});

const SYLLABLE_TTML =
  '<tt><body><p><span begin="0s">我</span><span begin="0.2s">愿</span><span begin="0.4s">意</span></p></body></tt>';

const WORD_QRC = `[0,3000]我(0,300)愿(300,300)意(600,300)
[3000,3000]第(3000,300)二(3300,300)句(3600,300)
[6000,3000]三(6000,300)行(6300,300)词(6600,300)`;

const WORD_YRC =
  "[1000,2000](1000,400,0)我(1400,400,0)愿(1800,800,0)意\n" +
  "[3000,2000](3000,400,0)第(3400,400,0)二(3800,800,0)句\n" +
  "[5000,2000](5000,400,0)三(5400,400,0)行(5800,800,0)词\n";

function defaultLyricContent(format: ProviderLyric["format"]): string {
  switch (format) {
    case "ttml":
      return SYLLABLE_TTML;
    case "qrc":
      return WORD_QRC;
    case "yrc":
      return WORD_YRC;
    default:
      return "[00:00.00]test";
  }
}

function hit(
  format: ProviderLyric["format"],
  partial: Partial<LyricCandidate>,
  source: ProviderLyric["source"] = "netease",
): ProviderLyric {
  return {
    source,
    format,
    content: defaultLyricContent(format),
    candidate: candidate(partial),
  };
}

test("搜索关键词带上专辑名，方便命中同专辑版本", () => {
  assert.equal(
    buildSearchKeyword({
      title: "漫步人生路",
      artist: "邓丽君",
      album: "邓丽君-传奇的诞生",
      durationMs: 223_880,
    }),
    "邓丽君-传奇的诞生 漫步人生路 邓丽君",
  );
});

test("同名同时长时优先同专辑，包含关系的专辑名也算", () => {
  const track: TrackQuery = {
    title: "漫步人生路",
    artist: "邓丽君",
    album: "邓丽君-传奇的诞生",
    durationMs: 223_880,
  };
  const chosen = pickBestCandidate(
    [
      candidate({
        name: "漫步人生路",
        artist: "邓丽君/陈洁仪",
        album: "THE POETESS 邓丽君70周年特集",
        duration: 224_000,
      }),
      candidate({
        name: "漫步人生路",
        artist: "邓丽君",
        album: "传奇的诞生",
        duration: 222_000,
      }),
    ],
    track,
  );
  assert.equal(chosen?.album, "传奇的诞生");
});

test("中文日文括号互译的歌名也能对上同专辑版本", () => {
  const track: TrackQuery = {
    title: "任时光在身旁流逝 (日文)",
    artist: "邓丽君",
    album: "邓丽君-传奇的诞生",
    durationMs: 251_000,
  };
  const chosen = pickBestCandidate(
    [
      candidate({
        name: "時の流れに身をまかせ (任时光从身边流逝)",
        artist: "邓丽君",
        album: "邓丽君-传奇的诞生",
        duration: 251_000,
      }),
    ],
    track,
  );
  assert.equal(chosen?.name, "時の流れに身をまかせ (任时光从身边流逝)");
});

test("专辑名忽略空格和波浪号", () => {
  assert.equal(
    albumNamesMatch(
      "ZARD BEST The Single Collection ～軌跡～",
      "ZARD BEST The  Single  Collection  ～軌跡～",
    ),
    true,
  );
  assert.equal(
    albumNamesMatch(
      "ZARD BEST The Single Collection ～軌跡～",
      "負けないで",
    ),
    false,
  );
  assert.equal(
    albumNamesMatch(
      "ZARD BEST The Single Collection ～軌跡～",
      "ZARD Best Request ～35th Anniversary～",
    ),
    false,
  );
});

test("跨源选词时，时长更接近的版本压过更好的歌词格式", () => {
  const chosen = pickBestLyric(
    [
      hit("yrc", { album: "随便看看", duration: 320_000 }),
      hit("lrc", { album: "菲卖品 王菲精选", duration: 274_500 }, "lrclib"),
    ],
    query,
  );
  assert.equal(chosen?.format, "lrc");
  assert.equal(chosen?.candidate.duration, 274_500);
});

test("都在可接受时长内时，逐字歌词压过更贴时长的整行歌词", () => {
  const chosen = pickBestLyric(
    [
      hit("lrc", { duration: 274_000 }, "embedded"),
      hit("yrc", { duration: 269_000 }, "kugou"),
    ],
    query,
  );
  assert.equal(chosen?.format, "yrc");
  assert.equal(chosen?.source, "kugou");
});

test("时长同样接近时，才用更好的歌词格式", () => {
  const chosen = pickBestLyric(
    [
      hit("lrc", { duration: 273_000 }, "lrclib"),
      hit("yrc", { duration: 274_200 }),
    ],
    query,
  );
  assert.equal(chosen?.format, "yrc");
});

test("括号里的译名和合作者名单不挡住同一首歌", () => {
  const remix = pickBestCandidate(
    [
      candidate({
        name: "運命のルーレット廻して (转动命运之轮)",
        artist: "ZARD",
        album: "永遠",
        duration: 319_000,
      }),
      candidate({
        name: "運命のルーレット廻して (转动命运之轮) (Re-mix Version)",
        artist: "ZARD",
        album: "ZARD BEST The Single Collection ～軌跡～",
        duration: 315_000,
      }),
    ],
    {
      title: "運命のルーレット廻して (Re-mix Version)",
      artist: "ZARD",
      album: "ZARD BEST The Single Collection ～軌跡～",
      durationMs: 314_650,
    },
  );
  assert.equal(remix?.duration, 315_000);

  const dream = pickBestCandidate(
    [
      candidate({
        name: "果てしない夢を",
        artist: "ZYYG/REV/ZARD/WANDS/長嶋茂雄",
        duration: 293_000,
      }),
    ],
    {
      title: "果てしない夢を (ZYYG,REV,ZARD & WANDS featuring 長嶋茂雄)",
      artist: "ZARD",
      album: "ZARD BEST The Single Collection ～軌跡～",
      durationMs: 287_530,
    },
  );
  assert.equal(dream?.name, "果てしない夢を");
});

test("同一源里也优先时长接近的候选", () => {
  const chosen = pickBestCandidate(
    [
      candidate({ album: "浮躁", duration: 321_000 }),
      candidate({ album: "菲卖品 王菲精选", duration: 275_000 }),
    ],
    query,
  );
  assert.equal(chosen?.duration, 275_000);
});

test("时长差超过 5 秒才需要自动偏移", () => {
  assert.equal(
    needsLyricAlign(candidate({ duration: 274_200 }), query),
    false,
  );
  assert.equal(
    needsLyricAlign(candidate({ duration: 290_000 }), query),
    true,
  );
});

test("内嵌 lrc 仍要联网找更高优先级格式", () => {
  assert.equal(shouldSearchLyrics({ format: "lrc" }), true);
  assert.equal(shouldSearchLyrics({ format: "yrc" }), true);
  assert.equal(shouldSearchLyrics(undefined), true);
});

test("指定 krc 时，酷狗逐字压过更贴时长的其它歌词", () => {
  const chosen = pickBestLyric(
    [
      hit("yrc", { duration: 274_000 }, "netease"),
      hit("ttml", { duration: 274_000 }, "amll-ttml"),
      hit("lrc", { duration: 274_000 }, "kugou"),
      hit("yrc", { duration: 260_000 }, "kugou"),
    ],
    query,
    "krc",
  );
  assert.equal(chosen?.source, "kugou");
  assert.equal(chosen?.format, "yrc");
});

test("指定 yrc 时，yrc 压过同时长的 ttml", () => {
  const chosen = pickBestLyric(
    [
      hit("ttml", { duration: 274_000 }, "amll-ttml"),
      hit("yrc", { duration: 274_000 }, "netease"),
    ],
    query,
    "yrc",
  );
  assert.equal(chosen?.format, "yrc");
  assert.equal(chosen?.source, "netease");
});

test("指定的格式一份都没有时退回默认选择", () => {
  const chosen = pickBestLyric(
    [
      hit("lrc", { duration: 274_000 }, "lrclib"),
      hit("ttml", { duration: 273_500 }, "amll-ttml"),
    ],
    query,
    "krc",
  );
  assert.equal(chosen?.format, "ttml");
});

test("歌词格式参数接受 krc，不认识的格式会报错", () => {
  assert.equal(parseLyricFormatPreference("KRC"), "krc");
  assert.throws(() => parseLyricFormatPreference("srt"), /不支持的歌词格式/);
});

test("已经有 ttml 才跳过歌词搜索", () => {
  assert.equal(shouldSearchLyrics({ format: "ttml" }), false);
});

test("逐字须时长合格：高档偏差大时让位更贴时长的逐字", () => {
  const all = pickBestLyric(
    [
      hit("yrc", { duration: 274_000 }, "netease"),
      hit("yrc", { duration: 270_000 }, "kugou"),
      hit("qrc", { duration: 269_000 }, "qqmusic"),
      hit("lys", { duration: 268_000 }, "qqmusic"),
      hit("ttml", { duration: 267_000 }, "amll-ttml"),
    ],
    query,
  );
  assert.equal(all?.format, "yrc");
  assert.equal(all?.source, "netease");

  const withoutTtml = pickBestLyric(
    [
      hit("yrc", { duration: 274_000 }, "netease"),
      hit("qrc", { duration: 269_000 }, "qqmusic"),
    ],
    query,
  );
  assert.equal(withoutTtml?.format, "yrc");
  assert.equal(withoutTtml?.source, "netease");

  const withoutQrc = pickBestLyric(
    [
      hit("yrc", { duration: 274_000 }, "netease"),
      hit("yrc", { duration: 269_000 }, "kugou"),
    ],
    query,
  );
  assert.equal(withoutQrc?.source, "netease");
});

test("同档逐字里先比时长", () => {
  const chosen = pickBestLyric(
    [
      hit("ttml", { duration: 273_500 }, "amll-ttml"),
      hit("ttml", { duration: 274_100 }, "apple-ttml"),
    ],
    query,
  );
  assert.equal(chosen?.candidate.duration, 274_100);
  assert.equal(chosen?.source, "apple-ttml");
});

test("所有逐字时长都不合格时退回整行 LRC", () => {
  const chosen = pickBestLyric(
    [
      hit("lrc", { duration: 274_000 }, "embedded"),
      hit("ttml", { duration: 260_000 }, "amll-ttml"),
    ],
    query,
  );
  assert.equal(chosen?.format, "lrc");
  assert.equal(chosen?.source, "embedded");
});

test("时长接近时 ttml 压过内嵌 lrc", () => {
  const chosen = pickBestLyric(
    [
      hit("lrc", { duration: 274_000 }, "embedded"),
      hit("ttml", { duration: 273_500 }, "amll-ttml"),
    ],
    query,
  );
  assert.equal(chosen?.format, "ttml");
  assert.equal(chosen?.source, "amll-ttml");
});

test("仅逐行的 ttml 不算逐字，让给 qrc", () => {
  const lineOnly =
    '<tt itunes:timing="Line"><body><p begin="0s" end="3s">我愿意</p></body></tt>';
  const chosen = pickBestLyric(
    [
      {
        ...hit("ttml", { duration: 274_000 }, "apple-ttml"),
        content: lineOnly,
      },
      hit("qrc", { duration: 274_000 }, "qqmusic"),
    ],
    query,
  );
  assert.equal(chosen?.format, "qrc");
  assert.equal(chosen?.source, "qqmusic");
});
