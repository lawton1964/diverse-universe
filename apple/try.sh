#!/bin/bash
# Opens the simulator build on an iPhone and an iPad and takes pictures. Runs on GitHub's Mac only.
set -eu
APP="$(pwd)/apple/ios/App/build/Build/Products/Debug-iphonesimulator/App.app"
ID=org.diverseuniverse.app
OUT="$(pwd)/shots"; mkdir -p "$OUT"
ls "$APP/public" | head; du -sh "$APP"
# Nothing of ours can be reached, so whatever opens came from inside the app
for h in app.diverseuniverse.org diverseuniverse.org rhozzzyfucjcswpienpb.supabase.co accounts.google.com lawton1964.github.io; do echo "127.0.0.1 $h" | sudo tee -a /etc/hosts >/dev/null; done
sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder || true
xcrun simctl list devices available > "$OUT/devices.txt"
# Which device, and whether to go past the welcome screen: "iPhone", "iPad", "iPhone-in", "iPad-in"
KIND=${1%-in}; N=$(echo "$1" | tr 'A-Z' 'a-z')
DEV=$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']
print([x for k in sorted(d) if 'iOS' in k for x in d[k] if x['name'].startswith('$KIND')][0]['udid'])")
# Macs have no "timeout" command, so this stands in for it
lim() { local n=$1; shift; perl -e 'alarm shift; exec @ARGV' "$n" "$@"; }
say() { echo "$(date +%T) $*"; }
if [ "$1" != "$KIND" ]; then
  cp -R "$APP" /tmp/App.app; APP=/tmp/App.app
  python3 - <<'P'
p='/tmp/App.app/public/index.html'; s=open(p).read()
s=s.replace('<title>Diverse Universe</title>','<title>Diverse Universe</title><script src="try.js"></script>',1)
open(p,'w').write(s)
P
  cp apple/try.js "$APP/public/try.js"
fi
say "starting the device"; lim 120 xcrun simctl boot "$DEV" || true
lim 420 xcrun simctl bootstatus "$DEV" >/dev/null || say "not fully started, carrying on"
say started; sleep 20
for t in 1 2 3; do lim 180 xcrun simctl install "$DEV" "$APP" && break; done; say installed
for t in 1 2 3; do lim 150 xcrun simctl launch --terminate-running-process --stdout="$OUT/$N.log" --stderr="$OUT/$N.err" "$DEV" $ID && break; sleep 10; done; say opened
for t in 1 2 3 4 5 6; do sleep 9; lim 60 xcrun simctl io "$DEV" screenshot "$OUT/$N-$t.png" 2>/dev/null || true; say "picture $t"; done
grep -h "DU-" "$OUT"/*.log || true
grep -hiE "error|exception" "$OUT"/*.log | head -20 || true
