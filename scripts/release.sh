#!/usr/bin/env bash
# Run from a clean main checkout after CI passes. Publishing is always explicit.
set -euo pipefail
test "$(git branch --show-current)" = main
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)"
version=$(node -p "require('./package.json').version")
tag="v$version"
commit=$(git rev-parse HEAD)
test "$(gh run list --workflow ci.yml --commit "$commit" --event push --limit 1 --json conclusion --jq '.[0].conclusion')" = success
npm run build:release
npm publish "./release/funnellint-$version.tgz" --dry-run --ignore-scripts --access public
if [[ "${1:-}" = --publish ]]; then
  gh release create "$tag" --target "$commit" --title "FunnelLint $tag" \
    --notes-file CHANGELOG.md "release/funnellint-$version.tgz" "release/funnellint-$version.mcpb" \
    release/server-bundle.json release/server-all.json release/SHA256SUMS
fi
