#!/usr/bin/env python3
"""
Generate two Rugby Australia demo datasources:
    data/rugby_wallabies_test_events.csv       (~6,000 chain events, ~55 Tests 2020-2025)
    data/rugby_super_rugby_events.csv          (~4,000 chain events, ~35 sampled matches 2022-2025)

Deterministic (RNG_SEED). Real teams, real venues, real fixture rhythms.
Synthetic event-level tactical data calibrated to real rugby norms.

Story arc baked into the numbers:
    * Australian Super Rugby teams: Brumbies + Reds are set-piece kings
      (scrum + lineout ~88-90% win rate), Rebels + Force struggle (~72-76%)
    * Wallabies kicking territory improved 2023-2025 under new game plan
      (~34m/kick avg vs ~29m in 2020-2022)
    * Brumbies + Waratahs generate the most tries from turnover (~26% vs
      league avg ~19%) — the pathway pattern
    * All Blacks + Springboks games have fastest ruck speed (~2.6s vs
      other opponents ~3.4s) — top-tier opposition forces tempo
"""

from __future__ import annotations
import csv
import hashlib
import random
from pathlib import Path
from datetime import date, timedelta

ROOT = Path(__file__).resolve().parent.parent
OUT_WALLABIES = ROOT / "data" / "rugby_wallabies_test_events.csv"
OUT_SUPER = ROOT / "data" / "rugby_super_rugby_events.csv"

RNG_SEED = 20260806

# ─── Wallabies opponents (real Test opponents 2020-2025) ──────────────────
WALLABIES_OPPONENTS = [
    "All Blacks", "Springboks", "Argentina",         # Rugby Championship
    "England", "Ireland", "France", "Wales", "Scotland", "Italy",   # 6N + spring tour
    "Fiji", "Georgia", "Portugal",                   # RWC + one-offs
    "Japan",                                         # RWC / test
]

# Home + away venue split. Real venues used.
WALLABIES_HOME_VENUES = [
    "Suncorp Stadium",       # Brisbane
    "Marvel Stadium",        # Melbourne (was Docklands)
    "Optus Stadium",         # Perth
    "Allianz Stadium",       # Sydney (rebuilt)
    "Accor Stadium",         # Sydney (ANZ)
    "Adelaide Oval",         # Adelaide
    "GIO Stadium",           # Canberra
]

WALLABIES_AWAY_VENUES = {
    "All Blacks":  ["Eden Park", "Sky Stadium", "Forsyth Barr Stadium"],
    "Springboks":  ["Ellis Park", "Loftus Versfeld", "DHL Stadium"],
    "Argentina":   ["Estadio Vélez Sarsfield", "Estadio Único"],
    "England":     ["Twickenham", "Allianz Stadium London"],
    "Ireland":     ["Aviva Stadium"],
    "France":      ["Stade de France", "Allianz Riviera"],
    "Wales":       ["Principality Stadium"],
    "Scotland":    ["Murrayfield"],
    "Italy":       ["Stadio Olimpico", "Artemio Franchi"],
    "Fiji":        ["ANZ Stadium Suva"],
    "Georgia":     ["Mikheil Meskhi Stadium"],
    "Portugal":    ["Estádio Nacional"],
    "Japan":       ["Ajinomoto Stadium", "Nissan Stadium"],
}

WALLABIES_COMPETITIONS = [
    "Rugby Championship",
    "July Test Series",
    "Spring Tour",
    "Bledisloe Cup",
    "One-off Test",
]

# ─── Super Rugby Pacific 2022-2025 teams ──────────────────────────────────
SUPER_RUGBY_TEAMS_AUS = ["Waratahs", "Reds", "Brumbies", "Rebels", "Western Force"]
SUPER_RUGBY_TEAMS_NZ  = ["Blues", "Chiefs", "Hurricanes", "Crusaders", "Highlanders"]
SUPER_RUGBY_TEAMS_PAC = ["Moana Pasifika", "Fijian Drua"]

SUPER_RUGBY_TEAMS = SUPER_RUGBY_TEAMS_AUS + SUPER_RUGBY_TEAMS_NZ + SUPER_RUGBY_TEAMS_PAC

