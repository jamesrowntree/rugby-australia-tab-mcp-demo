#!/usr/bin/env bash
# Local dev entrypoint — vanilla @tableau/mcp-server, PAT auth, no OAuth.
#
# Reads TABLEAU_SERVER / TABLEAU_SITE_NAME / TABLEAU_PAT_NAME / TABLEAU_PAT_VALUE
# from .env and starts @tableau/mcp-server on :3927 at /tableau-mcp — matches
# the MCP_SERVER_URL default in server.js. No Connected App / OAuth client_id
# needed for local dev; that's only required for the hosted mcp.tableau.com
# path (see .scratch/mcp-tableau-hosted/issues/01-oauth-client-id-needed.md).

set -euo pipefail

if [ -f .env ]; then
  set -a
  . ./.env
  set +a
fi

if [ -z "${TABLEAU_SERVER:-}" ] || [ -z "${TABLEAU_SITE_NAME:-}" ] || [ -z "${TABLEAU_PAT_NAME:-}" ] || [ -z "${TABLEAU_PAT_VALUE:-}" ]; then
  echo "[fatal] Set TABLEAU_SERVER, TABLEAU_SITE_NAME, TABLEAU_PAT_NAME, TABLEAU_PAT_VALUE in .env" >&2
  exit 1
fi

export SERVER="$TABLEAU_SERVER"
export SITE_NAME="$TABLEAU_SITE_NAME"
export PAT_NAME="$TABLEAU_PAT_NAME"
export PAT_VALUE="$TABLEAU_PAT_VALUE"
export TRANSPORT=http
export AUTH=pat
export DANGEROUSLY_DISABLE_OAUTH=true
export PORT="${PORT_TABLEAU_MCP:-3927}"

echo "[start-tableau-mcp-local] launching @tableau/mcp-server on :${PORT} (site: ${SITE_NAME})"
exec npx -y @tableau/mcp-server@latest
