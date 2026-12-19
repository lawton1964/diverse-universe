#!/bin/sh
# Copies only the files people need into dist/ (no Android, store or database files).
set -e
rm -rf dist
mkdir -p dist/.well-known
cp index.html join.html reply.html privacy.html delete-account.html manifest.webmanifest sw.js dist/
cp -r fonts icons ocr dist/
cp cloudflare/assetlinks.json dist/.well-known/assetlinks.json
cp cloudflare/_headers dist/_headers
cp cloudflare/key-helper.html dist/key-helper.html
