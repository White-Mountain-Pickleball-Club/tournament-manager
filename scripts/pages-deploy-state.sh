#!/usr/bin/env bash
# What does GitHub say about the Cloudflare Pages PRODUCTION deploy for a commit?
# Usage: pages-deploy-state.sh <owner/repo> <sha>     (needs GH_TOKEN; deployments: read)
# Prints one word: success | failure | pending | none | unknown
#   success  - Pages reports a production deployment for this sha that went live
#   failure  - Pages reports it errored
#   pending  - a production deployment exists but has not finished
#   none     - no production deployment recorded for this sha (yet)
#   unknown  - the API could not be read; callers must not treat this as success
set -u
repo="${1:?owner/repo}"; sha="${2:?sha}"
deps="$(gh api "repos/$repo/deployments?sha=$sha&per_page=30" 2>/dev/null)" || { echo unknown; exit 0; }
ids="$(printf '%s' "$deps" | jq -r '.[] | select((.environment // "") | ascii_downcase | startswith("production")) | .id' 2>/dev/null)" || { echo unknown; exit 0; }
[ -z "$ids" ] && { echo none; exit 0; }
states=""
for id in $ids; do
  s="$(gh api "repos/$repo/deployments/$id/statuses?per_page=1" --jq '.[0].state // "pending"' 2>/dev/null)" || { echo unknown; exit 0; }
  states="$states $s"
done
case " $states " in
  *" success "*) echo success ;;
  *" failure "*|*" error "*) echo failure ;;
  *) echo pending ;;
esac
