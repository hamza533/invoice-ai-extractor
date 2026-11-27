#!/usr/bin/env bash
# Extract review frames from the render and report audio levels.
set -e
mkdir -p out/review
for f in 15 120 245 300 385 480 520 600 700 820 905 960 1040 1080 1150 1200 1240 1300 1360 1420 1500 1560 1600 1700 1760 1800 1860 1905; do
  npx remotion ffmpeg -hide_banner -loglevel error -y -ss $(awk "BEGIN{printf \"%.4f\", ($f+0.5)/30}") -i out/invoiceai-showcase.mp4 -frames:v 1 out/review/f$(printf %04d $f).png
done
ls out/review | wc -l
npx remotion ffmpeg -hide_banner -nostats -i out/invoiceai-showcase.mp4 -af volumedetect -vn -f null /dev/null 2>&1 | grep -E "max_volume|mean_volume" || true
