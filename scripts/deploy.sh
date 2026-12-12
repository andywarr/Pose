#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# Load local deployment config if present (gitignored)
if [[ -f ".env.deploy" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env.deploy"
  set +a
fi

DEPLOY_HOST="${DEPLOY_HOST:-}"
DEPLOY_PATH="${DEPLOY_PATH:-/var/www/snowboard}"
DEPLOY_KEY="${DEPLOY_KEY:-$HOME/.ssh/digitalocean}"
DEPLOY_BASE="${DEPLOY_BASE:-./}"

# Expand leading ~ in DEPLOY_KEY if provided
DEPLOY_KEY="${DEPLOY_KEY/#\~/$HOME}"

if [[ -z "$DEPLOY_HOST" ]]; then
  echo "Error: DEPLOY_HOST is not set. Copy .env.deploy.example to .env.deploy and set DEPLOY_HOST." >&2
  exit 1
fi

if [[ ! -f "$DEPLOY_KEY" ]]; then
  echo "Error: SSH key not found at $DEPLOY_KEY" >&2
  exit 1
fi

echo "==> Building production bundle (base: $DEPLOY_BASE)..."
npx vite build --base="$DEPLOY_BASE"

echo "==> Deploying dist/ to ${DEPLOY_HOST}:${DEPLOY_PATH}/..."
rsync -avz --delete -e "ssh -i \"$DEPLOY_KEY\"" dist/ "${DEPLOY_HOST}:${DEPLOY_PATH}/"

echo "==> Ensuring web-readable permissions on ${DEPLOY_PATH}..."
ssh -i "$DEPLOY_KEY" "$DEPLOY_HOST" "chmod -R a+rX \"$DEPLOY_PATH\""

echo "==> Deploy complete!"
