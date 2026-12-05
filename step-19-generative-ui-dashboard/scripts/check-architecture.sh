#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf 'ARCHITECTURE CHECK FAILED: %s\n' "$1" >&2
  exit 1
}

check_no_matches() {
  description=$1
  shift
  if grep "$@"; then
    fail "$description"
  else
    status=$?
    [ "$status" -eq 1 ] || fail "could not validate: $description"
  fi
}

for required in src/index.ts src/tenant.ts test evals widgets; do
  [ -e "$required" ] || fail "required path is missing: $required"
done

check_no_matches "MCP registration module opens the database directly" \
  -nE "from[[:space:]]+['\"]pg['\"]|require[[:space:]]*[(][[:space:]]*['\"]pg['\"]|new Pool[(]" src/index.ts

check_no_matches "widget imports the database driver" \
  -R -nE --include='*.ts' --include='*.tsx' \
  "from[[:space:]]+['\"]pg['\"]|require[[:space:]]*[(][[:space:]]*['\"]pg['\"]" widgets

check_no_matches "widget renders untrusted values as markup" \
  -R -nE --include='*.ts' --include='*.tsx' \
  'dangerouslySetInnerHTML|innerHTML[[:space:]]*=' widgets

check_no_matches "tool input schema must use z.strictObject" \
  -nE 'inputSchema:[[:space:]]*z[.]object[(]' src/index.ts

check_no_matches "tool input schema accepts caller-controlled identity" \
  -nE 'inputSchema:.*(orgId|userId)' src/index.ts

printf 'ARCHITECTURE CHECK PASSED: registration, widget, schema and identity boundaries hold.\n'
