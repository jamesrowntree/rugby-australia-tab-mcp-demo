#!/usr/bin/env bash
# Heroku dyno entrypoint — vanilla @tableau/mcp-server deployment.
#
# What this deploys: the official Tableau MCP server as a public HTTP endpoint
# at https://<your-app>.herokuapp.com/tableau-mcp
#
# AI tools (Claude Desktop, Claude web, Cursor, ChatGPT, Slack Claude) point
# their MCP configuration at that URL. The tool talks to Tableau via this
# server, using the PAT credentials configured below.
#
# Required Heroku config vars:
#   SERVER              https://<pod>.online.tableau.com
#   SITE_NAME           your Tableau site name (segment after /t/ in URLs)
#   PAT_NAME            Personal Access Token name
#   PAT_VALUE           Personal Access Token secret

set -euo pipefail

if [ -z "${SERVER:-}" ] || [ -z "${SITE_NAME:-}" ] || [ -z "${PAT_NAME:-}" ] || [ -z "${PAT_VALUE:-}" ]; then
  echo "[fatal] tableau-mcp config missing. Set SERVER, SITE_NAME, PAT_NAME, PAT_VALUE in Heroku config vars." >&2
  exit 1
fi

# Heroku assigns PORT dynamically. @tableau/mcp-server reads PORT by default,
# so this just works.
export TRANSPORT=http
export AUTH=pat
export DANGEROUSLY_DISABLE_OAUTH=true

echo "[heroku-start] launching @tableau/mcp-server on :${PORT}"
exec npx -y @tableau/mcp-server@latest
