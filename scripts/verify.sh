#!/usr/bin/env bash
# Definition of done for Sideboard 2, phase 1a. Exits 0 only when every step passes.
# This file is the contract: workers do not edit it. The orchestrator may fix a bug
# in it, and logs the change in notes/STATUS.md.
#
# Usage: scripts/verify.sh

set -uo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"

# The commit main was at when v2 work began. Update only if Steven moves main himself.
MAIN_SHA="3fe97e28cb9040784e615426fe303015b5ec52a1"
SHOTS="morning evening night ambient emergency act-now size probe"

failures=()
built=0
step() { printf '\n== %s\n' "$1"; }
ok()   { printf '   ok    %s\n' "$1"; }
bad()  { printf '   FAIL  %s\n' "$1"; failures+=("$1"); }
run()  { # run <label> <command...>: pass or fail on exit code, show the tail on failure
  local label="$1"; shift
  local out
  if out="$("$@" 2>&1)"; then ok "$label"; return 0
  else bad "$label"; printf '%s\n' "$out" | tail -25 | sed 's/^/         /'; return 1; fi
}

step "repository"
[ "$(git branch --show-current)" = "v2" ] && ok "on branch v2" || bad "not on branch v2"
[ "$(git rev-parse main 2>/dev/null)" = "$MAIN_SHA" ] && ok "local main untouched" || bad "local main moved"
[ "$(git rev-parse origin/main 2>/dev/null)" = "$MAIN_SHA" ] && ok "origin/main untouched" || bad "origin/main moved"
[ -z "$(git ls-files | grep -E '(^|/)(notes/|\.env($|\.))' | grep -v '\.env\.example$' || true)" ] && ok "notes/ and .env are untracked" || bad "notes/ or .env is tracked"
[ -z "$(git ls-files | grep -iE 'capture|\.har$' || true)" ] && ok "no capture files tracked" || bad "a capture file is tracked"

step "secrets"
if [ -r "$HOME/.hermes/.env" ]; then
  tok="$(grep -m1 '^HASS_TOKEN=' "$HOME/.hermes/.env" | cut -d= -f2- | tr -d '"'"'"'')"
  if [ -n "$tok" ]; then
    if git grep -qF -- "$tok" 2>/dev/null; then bad "the Home Assistant token is in a tracked file"; else ok "token not in tracked files"; fi
    if [ -d sideboard/build ] && grep -rqF -- "$tok" sideboard/build 2>/dev/null; then bad "the Home Assistant token is in the build output"; else ok "token not in build output"; fi
  fi
  unset tok
else
  ok "no Hermes env on this machine, token check skipped"
fi

step "legacy server kept for parity"
if [ -f legacy/server.js ]; then
  changed="$(diff <(git show "$MAIN_SHA:sideboard/server.js") legacy/server.js | grep -cE '^[<>]' || true)"
  [ "$changed" -le 60 ] && ok "legacy/server.js differs from 1.1.0 by $changed lines (limit 60)" || bad "legacy/server.js differs from 1.1.0 by $changed lines (limit 60)"
else
  bad "legacy/server.js is missing"
fi

step "app"
if [ -f sideboard/package.json ]; then
  run "pnpm install --frozen-lockfile" pnpm -C sideboard install --frozen-lockfile
  run "pnpm check" pnpm -C sideboard check
  run "pnpm test (unit)" pnpm -C sideboard test
  if run "pnpm build" pnpm -C sideboard build && [ -f sideboard/build/index.js ]; then built=1; else bad "sideboard/build/index.js missing after build"; fi
else
  bad "sideboard/package.json is missing"
fi

step "parity with 1.1.0"
if [ "$built" = 1 ]; then run "pnpm test:parity" pnpm -C sideboard run test:parity; else bad "parity skipped, no build"; fi

step "tier scenarios (black box)"
if [ "$built" = 1 ]; then run "scenario-check" node scripts/scenario-check.mjs; else bad "scenarios skipped, no build"; fi

step "screens at 1280x800"
if [ "$built" = 1 ]; then
  rm -rf notes/shots && mkdir -p notes/shots
  if run "pnpm shots" pnpm -C sideboard run shots; then
    for s in $SHOTS; do
      f="notes/shots/$s.png"
      if [ -f "$f" ] && [ "$(wc -c < "$f")" -gt 5000 ]; then ok "$f"; else bad "$f missing or blank"; fi
    done
  fi
else
  bad "screens skipped, no build"
fi

step "light client budgets"
if [ "$built" = 1 ] && [ -d sideboard/build/client ]; then
  js_gz="$(find sideboard/build/client -name '*.js' -print0 | xargs -0 cat | gzip -c | wc -c | tr -d ' ')"
  [ "$js_gz" -le 102400 ] && ok "client JavaScript is $js_gz bytes gzipped (limit 102400)" || bad "client JavaScript is $js_gz bytes gzipped (limit 102400)"
else
  bad "client JavaScript budget skipped, no build"
fi
banned="$(grep -rnE 'requestAnimationFrame|backdrop-filter|filter:[[:space:]]*blur' sideboard/src 2>/dev/null | grep -v '\.test\.' || true)"
[ -z "$banned" ] && ok "no requestAnimationFrame, backdrop-filter or blur in sideboard/src" || { bad "banned animation or filter in sideboard/src"; printf '%s\n' "$banned" | head -10 | sed 's/^/         /'; }
if [ -f notes/shots/metrics.json ]; then
  run "each board screen is 600 DOM nodes or fewer" node -e '
    const m = JSON.parse(require("fs").readFileSync("notes/shots/metrics.json", "utf8"));
    let bad = 0;
    for (const s of ["morning", "evening", "night", "ambient", "emergency", "act-now"]) {
      const n = m[s] && m[s].domNodes;
      if (typeof n !== "number" || n > 600) { console.log(s + ": domNodes " + n); bad++; }
    }
    process.exit(bad ? 1 : 0);'
else
  bad "notes/shots/metrics.json is missing"
fi

step "working tree"
[ -z "$(git status --porcelain)" ] && ok "clean, everything committed" || { bad "uncommitted changes"; git status --porcelain | head -15 | sed 's/^/         /'; }

printf '\n'
if [ "${#failures[@]}" -eq 0 ]; then
  echo "VERIFY PASSED"
  exit 0
fi
echo "VERIFY FAILED (${#failures[@]}):"
for f in "${failures[@]}"; do echo "  - $f"; done
exit 1
