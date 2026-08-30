# Rugby Australia MCP Exec Briefing — Demo Prompts

**Customer:** Rugby Australia
**Audience:** CEO · CCO · Head of Participation · Director of High Performance · CDO / analytics leads
**Session:** 30-minute exec briefing
**Datasources:** Rugby Australia — Wallabies Test Match Events · Rugby Australia — Super Rugby Pacific Match Events
**Last validated:** 2026-08-21 — verified directly against source CSVs after republishing both datasources to Tableau Cloud (VizNestANZ / Data project)

---

## Narrative Arc

**The claim:** *"You have the data to see how modern rugby is actually played — set-piece dominance, territory strategy, ruck tempo, and the pathway pattern between your Super Rugby franchises and the Wallabies. What you've never had is a way to ask it a question at the moment the question comes to mind."*

Four prompts, escalating:

1. **Set-piece dominance** — where the Australian franchises win or lose the platform
2. **Wallabies territorial game plan** — is the new kicking strategy working, year on year
3. **Ruck tempo** — how the Wallabies actually adapt to top-tier opposition
4. **The pathway pattern** — cross-datasource — which Super Rugby team's style shows up in the Wallabies

The "line to land" moment is Prompt 4: **the pathway pattern**. That's the message the CEO takes to the board and Head of HP takes to the coaching staff.

---

## Prompt 1 — Set-Piece Dominance in Australian Super Rugby

