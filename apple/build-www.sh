#!/bin/sh
# Copies the app's screens into the Apple app, so it opens with no internet.
# No service worker: Apple apps update through the App Store, not from the web.
set -e
cd "$(dirname "$0")"
rm -rf www && mkdir www
cp ../index.html ../privacy.html ../manifest.webmanifest www/
cp -r ../fonts ../icons ../ocr www/
