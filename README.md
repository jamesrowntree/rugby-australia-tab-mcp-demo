# Rugby Australia — Tableau MCP Demo

**Solution Engineering Demo**

_A workshop demo built for an exec briefing at Rugby Australia — 30 minutes, mixed audience (CEO · CCO · Head of Participation · Director of High Performance · CDO). The story is "the strategic questions about rugby live between two dashboards — MCP turns your Tableau site from a destination into a conversation."_

A styled HTML version of this doc is also available at [`README.html`](./README.html).

Four scripted prompts across two Tableau datasources:

1. **Set-Piece Dominance** — Reds 91% vs Force 70% across Australian Super Rugby franchises (Brumbies close behind at 85%)
2. **Wallabies Kicking Territory** — 27.5m (2020) → 34.5m (2025), the territorial game plan measured
3. **Ruck Speed by Opposition** — All Blacks 2.26s vs Wales 3.09s (0.8s gap — the Wallabies play fast when they have to)
4. **The Pathway Pattern** _(cross-datasource)_ — Brumbies convert 41% of tries from turnover ball; Wallabies aggregate at 38%. Coaching pattern is measurable.

Full facilitator script: [`demo-prompts.md`](./demo-prompts.md).

---

## What's in this repo

| Path | Purpose |
| --- | --- |
| `scripts/generate_rugby_data.py` | Deterministic Python generator for the two datasources. Uses `RNG_SEED=20260806` — regenerate any time. |
| `data/rugby_wallabies_test_events.csv` | ~6,000 phase-play chains across ~55 Wallabies Tests, 2020–2025. Real fixtures + opponents + venues, synthetic tactical events. |
| `data/rugby_super_rugby_events.csv` | ~3,700 chains across ~35 sampled Super Rugby Pacific matches, 2022–2025. Australian franchises vs NZ + Pacific opposition. |
| `system-prompt.js` | Locks the demo agent to the two datasources with pre-verified space-separated field names + 4-prompt guide. |
| `demo-prompts.md` | Facilitator script — verbal setups, exact prompts, expected answer tables, lines to land. |
| `showcase-website.html` | Rugby Australia-branded custom UI (gold + green, 4 prompt chips, story cards). |
| `agent-loop.js` / `server.js` | Node.js chat proxy that connects the browser UI to Claude + tableau-mcp. Runs on `localhost:3928` locally. |
| `Procfile` / `heroku-start.sh` / `app.json` | Heroku scaffolding. Currently deploys vanilla `@tableau/mcp-server`. |
| `PUBLISH.md` / `DEPLOY.md` | Step-by-step for publishing CSVs to Tableau + Heroku deploy. |

Data is fully synthetic — real fixtures + venues, synthesized event data calibrated to modern rugby norms. There are no real Rugby Australia records in this repository.

---

## Two ways to run the demo

### Option 1 — Local custom UI (used for the workshop itself)

Runs the branded Rugby AU landing page + chat interface on `localhost:3928`.

```
# Terminal 1 — start local tableau-mcp on :3927 (PAT auth, reads .env)
./start-tableau-mcp-local.sh

# Terminal 2 — start Rugby AU demo server on :3928
node server.js
```

Open [http://localhost:3928](http://localhost:3928). Click the four prompt chips.

Requires `.env` (LLM gateway creds + Tableau PAT) — not committed. See `.env.example`.

#### Analytics AI Assistant panel

The slide-out chat panel's header shows two badges alongside the live MCP connection status — both reflect the real backend, not placeholders:

- **Tableau Cloud · `<site>`** — the Tableau Cloud site the local `@tableau/mcp-server` is authenticated against (`TABLEAU_SITE_NAME` in `.env`).
- **`<model>` · LLM Gateway** — the Claude model (`CLAUDE_MODEL`) in use, reached via a configurable LLM gateway (see `.env.example`).

These two strings are currently hardcoded in `showcase-website.html`'s `.chat-badges` row — update them there if you swap sites or models for a client build.

Each of the four prompt chips also carries a **"View in Tableau ↗"** link to its matching published view (see `system-prompt.js`'s `STANDARD_QUESTION_VIEWS`, served via `GET /api/standard-question-views`). For a client-specific bundle, override any of the four links without touching code by setting these in `.env`:

```
TABLEAU_VIEW_SETPIECE_URL=
TABLEAU_VIEW_TERRITORY_URL=
TABLEAU_VIEW_RUCKSPEED_URL=
TABLEAU_VIEW_PATHWAYPATTERN_URL=
```

Unset vars fall back to the URLs baked into `system-prompt.js`.

### Option 2 — Externally hosted

_This demo can also be deployed to an external hosting platform (e.g. Heroku, Railway) so it's reachable without running anything locally. See `DEPLOY.md` for a walkthrough of one such setup._

---

## Regenerating the data

```
python3 scripts/generate_rugby_data.py
```

Edit `TEAM_SET_PIECE_STRENGTH`, `TEAM_RUCK_SPEED_MEAN`, `TEAM_TURNOVER_TO_TRY_RATE`, or `TEAM_KICK_METRES_MEAN` in the generator to adjust story numbers. Change `RNG_SEED` for a fresh layout.

Then re-publish both CSVs to Tableau (delete-and-replace).

---

## Publishing to Tableau

Full walkthrough: [`PUBLISH.md`](./PUBLISH.md). Short version:

1. Sign into your Tableau Cloud site
2. Publish both CSVs — **exact names, em-dashes not hyphens**:
   - `Rugby Australia — Wallabies Test Match Events`
   - `Rugby Australia — Super Rugby Pacific Match Events`
3. Verify field types (dates as Date, numeric fields as Number)
4. System prompt is pre-configured for space-separated field names Tableau produces on publish (e.g. `Chain Start Zone`, not `chain_start_zone`)
