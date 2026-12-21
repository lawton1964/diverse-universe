#!/bin/sh
# Copies only the files people need into dist/ (no Android, store or database files).
set -e
rm -rf dist
mkdir -p dist/.well-known
cp index.html join.html apple.html reply.html privacy.html delete-account.html manifest.webmanifest sw.js dist/
cp -r fonts icons ocr dist/
cp cloudflare/assetlinks.json dist/.well-known/assetlinks.json
cp cloudflare/_headers dist/_headers
# The pictures Android shows when someone installs the app
mkdir -p dist/store
cp store/screenshot-*.png dist/store/
