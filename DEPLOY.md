# Deploying the Rugby Australia demo to Heroku

Single dyno running one process: vanilla `@tableau/mcp-server` (via
`heroku-start.sh`), publishing the MCP endpoint at
`https://<your-app>.herokuapp.com/tableau-mcp` on Heroku's assigned
`$PORT`. This deployment does **not** run `server.js` / the Claude chat
proxy — the Salesforce LLM Gateway isn't routable from Heroku Private
Spaces, so this path only serves Tableau MCP for Claude Desktop (or
another AI tool) to point at directly. See README.html "Option 2".

---

## One-time setup

```bash
# 1. Install Heroku CLI (macOS)
brew install heroku/brew/heroku
heroku login

# 2. From the Rugby Australia project directory (cd into this repo)

# 3. Init git if the project isn't already a repo
git init
git add -A
git commit -m "initial commit: rugby-australia-tab-mcp-demo"

# 4. Create the Heroku app
heroku create rugby-australia-tab-mcp-demo         # or any unique name

# 5. Set config vars — heroku-start.sh only reads these four
heroku config:set \
  SERVER="https://<your-pod>.online.tableau.com" \
  SITE_NAME="<your-tableau-site-name>" \
  PAT_NAME="<your-tableau-pat-name>" \
  PAT_VALUE="<your-tableau-pat-value>"

# 6. Push
git push heroku main         # (use `master` if that's your branch name)

# 7. Open
heroku open
```

That's it. First deploy takes ~2-3 min while Heroku installs Node deps and downloads @tableau/mcp-server.

---

## Logs and troubleshooting

```bash
heroku logs --tail                          # live tail of the dyno
heroku ps                                   # dyno status
heroku restart                              # force a restart if wedged
```

Common issues:

- **"tableau-mcp failed to start within 40s"** — usually a bad PAT or
  unreachable SERVER. Check `heroku logs --tail` for the underlying error;
  the last 30 lines of `/tmp/tableau-mcp.log` are printed on failure.
- **Cold start delay (~5s)** — Eco dynos sleep after 30 min idle. Upgrade
  to Basic ($7/mo) if you need always-on.

---

## Sleep / cost control

Eco dyno costs $5/mo when active. To stop billing when you're not using it:

```bash
heroku ps:scale web=0        # sleep the app (still deployed, no cost)
heroku ps:scale web=1        # wake it back up
```

Or upgrade to Basic for always-on:

```bash
heroku ps:type basic
```

---

## What lives where

| Layer | Location | Auth |
|---|---|---|
| Heroku demo dyno | `https://<your-app>.herokuapp.com/tableau-mcp` | public |
| Tableau REST API | `<your-pod>.online.tableau.com` | PAT (config var) |

The dyno reaches Tableau's REST API over the public internet using your PAT.
Nothing needs to be on Salesforce's internal network — this deployment
never talks to the LLM gateway (see intro above).
