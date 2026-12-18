import path from "node:path";
import { dynamicForTrack, hiresFor } from "./media";
import type { ReleaseTrack } from "./order";
import {
  pendingOf,
  releaseItemId,
  upsertPending,
  type QueueFile,
  type QueueItem,
} from "./queue";

export type ExportBatchOptions = {
  tracks: ReleaseTrack[];
  outDir: string;
  prepareDir: string;
  overwriteVideo: boolean;
  exportVideo: (config: string, out: string) => Promise<void>;
  fileExists: (file: string) => boolean;
  probe: (audio: string) => Promise<{
    lossless: boolean;
    sampleRate: number;
    bitsPerSample: number;
  }>;
  readText: (file: string) => string;
  loadQueue: () => QueueFile;
  saveQueue: (queue: QueueFile) => void;
  onEnqueued: (id: string) => void;
  writeCover?: (track: ReleaseTrack, video: string, cover: string) => Promise<void>;
};

function readBlurb(text: string): { title: string; desc: string } {
  const [head, body] = text.split("\n\n简介\n");
  return {
    title: titleForUpload((head ?? "").replace(/^标题\n/, "").trim()),
    desc: (body ?? "").trim(),
  };
}

/** B 站稿件标题上限 80 字；艺人过多时收成「首位等」。 */
export function titleForUpload(title: string, max = 80): string {
  if ([...title].length <= max) return title;
  const matched = title.match(/^(.*)《(.+?)》(｜.*)?$/u);
  if (matched) {
    const artists = (matched[1] ?? "").split(/[,，]/).map((part) => part.trim()).filter(Boolean);
    const song = matched[2] ?? "";
    const suffix = matched[3] ?? "";
    const head = artists.length <= 1 ? (artists[0] ?? "") : `${artists[0]}等`;
    const shortened = `${head}《${song}》${suffix}`;
    if ([...shortened].length <= max) return shortened;
    title = shortened;
  }
  return [...title].slice(0, max).join("");
}

function createdAt(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}T${pick("hour")}:${pick("minute")}:${pick("second")}+08:00`;
}

/** B 站标签：最多 12 个，单个不超过 20 字。 */
export function tagsForTrack(track: {
  artistName: string;
  albumName: string;
  songName: string;
}): string {
  const parts: string[] = [];
  const push = (raw: string) => {
    const tag = raw.trim().slice(0, 20);
    if (!tag || parts.includes(tag) || parts.length >= 12) return;
    parts.push(tag);
  };
  for (const artist of track.artistName.split(/[,，、/]/)) {
    push(artist);
    if (parts.length >= 8) break;
  }
  push(track.albumName);
  push("歌词视频");
  push(track.songName);
  return parts.join(",");
}

export async function exportAndEnqueue(options: ExportBatchOptions): Promise<void> {
  const ids = options.tracks.map((track) => releaseItemId(options.prepareDir, track.index));
  for (const track of options.tracks) {
    const video = videoPathFor(options.outDir, track.artistName, track.songName);
    const cover = video.replace(/\.mkv$/, ".jpg");
    if (options.overwriteVideo || !options.fileExists(video)) {
      await options.exportVideo(track.configPath, video);
    }
    if (options.writeCover) {
      await options.writeCover(track, video, cover);
    }
    const audio = await options.probe(track.audioPath);
    const blurb = readBlurb(options.readText(track.textPath));
    let queue = options.loadQueue();
    const already = pendingOf(queue, ids).some((item) => item.upload.dynamic);
    const item: QueueItem = {
      id: releaseItemId(options.prepareDir, track.index),
      mode: "first",
      status: "pending",
      video,
      title: blurb.title,
      created: createdAt(),
      upload: {
        title: blurb.title,
        desc: blurb.desc,
        tag: tagsForTrack(track),
        cover,
        tid: 130,
        copyright: 1,
        dynamic: dynamicForTrack(track.index, track.artistName, track.albumName, already),
        hires: hiresFor(audio),
      },
    };
    queue = upsertPending(queue, item);
    options.saveQueue(queue);
    options.onEnqueued(item.id);
  }
}

export function outDirFor(prepareDir: string, cwd: string = process.cwd()): string {
  return path.join(cwd, "out", path.basename(prepareDir));
}

export function videoPathFor(outDir: string, artistName: string, songName: string): string {
  return path.join(outDir, `${artistName}-${songName}.mkv`);
}
