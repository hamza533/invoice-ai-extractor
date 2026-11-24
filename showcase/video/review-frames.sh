#!/usr/bin/env bash
# Extract review frames from the render and report audio levels.
set -e
mkdir -p out/review
for f in 10 60 130 150 185 240 295 320 360 400 440 470 490 520 560 600 620 660 700 735 760 790 860 900 940 990 1025 1045 1075 1110 1188; do
  npx remotion ffmpeg -hide_banner -loglevel error -y -ss $(awk "BEGIN{printf \"%.4f\", ($f+0.5)/30}") -i out/invoiceai-showcase.mp4 -frames:v 1 out/review/f$(printf %04d $f).png
done
ls out/review | wc -l
npx remotion ffmpeg -hide_banner -nostats -i out/invoiceai-showcase.mp4 -af volumedetect -vn -f null /dev/null 2>&1 | grep -E "max_volume|mean_volume" || true
