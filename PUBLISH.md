# Rugby Australia MCP Demo — Publish & Launch Walkthrough

Everything you need to go from the files in this project to a live demo
you can run in a browser. Roughly 15 minutes end-to-end.

---

## What was generated

- **`data/rugby_wallabies_test_events.csv`** — ~6,000 phase-play chain events
  across ~55 Wallabies Tests, 2020–2025. Real fixtures, real venues, real
  opponents (All Blacks, Springboks, Ireland, France, etc.), synthetic
  event data calibrated to modern rugby norms.
- **`data/rugby_super_rugby_events.csv`** — ~3,700 chain events across
  ~35 sampled Super Rugby Pacific matches, 2022–2025. Real 5 Australian
  franchises (Waratahs, Reds, Brumbies, Rebels, Western Force) + NZ/Fijian
  opposition, real venues, synthetic events.
- **`system-prompt.js`** — locks the agent to the two datasources with
  pre-verified field names (spaces, not underscores) and 4-prompt guide.
- **`demo-prompts.md`** — facilitator script with all numbers dry-run
  verified.
- **`showcase-website.html`** — Rugby Australia-branded (gold + green)
  landing page with 4 prompt chips wired to the agent.

---

## Step 1 — Publish the two CSVs to Tableau (~5 min)

Sign into your Tableau Cloud site (the pod/site your PAT has access to —
e.g. `TABLEAU_SERVER` / `TABLEAU_SITE_NAME` from `.env`).

### Datasource 1 — Wallabies Test Events

- **New → Published Data Source → Upload from computer**
- Select `data/rugby_wallabies_test_events.csv` (from this repo)
- On the authoring page, rename the datasource **exactly** to:

  > `Rugby Australia — Wallabies Test Match Events`

  ⚠ That's an **em-dash** (`—`), not a hyphen. Copy that name from this
  file so you get the exact character.
- Verify types before publishing:
  - `match_date` → **Date**
  - `season`, `period_seconds`, `chain_duration_seconds`, `chain_phases`,
    `metres_gained`, `kick_territory_metres`, `match_id` → **Number**
  - `ruck_speed_seconds` → **Number** (Decimal)
  - Others → String (auto-detected)
- **Publish**

### Datasource 2 — Super Rugby Pacific Events

- **New → Published Data Source → Upload from computer**
- Select `data/rugby_super_rugby_events.csv` (from this repo)
- Rename **exactly** to:

  > `Rugby Australia — Super Rugby Pacific Match Events`

- Verify types (same as Datasource 1)
- **Publish**

### Field-name gotcha (important)

The CSVs use `snake_case_underscores`. Tableau converts those to
`Space Separated Title Case` on publish. The system prompt is
pre-configured for the space-separated versions.

If a query fails after publishing, run this prompt against the demo to
verify actual field names:

```
List the exact field names in both datasources by calling
get-datasource-metadata on each. Do not query data.
```

If names differ from the system prompt, update `system-prompt.js`
accordingly.

---

## Step 2 — Start the local demo (~2 min)

### Terminal 1 — Local tableau-mcp

Starts `@tableau/mcp-server` on :3927, PAT auth, reading `.env`:

```bash
./start-tableau-mcp-local.sh
```

Wait for `launching @tableau/mcp-server on :3927`.

### Terminal 2 — Rugby Australia demo server

```bash
node server.js
```

Wait for `Server running → http://localhost:3928` and `MCP connected — 21
tools available`.

The Rugby AU demo is now at **http://localhost:3928**.

---

## Step 3 — Dry-run the four prompts (~5 min)

Open http://localhost:3928 in your browser. Click "Open AI Assistant" or
use the floating chat button.

1. **Set-Piece Dominance** — Reds 91%, Brumbies 85%, Waratahs 78%, Rebels 76%, Force 70%
2. **Wallabies Territory** — 27.0m (2020) → 34.9m (2025), monotonic upward
3. **Ruck Tempo** — All Blacks 2.25s (fastest), Wales 3.08s (slowest)
4. **Pathway Pattern** — Brumbies 41.5% turnover→try, Wallabies 37.9%

If any prompt returns materially different numbers, either:
- The datasource didn't publish cleanly (regenerate CSVs and re-publish)
- Field names differ from expected (see field-name gotcha above)
- LLM gateway token has rotated (refresh via devbar)

---

## Step 4 — Optional: deploy to Heroku (~10 min)

See [DEPLOY.md](DEPLOY.md). Short version:

```bash
brew install heroku/brew/heroku
heroku login
git init && git add -A && git commit -m "initial"
heroku create rugby-australia-tab-mcp-demo

heroku config:set \
  SERVER="https://<your-pod>.online.tableau.com" \
  SITE_NAME="<your-tableau-site-name>" \
  PAT_NAME="claude-mcp" \
  PAT_VALUE="<your-tableau-pat-secret>"

git push heroku main
heroku open
```

---

## Refreshing the LLM gateway token when it rotates

Only needed for the local demo server (`server.js`) — the Heroku
deployment (Step 4) never calls the LLM gateway, so there's nothing to
refresh there.

```bash
NEW_TOKEN=$(devbar plugin data llmgw gateway-token --json | \
  python3 -c "import json,sys; print(json.load(sys.stdin)['full'])")

sed -i '' "s|^ANTHROPIC_AUTH_TOKEN=.*|ANTHROPIC_AUTH_TOKEN=$NEW_TOKEN|" .env
```

---

## What to say if asked about the data

The data is **synthetic** — real Wallabies Tests, real Super Rugby
franchises, real venues, but synthesized event-level phase-play data
calibrated to modern rugby norms. Say this openly if asked. The demo
illustrates what MCP unlocks against Rugby Australia's actual Champion
Data / Opta / Sportcode feeds.

---

## Regenerating the data

To tweak parameters (adjust team strengths, add more seasons, change
opposition mix):

1. Edit `scripts/generate_rugby_data.py`
2. Change `RNG_SEED` for a fresh random layout, or keep for deterministic
3. Run: `python3 scripts/generate_rugby_data.py`
4. Re-publish CSVs to Tableau (delete-and-replace)
5. Re-verify prompt numbers with a dry-run
