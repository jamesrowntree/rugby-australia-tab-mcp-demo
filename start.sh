#!/bin/sh
# Auto-refresh AWS SSO if needed, then start the demo server.
# Just run: npm start
#
# Required env (set in .env or shell):
#   AWS_PROFILE       — your AWS CLI profile (e.g. 'my-sandbox')
#   AWS_SSO_SESSION   — your AWS SSO session name (e.g. 'mycompany-sso')
# If unset, the SSO refresh step is skipped and you must have valid AWS creds already.

set -e

# Load .env into this shell so AWS_PROFILE / AWS_SSO_SESSION are available below.
if [ -f .env ]; then
  set -a
  . ./.env
  set +a
fi

if [ -n "$AWS_PROFILE" ] && [ -n "$AWS_SSO_SESSION" ]; then
  aws configure export-credentials --profile "$AWS_PROFILE" --format env > /dev/null 2>&1 || {
    echo "AWS SSO session expired — opening browser for login..."
    aws sso login --sso-session "$AWS_SSO_SESSION"
  }
  eval "$(aws configure export-credentials --profile "$AWS_PROFILE" --format env)"
else
  echo "AWS_PROFILE / AWS_SSO_SESSION not set — skipping SSO refresh. Scene 1 (Redshift) will fail unless you have valid AWS creds in your shell."
fi

export MCP_LOCAL_DEV=true

exec node server.js
