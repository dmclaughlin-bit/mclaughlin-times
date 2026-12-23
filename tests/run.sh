#!/bin/sh
# Runs every headless unit suite (Node only, no browser). Usage: sh tests/run.sh
cd "$(dirname "$0")" || exit 1
fail=0
for t in *.test.js; do
  out=$(node "$t" 2>&1); code=$?
  last=$(printf '%s\n' "$out" | grep -v '^$' | tail -1)
  if [ $code -ne 0 ] || printf '%s' "$out" | grep -q '  FAIL\|^FAIL'; then fail=1; echo "FAIL  $t  $last"; else echo "ok    $t  $last"; fi
done
exit $fail
