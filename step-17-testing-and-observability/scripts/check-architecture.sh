#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf 'ARCHITECTURE CHECK FAILED: %s\n' "$1" >&2
  exit 1
}

for required in src/index.ts src/tenant.ts test evals widgets; do
  [ -e "$required" ] || fail "required path is missing: $required"
done

if grep -nE "from ['\"]pg['\"]|require\(['\"]pg['\"]\)|new Pool\(" src/index.ts; then
  fail "MCP registration module opens the database directly"
fi

if grep -R -nE "from ['\"]pg['\"]|require\(['\"]pg['\"]\)" \
  --exclude-dir=dist \
  --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' widgets; then
  fail "widget imports the database driver"
fi

if grep -R -nE 'dangerouslySetInnerHTML|innerHTML[[:space:]]*=' \
  --exclude-dir=dist \
  --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' widgets; then
  fail "widget renders untrusted values as markup"
fi

if grep -nE 'inputSchema:[[:space:]]*z\.object\(' src/index.ts; then
  fail "tool input schema must use z.strictObject"
fi

if grep -nE 'inputSchema:.*(orgId|userId)' src/index.ts; then
  fail "tool input schema accepts caller-controlled identity"
fi

printf 'ARCHITECTURE CHECK PASSED: registration, widget, schema and identity boundaries hold.\n'
