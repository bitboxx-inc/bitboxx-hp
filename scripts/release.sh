#!/usr/bin/env bash
# Build & deploy this site to Cloudflare Pages (bootware Cloudflare account).
# Single source of truth: GitHub Actions only calls this script; the same
# script can be run locally.
#
#   ./scripts/release.sh               build + deploy (branch = current git branch)
#   ./scripts/release.sh --build-only  build only (no Cloudflare access)
#
# Required for deploy (CI secrets or local env):
#   CLOUDFLARE_API_TOKEN_BOOTWARE   API token of the bootware Cloudflare account
#   CLOUDFLARE_ACCOUNT_ID_BOOTWARE  bootware Cloudflare account ID
# The generic CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID (other accounts)
# are ignored on purpose so a deploy can never go to the wrong account.
# Deploys to the `main` branch are production; other branches are previews.
set -euo pipefail

# ---- per-project settings -------------------------------------------------
PROJECT_NAME="bitboxx-hp-8ze"
OUTPUT_DIR="build"
ENTRY_FILE="index.html"   # file that must exist in OUTPUT_DIR after the build
PRODUCTION_BRANCH="main"
# Pin the bootware account ID here once it is confirmed. While empty, the ID
# from CLOUDFLARE_ACCOUNT_ID_BOOTWARE is used after an API access check.
EXPECTED_ACCOUNT_ID="9ba7545dfd2d971300db69b39f31ca8b"
# Accounts this repo must never deploy to (Facetherapie).
FORBIDDEN_ACCOUNT_IDS="4c341c70833123891d3c50ceaa0afb10"
WRANGLER="npx --yes wrangler@4.172.1"
install_deps() { npx --yes pnpm@10.34.9 install --frozen-lockfile; }
run_build()    { npx --yes pnpm@10.34.9 build; }
# ---------------------------------------------------------------------------

cd "$(dirname "$0")/.."

build_only=false
for arg in "$@"; do
  case "$arg" in
    --build-only) build_only=true ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

install_deps
run_build
test -f "$OUTPUT_DIR/$ENTRY_FILE" || { echo "build output missing: $OUTPUT_DIR/$ENTRY_FILE" >&2; exit 1; }
rm -f "$OUTPUT_DIR/CNAME"   # GitHub Pages only
echo "build ok: $OUTPUT_DIR ($(find "$OUTPUT_DIR" -type f | wc -l | tr -d ' ') files)"
$build_only && exit 0

fail() { echo "refusing to deploy: $*" >&2; exit 1; }
unset CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID CLOUDFLARE_API_KEY CLOUDFLARE_EMAIL

account="${CLOUDFLARE_ACCOUNT_ID_BOOTWARE:-}"
token="${CLOUDFLARE_API_TOKEN_BOOTWARE:-}"
[[ -n "$account" ]] || fail "CLOUDFLARE_ACCOUNT_ID_BOOTWARE is not set."
[[ -n "$token" ]]   || fail "CLOUDFLARE_API_TOKEN_BOOTWARE is not set."
[[ "$account" =~ ^[0-9a-f]{32}$ ]] || fail "CLOUDFLARE_ACCOUNT_ID_BOOTWARE is not a Cloudflare account ID."
for bad in $FORBIDDEN_ACCOUNT_IDS; do
  [[ "$account" != "$bad" ]] || fail "CLOUDFLARE_ACCOUNT_ID_BOOTWARE points to a non-bootware account."
done
if [[ -n "$EXPECTED_ACCOUNT_ID" && "$account" != "$EXPECTED_ACCOUNT_ID" ]]; then
  fail "CLOUDFLARE_ACCOUNT_ID_BOOTWARE does not match the pinned bootware account."
fi
# The token must actually have Pages access to that account.
status=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $token" \
  "https://api.cloudflare.com/client/v4/accounts/$account/pages/projects")
[[ "$status" == "200" ]] || fail "token has no Pages access to the bootware account (HTTP $status)."

branch="${DEPLOY_BRANCH:-${GITHUB_HEAD_REF:-${GITHUB_REF_NAME:-$(git rev-parse --abbrev-ref HEAD)}}}"
[[ "$branch" == "$PRODUCTION_BRANCH" ]] && branch="main"   # CF production branch is "main"
commit="${GITHUB_SHA:-$(git rev-parse HEAD)}"
if [[ "${CI:-}" != "true" && "$branch" == "main" && -n "$(git status --porcelain)" ]]; then
  fail "working tree is dirty; commit before deploying to production."
fi

CLOUDFLARE_API_TOKEN="$token" CLOUDFLARE_ACCOUNT_ID="$account" \
CLOUDFLARE_ACCOUNT_ID="$account" \
$WRANGLER pages deploy "$OUTPUT_DIR" \
  --project-name "$PROJECT_NAME" \
  --branch "$branch" \
  --commit-hash "$commit" \
  --commit-message "$(git log -1 --format=%s "$commit" 2>/dev/null || echo release)"
