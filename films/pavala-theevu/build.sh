#!/bin/sh
# One-command build. Run from the library root; needs ffmpeg 7+ and the voice-over at audio/vo.mp3
set -e; F=films/pavala-theevu
.venv/bin/python $F/mix.py
node core/render/video.mjs $F --fps 24 --workers 3 --size 1080x1920 --out $F/out/video.mp4
sh core/render/mux.sh $F/out/video.mp4 $F/out/mix.wav $F/PavalaTheevu.mp4 24 1
