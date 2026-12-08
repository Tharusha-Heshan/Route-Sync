#!/usr/bin/env bash
# Deploys the last commit (HEAD) to the Hugging Face Space.
#
# The Space gets one snapshot commit, not the GitHub history (old commits hold binary files, which
# Spaces reject), with the Space settings header added on top of README.md. Your working tree,
# branches and GitHub are not touched. Only committed code is deployed.
#
# Usage (Git Bash, from anywhere in the repo):
#   scripts/deploy-huggingface.sh            push to the git remote "hf"
#   scripts/deploy-huggingface.sh --dry-run  build the snapshot and list its files, push nothing
set -euo pipefail

REMOTE=hf
DRY_RUN=false
[ "${1:-}" = "--dry-run" ] && DRY_RUN=true

cd "$(git rev-parse --show-toplevel)"

if ! $DRY_RUN && ! git remote get-url "$REMOTE" >/dev/null 2>&1; then
  echo "No git remote '$REMOTE'. Add it once with:"
  echo "  git remote add hf https://huggingface.co/spaces/<your-username>/<space-name>"
  exit 1
fi
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "Note: you have uncommitted changes. They are NOT deployed; only the last commit is."
fi

# Build the snapshot in a temporary index so the working tree and the real index stay untouched.
INDEX="$(git rev-parse --git-dir)/hf-deploy-index"
rm -f "$INDEX"
trap 'rm -f "$INDEX"' EXIT
export GIT_INDEX_FILE="$INDEX"
git read-tree HEAD

# Space settings live in a YAML header at the top of README.md (https://huggingface.co/docs/hub/spaces-config-reference).
README_BLOB=$(
  {
    cat <<'EOF'
---
title: RouteSync
emoji: 🚌
colorFrom: yellow
colorTo: green
sdk: docker
app_port: 8080
pinned: false
---

EOF
    git show HEAD:README.md
  } | git hash-object -w --stdin
)
git update-index --add --cacheinfo 100644,"$README_BLOB",README.md
TREE=$(git write-tree)
unset GIT_INDEX_FILE

SOURCE=$(git rev-parse --short HEAD)
COMMIT=$(git commit-tree "$TREE" -m "Deploy $SOURCE")

if $DRY_RUN; then
  echo "Snapshot of $SOURCE: $(git ls-tree -r --name-only "$COMMIT" | wc -l) files"
  echo "Largest files:"
  git ls-tree -r -l "$COMMIT" | sort -k4 -rn | head -5 | awk '{print "  " $4 " bytes  " $5}'
  echo "README.md starts with:"
  git show "$COMMIT:README.md" | head -9 | sed 's/^/  /'
  exit 0
fi

git push --force "$REMOTE" "$COMMIT:refs/heads/main"
echo "Deployed $SOURCE. The Space is rebuilding: watch its Logs tab."
