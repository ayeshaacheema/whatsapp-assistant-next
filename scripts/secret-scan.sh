#!/usr/bin/env bash
# Searches the production build for the two demo secrets.
OUT=${1:-docs/evidence/out}; B=${2:-http://localhost:3100}
mkdir -p "$OUT"
{
  echo "# 2a. Search the JavaScript sent to the browser for the OpenAI key"
  echo '$ grep -rl "sk-demo-A4" .next/static'
  grep -rl "sk-demo-A4" .next/static || echo "(no match)"
  echo '$ grep -rho "sk-demo-A4[A-Za-z0-9-]*" .next/static | sort -u'
  grep -rho "sk-demo-A4[A-Za-z0-9-]*" .next/static | sort -u || true
  echo
  echo "# 2b. Search the HTML/RSC payload of the page for the WhatsApp token (Server -> Client props)"
  echo "\$ curl -s $B/ | grep -o 'EAAG-demo[a-z-]*'"
  curl -s -b "${JAR:-/dev/null}" "$B/" | grep -o 'EAAG-demo[a-z-]*' | head -3 || true
  [ -z "$(curl -s -b "${JAR:-/dev/null}" "$B/" | grep -o 'EAAG-demo')" ] && echo "(no match)"
} > "$OUT/2-secrets.txt" 2>&1
cat "$OUT/2-secrets.txt"
