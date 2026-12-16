---
name: single-track-batch
description: 把分轨专辑文件夹备料成单曲，并串行导出歌词视频。用户给出专辑目录并说预处理、做成单曲视频、要预览命令或串行导出时使用。备料结束后先给出歌词来源和每首的预览命令，用户确认后才导出。不要用于整轨 CUE 专辑视频。
---

# 分轨专辑单曲批量

目标是文件夹里的每首分轨各做一条单曲视频。在仓库根目录执行。当前 shell 是 zsh，不要用 bash 的 `mapfile`。

不要改下载目录里的原文件。备料写到 `预处理/<源目录名>/`。成片写到 `out/<源目录名>/<歌手>-<歌名>.mkv`。

## 先分清目录

列出目录再动手。

- 多首音频（`.flac` / `.wav` / `.mp3` 等）加封面：按下面的单曲流程。
- 一份 `.cue` 加一条整轨：这是专辑视频，不要用本技能，不要把整轨切成单曲。

## 备料

用户说预处理时直接跑，先不要导出。一首接一首，只开一个 shell。

```zsh
album="<专辑目录>"
ok=0
fail=0
setopt NULL_GLOB
for f in "$album"/*.(flac|wav|mp3|m4a|aac)(N); do
  echo "========== $(basename "$f") =========="
  if nub run _prepare -- --audio "$f"; then
    ok=$((ok + 1))
  else
    echo "FAILED: $(basename "$f")"
    fail=$((fail + 1))
  fi
done
echo "DONE ok=$ok fail=$fail"
```

备料会修文字，并按本地专辑名取封面。GBK 被当成 Latin-1 的文本还原成汉字。QQ 假名注音里连续的 `1` 是无读音空单位（例如标题中文译名），要保留 `[kana:]`。歌名、歌手、专辑、歌词或同目录文件名里有平假名或片假名时，这首日文歌不转简体，汉字也保持原文。没有假名的中文仍繁转简。内嵌封面优先。没有内嵌封面时，只用专辑名能对上的封面，不用歌词命中的那张单曲封面。

缺歌词时该首以非 0 退出，配置仍会写出。继续后面的曲目，最后点名失败的歌。

跑完后停下，先不要导出。读每份 json，用表格汇报 `songName`、`artistName`、`match.lyricFormat`、`match.lyricSource`、`match.coverSource`。没有歌词的也列出，来源写无。终端里的「疑似歌词偏移」只报告，不要加 `--lyric-offset`。用户核对预览并确认毫秒数之后，才对那一首重跑备料并带上 `--lyric-offset`。

终端里的「疑似无效歌词行」也只报告，把行文列给用户，不要加 `--accept-edge-credits`。用户确认这些是署名之后，才对那一首重跑备料并带上 `--accept-edge-credits`。确认后的署名写进默认规则，以后的歌会直接去掉同样的署名。

同一条回复里，按曲序给每首一条预览命令，一首一个代码块。不要替用户启动预览，也不要开始导出。用户确认画面或明确说导出之后，才按下面的导出执行。

## 预览命令

备料结束时必须给出。用户之后再要预览命令时，同样列出该目录下每份 json，不要替用户启动。一条一首：

```console
nub run export -- "预处理/<源目录名>/<音频主名>.json" --preview
```

专辑目录批量预览（Studio 常开，终端 `j`/`k` 切歌、`r` 刷新）：

```console
nub run album-preview -- "预处理/<源目录名>"
```

## 导出

用户要导出命令时，打印命令并停下。备料后的歌词来源和预览命令已经给出，并且用户确认可以导出或明确说执行时，才开始跑。

规则：

- 不传 `--concurrency`。默认 1 路。大于 1 时，歌词播放器靠 `requestAnimationFrame` 的时间差推进，多标签同时截帧，成片会闪。
- 同一时间只跑一个 `nub run export`。导出前先看终端，已有导出就不要再开。
- 在 Cursor 内置终端里前台跑。不要 `nohup`、`disown`，也不要在命令末尾加 `&`。会话结束会把渲染用的 Chrome 一起收掉，日志里只剩 `Target closed`。
- 整张专辑导出用 `nub run release`，不要再手写 `&&` 串起来的 `nub run export`。
- 全部导出完再投稿：`nub run release -- export-then-upload "预处理/<源目录名>"`。
- 导出一首就入队，间隔够了就传：`nub run release -- export-and-upload "预处理/<源目录名>"`。
- 只导出、先不传：`nub run release -- export "预处理/<源目录名>/<音频主名>.json"`。
- 不要加 `--album`。已有成片默认跳过；用户要重导时加 `--overwrite-video`。

`<歌手>` 和 `<歌名>` 用 json 里的 `artistName`、`songName`。已有成片且用户没说重导，就从缺的那首接着串。用户说画面有问题或要重导，再覆盖已有文件。

## 导出之后

成片写完按 `AGENTS.md` 的投稿队列处理。用户这次没有明确说现在上传，就把每条写入 `tmp/upload-queue.json`，先不投稿。已有稿件号的记 `mode: overwrite` 并写上 `bvid`；没有稿件号的记 `mode: first`，并把投稿用的标题、简介、标签、封面、分区、版权和动态写进 `upload`。
