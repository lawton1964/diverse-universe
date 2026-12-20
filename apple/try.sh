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
pick() { xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']
c=[x for k in sorted(d) if 'iOS' in k for x in d[k] if x['name'].startswith('$1')]
print((c[-1] if '$1'=='iPad' else c[0])['udid'])"; }
shoot() { # name, device
  xcrun simctl boot "$2" || true
  xcrun simctl bootstatus "$2" -b >/dev/null
  xcrun simctl status_bar "$2" override --time 9:41 --batteryLevel 100 --wifiBars 0 --dataNetwork hide || true
  xcrun simctl uninstall "$2" $ID || true
  xcrun simctl install "$2" "$3"
  (xcrun simctl launch --console-pty "$2" $ID > "$OUT/$1.log" 2>&1 &)
  sleep 2; xcrun simctl io "$2" screenshot "$OUT/$1-a-start.png" || true
  sleep 18; xcrun simctl io "$2" screenshot "$OUT/$1-b-open.png"
  xcrun simctl terminate "$2" $ID || true
}
PHONE=$(pick iPhone); PAD=$(pick iPad)
shoot iphone "$PHONE" "$APP"
shoot ipad "$PAD" "$APP"
# Same build again, past the welcome screen and with a few made-up tasks
cp -R "$APP" /tmp/App.app
python3 - <<'P'
p='/tmp/App.app/public/index.html'; s=open(p).read()
s=s.replace('<title>Diverse Universe</title>','<title>Diverse Universe</title><script src="try.js"></script>',1)
open(p,'w').write(s)
P
cp apple/try.js /tmp/App.app/public/try.js
shoot iphone-in "$PHONE" /tmp/App.app
shoot ipad-in "$PAD" /tmp/App.app
grep -iE "error|fail|exception" "$OUT"/*.log | head -40 || true
