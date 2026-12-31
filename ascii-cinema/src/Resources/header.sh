#!/bin/bash
# ==============================================================
#  __TITLE__
#  —— 终端影院（单文件版，由「字符影院」导出）
#
#  【怎么看】双击本文件。第一次如果被 macOS 拦截：右键 → 打开 → 打开。
#            或者在「终端」里输入 bash 和一个空格，把本文件拖进去，回车。
#  【画面】  __COLS__ 列 × __ROWS__ 行，__STYLE__，__FPS__ fps，约 __SECS__ 秒
#  【播放中】空格 暂停/继续，q 退出
#  【需要】  macOS 自带的 perl、afplay，不用联网，不用装任何东西
#  【参数】  --check  --no-audio  --start 秒  --duration 秒  --audio-offset-ms 毫秒
# ==============================================================
set -euo pipefail
SELF="$0"
case "$SELF" in /*) ;; *) SELF="$(pwd)/$SELF" ;; esac
CACHE="${TMPDIR:-/tmp/}ascii-cinema/__SHA16__"
PAYLOAD_OFFSET=__OFFSET__
PAYLOAD_SHA="__SHA__"
PAYLOAD_SIZE="__SIZE__"
PERL=/usr/bin/perl
[ -x "$PERL" ] || PERL="$(command -v perl || true)"
[ -n "$PERL" ] || { echo "错误：找不到 perl。" >&2; exit 1; }
if [ ! -f "$CACHE/.ready" ] || [ "$(cat "$CACHE/.ready" 2>/dev/null)" != "$PAYLOAD_SHA" ]; then
    echo "首次播放：正在解包……"
    WORK="$CACHE.tmp.$$"
    rm -rf "$WORK"; mkdir -p "$WORK"
    # 素材是直接拼在本文件末尾的二进制 tar 包（不做 base64，体积更小）
    tail -c +$((10#$PAYLOAD_OFFSET + 1)) "$SELF" > "$WORK/p.tar"
    GOT_SIZE="$(wc -c < "$WORK/p.tar" | tr -d ' ')"
    GOT_SHA="$(shasum -a 256 "$WORK/p.tar" | awk '{print $1}')"
    if [ "$GOT_SIZE" != "$PAYLOAD_SIZE" ] || [ "$GOT_SHA" != "$PAYLOAD_SHA" ]; then
        rm -rf "$WORK"; echo "错误：文件不完整或已损坏，请重新获取。" >&2; exit 3
    fi
    tar -xf "$WORK/p.tar" -C "$WORK"; rm -f "$WORK/p.tar"
    rm -rf "$CACHE"; mv "$WORK" "$CACHE"
    printf '%s' "$PAYLOAD_SHA" > "$CACHE/.ready"
fi
exec "$PERL" "$CACHE/play.pl" "$@"
exit 0
# ---------------- 以下为二进制素材，请勿修改 ----------------