SUPER_RUGBY_VENUES = {
    "Waratahs":       ["Allianz Stadium", "Leichhardt Oval"],
    "Reds":           ["Suncorp Stadium", "Ballymore"],
    "Brumbies":       ["GIO Stadium"],
    "Rebels":         ["AAMI Park"],
    "Western Force":  ["HBF Park"],
    "Blues":          ["Eden Park"],
    "Chiefs":         ["FMG Stadium Waikato"],
    "Hurricanes":     ["Sky Stadium"],
    "Crusaders":      ["Apollo Projects Stadium"],
    "Highlanders":    ["Forsyth Barr Stadium"],
    "Moana Pasifika": ["Mt Smart Stadium"],
    "Fijian Drua":    ["HFC Bank Stadium"],
}

# ─── Team-level strengths (drives story) ──────────────────────────────────

# Australian Super Rugby team strengths (0-1 scale, higher = better)
# These calibrate the story: Brumbies + Reds strong set-piece,
# Rebels + Force weaker, Waratahs + Brumbies best turnover-to-try conversion
TEAM_SET_PIECE_STRENGTH = {
    "Waratahs":       0.82,
    "Reds":           0.88,   # elite set-piece
    "Brumbies":       0.90,   # elite set-piece
    "Rebels":         0.76,
    "Western Force":  0.72,   # weakest
    "Blues":          0.86,
    "Chiefs":         0.85,
    "Hurricanes":     0.83,
    "Crusaders":      0.89,
    "Highlanders":    0.80,
    "Moana Pasifika": 0.74,
    "Fijian Drua":    0.71,
}

TEAM_RUCK_SPEED_MEAN = {
    # seconds per ruck; lower = faster tempo team
    "Waratahs":       2.9,
    "Reds":           3.1,
    "Brumbies":       3.3,   # slower, methodical set-piece side
    "Rebels":         2.8,   # fast running rugby
    "Western Force":  3.2,
    "Blues":          2.7,
    "Chiefs":         2.6,   # fastest attacking rhythm
    "Hurricanes":     2.5,
    "Crusaders":      2.8,
    "Highlanders":    3.0,
    "Moana Pasifika": 2.6,
    "Fijian Drua":    2.4,   # very fast, offloading game
}

TEAM_TURNOVER_TO_TRY_RATE = {
    # Fraction of team's tries that started from a turnover
    "Waratahs":       0.26,
    "Reds":           0.20,
    "Brumbies":       0.27,   # elite turnover conversion — the story
    "Rebels":         0.17,
    "Western Force":  0.15,
    "Blues":          0.22,
    "Chiefs":         0.25,
    "Hurricanes":     0.28,
    "Crusaders":      0.24,
    "Highlanders":    0.19,
    "Moana Pasifika": 0.20,
    "Fijian Drua":    0.31,   # unique high-turnover-to-try style
}

TEAM_KICK_METRES_MEAN = {
    "Waratahs":       31,
    "Reds":           33,
    "Brumbies":       35,
    "Rebels":         28,
    "Western Force":  29,
    "Blues":          32,
    "Chiefs":         30,
    "Hurricanes":     29,
    "Crusaders":      34,
    "Highlanders":    31,
    "Moana Pasifika": 27,
    "Fijian Drua":    26,
}

# ─── Wallabies year-on-year performance (story: improving) ────────────────

WALLABIES_KICK_METRES_BY_SEASON = {
    2020: 28,
    2021: 29,
    2022: 30,
    2023: 32,   # new game plan
    2024: 34,
    2025: 35,
}

WALLABIES_SET_PIECE_BY_SEASON = {
    2020: 0.78,
    2021: 0.79,
    2022: 0.80,
    2023: 0.84,
    2024: 0.86,
    2025: 0.87,
}

# ─── Opposition-driven tempo (All Blacks, Springboks force faster games) ──

OPPOSITION_RUCK_MULTIPLIER = {
    "All Blacks":  0.78,   # forces very fast ruck
    "Springboks":  0.82,   # physical pressure = faster clean-up
    "Argentina":   1.00,
    "England":     0.95,
    "Ireland":     0.92,
    "France":      0.90,
    "Wales":       1.05,
    "Scotland":    1.05,
    "Italy":       1.15,
    "Fiji":        0.98,
    "Georgia":     1.20,
    "Portugal":    1.20,
    "Japan":       0.90,
}

