#!/usr/bin/env bash
# Puts the working tree online on vps-ovh, next to the live version, and goes back to it if anything is wrong.
#   2026/deploy/release.sh            tests, upload, switch, checks
#   SKIP_TESTS=1 2026/deploy/release.sh
# Steps: unit tests here; copy of the live release on the VPS; upload of the changes; the server must load; switch of
# the `current` link; restart; checks of the pages, the scripts, the API, the mint state and the service. A failed check
# puts the previous release back and restarts it. Nothing is deleted: old releases stay in /opt/ink-wrapped/releases.
set -euo pipefail
HOST=${WRAPPED_HOST:-vps-ovh}
SITE=${WRAPPED_SITE:-https://ink-wrapped.com}
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
cd "$ROOT"
ssh_() { ssh -o BatchMode=yes -o ConnectTimeout=15 "$HOST" "$@"; }
# A check that cannot connect retries, then answers 000 so the release goes back instead of stopping silently (set -e).
check_() { curl -s -o /dev/null -w '%{http_code}' -m 20 --retry 3 --retry-all-errors --retry-delay 2 "$1" || true; }

if [ -z "${SKIP_TESTS:-}" ]; then
  echo "· unit tests"
  results=$(cd 2026 && node --test 2>&1) || { echo "$results" | grep -E "^not ok|^(ℹ|#) (pass|fail) "; echo "unit tests fail: nothing was uploaded"; exit 1; }
  echo "$results" | grep -E "^(ℹ|#) (pass|fail) " | tr '\n' ' '; echo
fi

R=$(date -u +%Y%m%d-%H%M%S)
PREVIOUS=$(ssh_ "readlink /opt/ink-wrapped/current")
MINT_BEFORE=$(curl -s -m 15 "$SITE/api/collectibles/config" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const c=JSON.parse(s);console.log(`${c.enabled}/${c.mintAvailable}`)}catch{console.log("?")}})')
echo "· release $R (live: $PREVIOUS, mint enabled/available: $MINT_BEFORE)"

ssh_ "cp -a \$(readlink -f /opt/ink-wrapped/current) /opt/ink-wrapped/releases/$R"
rsync -aR --chmod=D755,F644 --exclude=node_modules --exclude=.wrapped-data --exclude=test --exclude=test-support --exclude=scripts --exclude=contracts/build \
  2026 public app/rewind/story-player.mjs "$HOST:/opt/ink-wrapped/releases/$R/"
# The log reader is the one script production needs.
rsync -aR --chmod=D755,F644 2026/scripts/logs.mjs "$HOST:/opt/ink-wrapped/releases/$R/"
ssh_ "cd /opt/ink-wrapped/releases/$R/2026 && node --check scripts/logs.mjs && node -e \"import('ethers').then(()=>import('./server/http.mjs')).then(()=>process.exit(0))\"" \
  || { echo "the new release does not load: the live one was not touched"; exit 1; }
echo "· the new release loads"

switch() { ssh_ "cd /opt/ink-wrapped && ln -sfn $1 current.new && mv -T current.new current && sudo systemctl restart ink-wrapped && sleep 4 && systemctl is-active --quiet ink-wrapped"; }
rollback() { echo "✗ $1: back to $PREVIOUS"; switch "$PREVIOUS" && echo "  $PREVIOUS is live again"; exit 1; }
switch "releases/$R" || rollback "the service did not start"

# The pages, every page module and the API answer; the mint is in the same state as before.
sleep 2
for path in / /2026/ /donations /robots.txt /sitemap.xml /api/health; do
  code=$(check_ "$SITE$path"); [ "$code" = 200 ] || rollback "$path answers $code"
done
for file in $(grep -ohE "from '\./[a-z0-9-]+\.js'|import\('\./[a-z0-9-]+\.js'\)" 2026/src/*.js | grep -oE "[a-z0-9-]+\.js" | sort -u); do
  code=$(check_ "$SITE/src/$file"); [ "$code" = 200 ] || rollback "/src/$file answers $code"
done
code=$(curl -s -o /dev/null -w '%{http_code}' -m 20 --retry 3 --retry-all-errors --retry-delay 2 -X POST -H 'content-type: text/plain;charset=UTF-8' --data "{\"session\":\"release${R//-/}\",\"events\":[{\"kind\":\"release.check\",\"level\":\"info\"}]}" "$SITE/api/log" || true)
[ "$code" = 204 ] || rollback "/api/log answers $code"
MINT_AFTER=$(curl -s -m 15 --retry 3 --retry-all-errors --retry-delay 2 "$SITE/api/collectibles/config" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const c=JSON.parse(s);console.log(`${c.enabled}/${c.mintAvailable}`)}catch{console.log("?")}})')
[ "$MINT_AFTER" = "$MINT_BEFORE" ] || rollback "the mint went from $MINT_BEFORE to $MINT_AFTER"
sleep 3; ssh_ "systemctl is-active --quiet ink-wrapped" || rollback "the service stopped after the checks"
echo "✓ releases/$R is live (previous: $PREVIOUS). To go back: ssh $HOST 'cd /opt/ink-wrapped && ln -sfn $PREVIOUS current.new && mv -T current.new current && sudo systemctl restart ink-wrapped'"