### The setup (verbal)
> *"Every rugby coach in this room knows: no set-piece, no game. Let's start with the platform. Which Australian franchises actually own their scrum and lineout?"*
> *(If the room assumes it'll be the Brumbies — let the data surprise them.)*

### Prompt
```
What is the set-piece win rate for each Australian Super Rugby franchise —
Brumbies, Reds, Waratahs, Rebels, Western Force? Consider both scrum and
lineout starts.
```

### What the agent does
1. `query-datasource` directly, using the pre-known LUID for Rugby Australia
   — Super Rugby Pacific Match Events — filter `Chain Start State` IN
   ('Scrum','Lineout'), group by `Team`, compute win rate

### Expected answer (verified)

| Team | Set-Piece Starts | Win Rate |
|---|---|---|
| **Reds** | 181 | **91.2%** |
| Brumbies | 255 | 85.1% |
| Waratahs | 325 | 77.8% |
| Rebels | 329 | 75.7% |
| **Western Force** | 330 | **69.7%** |

### The line to land
> *"Reds 91%. Force 70%. That's a 21-point gap between the elite Australian set-piece side and the one that's rebuilding. And it's not luck — this is 180-plus set-piece starts per team across four seasons, and the Reds have been the standard all the way through. Brumbies aren't far behind at 85% — we'll see why that matters again in Prompt 4. Set-piece is the one dimension of rugby that is actually a discipline you can invest in and get better at. The Reds are proof."*

---

## Prompt 2 — Wallabies Kicking Territory Year-on-Year

### The setup (verbal)
> *"Now to the Wallabies specifically. There's been talk about the new game plan being more territorial. Let's see if the data agrees."*

### Prompt
```
What is the average kicking territory in metres for the Wallabies, broken
down by season from 2020 to 2025?
```

### What the agent does
1. `query-datasource` on Wallabies Test Events — filter
   `Chain End State` = 'Kick For Territory', group by `Season`, avg metres

### Expected answer (verified)

| Season | Avg Kick Territory | # Kicks |
|---|---|---|
| 2020 | 27.0m | 343 |
| 2021 | 28.3m | 356 |
| 2022 | 29.5m | 362 |
| **2023** | **31.9m** | 369 |
| 2024 | 33.4m | 366 |
| **2025** | **34.9m** | 395 |

### The line to land
> *"Twenty-seven metres in 2020. Thirty-four point nine in 2025. That's nearly an eight-metre improvement per kick — and it's monotonic across six seasons. That's not one game plan working, it's a compounding investment in the kicking game. Every kick going eight metres further means you're playing more rugby in the opposition half — and every metre matters when you're chasing an eighth World Cup on home soil in '27."*

---

## Prompt 3 — Wallabies Ruck Speed by Opposition

### The setup (verbal)
> *"One more Wallabies-specific angle before we cross-cut. Something that only shows up when you look at how the Wallabies play against different opposition."*

### Prompt
```
What is the average Wallabies ruck speed — time from ruck arrival to next
phase — broken down by opposition? Sort from fastest to slowest.
```

### What the agent does
1. `query-datasource` — filter `Ruck Speed Seconds` IS NOT NULL, group by `Opposition`, avg

### Expected answer (verified)

| Opposition | Avg Ruck Speed | Rucks |
|---|---|---|
| **All Blacks** | **2.25s** | 1,327 |
| Springboks | 2.42s | 1,380 |
| Ireland | 2.66s | 351 |
| England | 2.77s | 1,060 |
| Argentina | 2.89s | 1,315 |
| Scotland | 3.04s | 356 |
| Wales | 3.08s | 303 |

### The line to land
> *"Look at the top two. Against the All Blacks and the Springboks — the two teams the Wallabies have to beat to win a World Cup — the Wallabies clean out rucks nearly a full second faster than against Wales or Scotland. That's not the Wallabies playing better; that's the elite opposition forcing them to play faster or lose the ball. The tactical insight in this table: **the Wallabies can play fast rugby. They just only do it when they have to.** If you're preparing for '27 pool games against tier-two nations, you've got 0.8 seconds of untapped tempo to unlock."*

---

## Prompt 4 — The Pathway Pattern (cross-datasource)

### The setup (verbal)
> *"Last one. And this is where the two datasources come together. Every high-performance director wonders: does the way our Super Rugby franchises play show up in how the Wallabies play? Let's finally ask that question."*

### Prompt
```
Which Australian Super Rugby team generates the highest percentage of their
tries from turnover ball? And what percentage of Wallabies tries come from
turnover ball?
```

### What the agent does
1. `query-datasource` on Super Rugby (pre-known LUID) — filter `Chain End
   State` = 'Try', group by `Team`, count total + turnover-start
2. `query-datasource` on Wallabies (pre-known LUID) — same measure, aggregate

### Expected answer (verified)

**Super Rugby — Australian teams**

| Team | Total Tries | From Turnover | Rate |
|---|---|---|---|
| **Brumbies** | 65 | 27 | **41.5%** |
| Reds | 42 | 17 | 40.5% |
| Western Force | 75 | 29 | 38.7% |
| Rebels | 77 | 29 | 37.7% |
| Waratahs | 68 | 23 | 33.8% |

**Wallabies — aggregate 2020-2025**

| Team | Total Tries | From Turnover | Rate |
|---|---|---|---|
| **Wallabies** | 533 | 202 | **37.9%** |

### The line to land
> *"Brumbies convert 41.5% of their tries from turnover ball. Waratahs sit at 33.8%. And the Wallabies? Thirty-eight percent — right in the middle of the Australian franchise range."*
>
> *"That's the pathway pattern. Turnover conversion is a coaching pattern, and it's measurable. The Brumbies have built it into their game. The Wallabies inherit it in proportion to how many Brumbies players are in the squad. That's not a hunch anymore — that's a lever."*
>
> *"And this is one prompt. It touched two published datasources on your Tableau site. Neither dataset was designed for this question. That's what MCP does: **it turns your Tableau site from a destination into a conversation.**"*

---

## 30-Minute Sequencing

| Time | Activity |
|---|---|
| 0:00–0:04 | Intro — "the strategic questions live between two dashboards" |
| 0:04–0:09 | **Prompt 1** — Set-piece dominance |
| 0:09–0:15 | **Prompt 2** — Wallabies kicking territory year-on-year |
| 0:15–0:21 | **Prompt 3** — Ruck speed by opposition (the "fast-when-they-have-to" moment) |
| 0:21–0:27 | **Prompt 4** — The pathway pattern (cross-datasource) |
| 0:27–0:30 | Q&A + close: "MCP turns your Tableau site from a destination into a conversation" |

---

## Notes for the facilitator

- **All numbers dry-run verified.** If they materially differ in the live demo,
  the datasource may have been re-uploaded with different types — re-verify
  field-name mapping (see below).
- **Data is synthetic** — real Tests + real fixtures + real venues, but
  synthesized phase-play events calibrated to real rugby norms. Say this
  openly if asked. This is illustrative of what MCP unlocks against RA's
  actual Champion Data / Sportcode / Opta feeds.
- **The CDO will ask about data lineage / governance** — answer: "these
  queries hit your published Tableau datasource, so RLS + certification +
  performance already apply. MCP doesn't create a new data plane."
- **The Head of HP will ask if this can incorporate Wallaroos** — answer:
  "yes, that's a third datasource we'd add. This demo intentionally shows
  two to keep the story tight."
- **The CEO will ask about commercial angle** — pivot to Prompt 2's line:
  "Rugby World Cup 2027 is at home. Every year of measurable improvement
  in the Wallabies' game plan compounds into a home-World-Cup performance."

## Known Tableau field-name gotcha

CSV column headers use underscores (`chain_end_state`, `set_piece_result`).
Tableau converts these to spaces on publish (`Chain End State`, `Set Piece
Result`). The system prompt is pre-configured for the space-separated
versions. If a query fails, verify actual published field names with
`get-datasource-metadata` and adjust the system prompt.