# ─── Chain start distributions ────────────────────────────────────────────

CHAIN_START_STATES = [
    ("Scrum",           0.14),
    ("Lineout",         0.24),
    ("Kickoff",         0.03),
    ("Kick Receipt",    0.22),
    ("Turnover Won",    0.24),
    ("Penalty",         0.10),
    ("Free Kick",       0.03),
]

CHAIN_ZONES = ["Own 22", "Own Half", "Midfield", "Opposition Half", "Opposition 22"]
CHAIN_ZONE_WEIGHTS = [0.18, 0.30, 0.28, 0.16, 0.08]

CHAIN_END_STATES = [
    ("Try",                    0.06),
    ("Penalty Try",            0.005),
    ("Penalty Kick",           0.05),
    ("Drop Goal",              0.008),
    ("Turnover Lost",          0.34),
    ("Kick For Territory",     0.33),
    ("Handling Error",         0.08),
    ("Knock-On",               0.09),
    ("Ball Carried Into Touch", 0.04),
]

TURNOVER_ORIGINS = ["Turnover-Own", "Set-Piece", "Kick Receipt", "Own-Restart-Loss"]

# ─── Sampling helpers ─────────────────────────────────────────────────────

def weighted(rng, pairs):
    r = rng.random(); acc = 0.0
    for v, w in pairs:
        acc += w
        if r <= acc:
            return v
    return pairs[-1][0]

def match_id(seed: str) -> int:
    return int(hashlib.sha1(seed.encode()).hexdigest()[:8], 16) % 1_000_000_000

# ─── Generate a chain given team + opposition + season context ────────────

