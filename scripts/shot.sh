#!/usr/bin/env bash
# Headless browser screenshot: bash scripts/shot.sh <url> <out.png> [width,height]
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
PROFILE=$(mktemp -d)
OUTABS=$(cygpath -w "$(realpath -m "$2")")
timeout 60 "$EDGE" --headless=new --disable-gpu --no-first-run --hide-scrollbars --user-data-dir="$(cygpath -w "$PROFILE")" \
  --window-size=${3:-1400,820} --virtual-time-budget=8000 --screenshot="$OUTABS" "$1" > /dev/null 2>&1
rm -rf "$PROFILE"; ls -la "$2"
