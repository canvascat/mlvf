import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exportAndEnqueue,
  outDirFor,
  tagsForTrack,
  titleForUpload,
  videoPathFor,
} from "./export-batch";
import { emptyQueue } from "./queue";

test("投稿标题不超过 80 字，长艺人收成首位等", () => {
  const title = titleForUpload(
    "周华健, 任贤齐, 李心洁, 窦智孔, 辛晓琪, 万芳, 刘若英, 齐豫, 莫文蔚, 汪佩蓉, 锦绣二重唱, 梁静茹, 光良, 杜德伟, 苏慧伦, 品冠, 五月天《大地之歌》｜周华健 & Friends",
  );
  assert.ok([...title].length <= 80);
  assert.equal(title, "周华健等《大地之歌》｜周华健 & Friends");
});

test("投稿标签单条不超过 20 字，长艺人名拆开", () => {
  const tag = tagsForTrack({
    artistName:
      "周华健, 任贤齐, 李心洁, 窦智孔, 辛晓琪, 万芳, 刘若英, 齐豫, 莫文蔚, 汪佩蓉, 锦绣二重唱, 梁静茹, 光良, 杜德伟, 苏慧伦, 品冠, 五月天",
    albumName: "周华健 & Friends",
    songName: "大地之歌",
  });
  const parts = tag.split(",");
  assert.ok(parts.length <= 12);
  assert.ok(parts.every((part) => part.length > 0 && part.length <= 20));
  assert.ok(parts.includes("歌词视频"));
  assert.ok(parts.includes("大地之歌"));
  assert.ok(parts.includes("周华健"));
  assert.ok(!parts.some((part) => part.includes("任贤齐, 李心洁")));
});

test("已有成片跳过渲染，失败则停住后面的歌", async () => {
  const calls: string[] = [];
  const queue = emptyQueue();
  const tracks = [1, 2].map((index) => ({
    index, configPath: `${index}.json`, songName: `歌${index}`, artistName: "许嵩",
    albumName: "寻雾启示", audioPath: `${index}.flac`, textPath: `${index}.txt`,
  }));
  await assert.rejects(() => exportAndEnqueue({
    tracks, outDir: "/out", prepareDir: "/prep", overwriteVideo: false,
    exportVideo: async (_config, out) => { calls.push(out); if (out.includes("歌2")) throw new Error("渲染失败"); },
    fileExists: (file) => file.endsWith("歌1.mkv"),
    probe: async () => ({ lossless: true, sampleRate: 44100, bitsPerSample: 16 }),
    readText: (file) => `标题\n许嵩《${file}》\n\n简介\n正文\n`,
    loadQueue: () => queue,
    saveQueue: (next) => { queue.items = next.items; },
    onEnqueued: () => undefined,
  }));
  assert.deepEqual(calls, ["/out/许嵩-歌2.mkv"]);
  assert.equal(queue.items.length, 1);
  assert.equal(queue.items[0]?.upload.hires, 0);
  assert.match(queue.items[0]?.upload.dynamic ?? "", /整张专辑/);
});

test("下一首入队时保留投稿工人刚写上的稿件号", async () => {
  const queue = emptyQueue();
  const tracks = [1, 2].map((index) => ({
    index, configPath: `${index}.json`, songName: `歌${index}`, artistName: "许嵩",
    albumName: "寻雾启示", audioPath: `${index}.flac`, textPath: `${index}.txt`,
  }));
  await exportAndEnqueue({
    tracks, outDir: "/out", prepareDir: "/prep", overwriteVideo: false,
    exportVideo: async (_config, out) => {
      if (!out.includes("歌2")) return;
      const latest = structuredClone(queue);
      const done = latest.items[0];
      if (!done) throw new Error("第一首还没入队");
      done.status = "done";
      done.bvid = "BV1FMs862Ess";
      queue.items = latest.items;
    },
    fileExists: () => false,
    probe: async () => ({ lossless: true, sampleRate: 44100, bitsPerSample: 16 }),
    readText: (file) => `标题\n许嵩《${file}》\n\n简介\n正文\n`,
    loadQueue: () => structuredClone(queue),
    saveQueue: (next) => { queue.items = next.items; },
    onEnqueued: () => undefined,
  });
  assert.equal(queue.items[0]?.status, "done");
  assert.equal(queue.items[0]?.bvid, "BV1FMs862Ess");
  assert.equal(queue.items[1]?.status, "pending");
});

test("成片路径由备料目录名和歌手-歌名决定", () => {
  assert.equal(outDirFor("/x/预处理/寻雾", "/proj"), "/proj/out/寻雾");
  assert.equal(videoPathFor("/proj/out/寻雾", "许嵩", "叹服"), "/proj/out/寻雾/许嵩-叹服.mkv");
});