def generate_chain(rng, chain_idx, match_id_val, season, competition, match_date,
                    venue, home_or_away, team, opposition, period_seconds_start,
                    team_set_piece, team_ruck_speed_mean, team_turnover_to_try,
                    team_kick_metres, opposition_ruck_mult):

    # Period + timing
    period = "H1" if period_seconds_start < 2400 else "H2"
    period_secs = period_seconds_start % 2400

    # Chain start
    start_state = weighted(rng, CHAIN_START_STATES)
    zone = rng.choices(CHAIN_ZONES, weights=CHAIN_ZONE_WEIGHTS, k=1)[0]

    # Set-piece result (only if chain started from Scrum/Lineout)
    set_piece_result = ""
    if start_state in ("Scrum", "Lineout"):
        p_win_clean    = team_set_piece * 0.75
        p_win_contest  = team_set_piece * 0.20
        p_stolen       = (1 - team_set_piece) * 0.55
        # remainder = "Lost" (loose ball)
        r = rng.random()
        if r < p_win_clean:
            set_piece_result = "Won Clean"
        elif r < p_win_clean + p_win_contest:
            set_piece_result = "Won Contested"
        elif r < p_win_clean + p_win_contest + p_stolen:
            set_piece_result = "Stolen"
        else:
            set_piece_result = "Lost"

    # Chain duration + phases
    if start_state == "Kick Receipt":
        phases = rng.randint(1, 4)
    elif start_state in ("Scrum", "Lineout"):
        phases = rng.randint(2, 12)
    elif start_state == "Turnover Won":
        phases = rng.randint(1, 8)
    else:
        phases = rng.randint(1, 7)

    # Ruck speed (seconds per ruck)
    if phases > 0:
        base_ruck = team_ruck_speed_mean * opposition_ruck_mult
        ruck_speed = round(max(1.5, rng.gauss(base_ruck, 0.55)), 1)
    else:
        ruck_speed = 0.0

    chain_duration = int(phases * (ruck_speed + rng.uniform(0.3, 0.9)))

    # Metres gained across chain
    metres_gained = int(max(-5, rng.gauss(phases * 3.5, 4)))
    if zone == "Own 22" and chain_duration > 30:
        metres_gained += 15  # long clearance sequence

    # Chain end state — bias by zone + set piece win + turnover start
    weights = dict(CHAIN_END_STATES)
    if zone == "Opposition 22":
        weights["Try"] *= 4.5
        weights["Penalty Try"] *= 3.0
        weights["Penalty Kick"] *= 2.5
        weights["Handling Error"] *= 0.7
    elif zone == "Opposition Half":
        weights["Try"] *= 2.0
        weights["Penalty Kick"] *= 1.8
    elif zone == "Own 22":
        weights["Kick For Territory"] *= 3.5
        weights["Try"] *= 0.3
    if start_state == "Turnover Won":
        weights["Try"] *= 1.5   # turnovers convert well
        weights["Kick For Territory"] *= 0.6
    if set_piece_result == "Won Clean":
        weights["Try"] *= 1.4
        weights["Turnover Lost"] *= 0.7
    if set_piece_result == "Stolen" or set_piece_result == "Lost":
        weights["Turnover Lost"] *= 2.5
        weights["Try"] *= 0.2

    # Renormalise
    total_w = sum(weights.values())
    end_state = weighted(rng, [(k, v/total_w) for k, v in weights.items()])

    # Kick territory metres (only if chain ended in a kick)
    kick_territory = 0
    if end_state == "Kick For Territory":
        kick_territory = int(max(5, rng.gauss(team_kick_metres, 8)))

    # Turnover origin (only if chain started as Turnover Won)
    turnover_origin = ""
    if start_state == "Turnover Won":
        turnover_origin = rng.choice(TURNOVER_ORIGINS)

    # Apply turnover-to-try correlation: for high-conversion teams, if the chain
    # starts as a turnover in the right zone, small bump to Try probability.
    # Calibrated to keep league-wide rate at ~20% not 50%.
    if start_state == "Turnover Won" and end_state != "Try":
        if zone in ("Opposition Half", "Opposition 22"):
            if rng.random() < team_turnover_to_try * 0.15:
                end_state = "Try"

    return {
        "chain_id":              f"{match_id_val}_{chain_idx:03d}",
        "match_id":              match_id_val,
        "season":                season,
        "competition":           competition,
        "match_date":            match_date.isoformat(),
        "venue":                 venue,
        "home_or_away":          home_or_away,
        "team":                  team,
        "opposition":            opposition,
        "period":                period,
        "period_seconds":        period_secs,
        "chain_start_state":     start_state,
        "chain_start_zone":      zone,
        "chain_duration_seconds": chain_duration,
        "chain_phases":          phases,
        "chain_end_state":       end_state,
        "ruck_speed_seconds":    ruck_speed if ruck_speed > 0 else "",
        "metres_gained":         metres_gained,
        "set_piece_result":      set_piece_result,
        "kick_territory_metres": kick_territory,
        "turnover_origin":       turnover_origin,
    }

# ─── Fixture generation (real-shaped, not literal) ────────────────────────

def generate_wallabies_fixtures(rng):
    """Generate ~55 Test matches across 2020-2025, real opponents, real venues."""
    fixtures = []
    for season in range(2020, 2026):
        # Rugby Championship: 6 matches (home + away vs All Blacks, Springboks, Argentina)
        for opp in ["All Blacks", "Springboks", "Argentina"]:
            # Home leg
            fixtures.append({
                "season": season, "competition": "Rugby Championship",
                "opposition": opp, "home_or_away": "Home",
                "match_date": date(season, 8 if opp == "All Blacks" else 9,
                                    rng.randint(1, 28)),
                "venue": rng.choice(WALLABIES_HOME_VENUES),
            })
            # Away leg
            fixtures.append({
                "season": season, "competition": "Rugby Championship",
                "opposition": opp, "home_or_away": "Away",
                "match_date": date(season, 8 if opp == "All Blacks" else 9,
                                    rng.randint(1, 28)),
                "venue": rng.choice(WALLABIES_AWAY_VENUES[opp]),
            })
        # July Test Series: 3 home Tests vs a touring nation
        touring = rng.choice(["England", "Ireland", "France", "Wales", "Scotland"])
        for _ in range(3):
            fixtures.append({
                "season": season, "competition": "July Test Series",
                "opposition": touring, "home_or_away": "Home",
                "match_date": date(season, 7, rng.randint(1, 28)),
                "venue": rng.choice(WALLABIES_HOME_VENUES),
            })
    return fixtures

def generate_super_rugby_fixtures(rng):
    """Generate ~35 sampled Super Rugby Pacific matches 2022-2025."""
    fixtures = []
    for season in range(2022, 2026):
        # Sample 8-10 matches per season involving Australian teams
        matches_this_season = rng.randint(8, 10)
        for _ in range(matches_this_season):
            aus_team = rng.choice(SUPER_RUGBY_TEAMS_AUS)
            opp = rng.choice([t for t in SUPER_RUGBY_TEAMS if t != aus_team])
            home = rng.random() < 0.5
            team, opposition = (aus_team, opp)
            venue = rng.choice(SUPER_RUGBY_VENUES[aus_team]) if home \
                    else rng.choice(SUPER_RUGBY_VENUES[opp])
            fixtures.append({
                "season": season, "competition": "Super Rugby Pacific",
                "team": team, "opposition": opposition,
                "home_or_away": "Home" if home else "Away",
                "match_date": date(season, rng.randint(2, 6), rng.randint(1, 28)),
                "venue": venue,
            })
    return fixtures

# ─── Main generators ──────────────────────────────────────────────────────

def generate_wallabies_events(rng):
    rows = []
    fixtures = generate_wallabies_fixtures(rng)
    for fx in fixtures:
        mid = match_id(f"wallabies_{fx['season']}_{fx['opposition']}_{fx['match_date']}_{fx['venue']}")
        # ~110 chains per Test
        num_chains = rng.randint(95, 130)
        opp_mult = OPPOSITION_RUCK_MULTIPLIER.get(fx["opposition"], 1.0)
        # Wallabies parameters vary by season
        wallabies_kick = WALLABIES_KICK_METRES_BY_SEASON[fx["season"]]
        wallabies_sp = WALLABIES_SET_PIECE_BY_SEASON[fx["season"]]
        wallabies_ruck = 2.9  # constant, gets modified by opposition
        wallabies_ttr = 0.22
        period_secs = 0
        for i in range(num_chains):
            row = generate_chain(rng, i+1, mid, fx["season"], fx["competition"],
                                 fx["match_date"], fx["venue"], fx["home_or_away"],
                                 "Wallabies", fx["opposition"], period_secs,
                                 wallabies_sp, wallabies_ruck, wallabies_ttr,
                                 wallabies_kick, opp_mult)
            rows.append(row)
            period_secs += rng.randint(15, 45)
            if period_secs >= 4800:
                period_secs = 0
    return rows

def generate_super_rugby_events(rng):
    rows = []
    fixtures = generate_super_rugby_fixtures(rng)
    for fx in fixtures:
        mid = match_id(f"super_{fx['season']}_{fx['team']}_{fx['opposition']}_{fx['match_date']}")
        num_chains = rng.randint(95, 130)
        opp_mult = 1.0  # domestic Super Rugby less variable
        team = fx["team"]
        team_sp = TEAM_SET_PIECE_STRENGTH[team]
        team_ruck = TEAM_RUCK_SPEED_MEAN[team]
        team_ttr = TEAM_TURNOVER_TO_TRY_RATE[team]
        team_kick = TEAM_KICK_METRES_MEAN[team]
        period_secs = 0
        for i in range(num_chains):
            row = generate_chain(rng, i+1, mid, fx["season"], fx["competition"],
                                 fx["match_date"], fx["venue"], fx["home_or_away"],
                                 team, fx["opposition"], period_secs,
                                 team_sp, team_ruck, team_ttr, team_kick, opp_mult)
            rows.append(row)
            period_secs += rng.randint(15, 45)
            if period_secs >= 4800:
                period_secs = 0
    return rows

# ─── Write CSVs ───────────────────────────────────────────────────────────

def write_csv(path: Path, rows: list[dict]):
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    print(f"[done] wrote {len(rows):>5} rows -> {path.relative_to(ROOT)}")

def main() -> int:
    rng = random.Random(RNG_SEED)
    wallabies = generate_wallabies_events(rng)
    write_csv(OUT_WALLABIES, wallabies)

    rng2 = random.Random(RNG_SEED + 1)
    super_rugby = generate_super_rugby_events(rng2)
    write_csv(OUT_SUPER, super_rugby)
    return 0

if __name__ == "__main__":
    import sys
    sys.exit(main())
