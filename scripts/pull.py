#!/usr/bin/env python3
"""Pull one alliance from the Last Z Radar API and save it for the tracker site.

Writes:
  data/latest.json            newest pull, full detail (squads, alliance info)
  data/snapshots/<day>.json   one snapshot per game day, taken just after reset
  data/members/<uid>.json     each member's own history, one entry per game day
  data/index.json             list of snapshot days

A game day runs from reset (02:00 UTC) to the next reset. The scheduled run at
~02:05 UTC saves the snapshot for the day that just started. Manual runs only
refresh latest.json ("today so far"), unless SAVE_SNAPSHOT=1 or no snapshot
exists for today yet.

Environment:
  LASTZ_API_KEY   lz_... key from api.lastzradar.com/account (GitHub secret)
  SAVE_SNAPSHOT   1 to force saving today's snapshot
"""
import json, os, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
API = "https://api.lastzradar.com/v1"
UA = "last-z-live-tracker/1.0 (alliance tracker; github.com/Rustedspirit)"
RESET_HOUR_UTC = 2


def get(path, key, fresh=True, tries=4):
    url = f"{API}{path}" + ("?fresh=1" if fresh else "")
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {key}", "User-Agent": UA, "Accept": "application/json"})
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            body = e.read().decode(errors="replace")[:300]
            if e.code == 429:
                wait = int(e.headers.get("Retry-After") or 10)
                if "daily_limit" in body:
                    sys.exit(f"Daily API limit reached: {body}")
                print(f"  429, waiting {wait}s", file=sys.stderr)
                time.sleep(min(wait, 60))
                continue
            if e.code in (502, 503, 504) and fresh:
                print(f"  {e.code} on fresh update, using stored copy", file=sys.stderr)
                return get(path, key, fresh=False, tries=tries)
            if e.code == 404:
                return None
            raise SystemExit(f"API error {e.code} on {path}: {body}")
        except urllib.error.URLError as e:
            print(f"  network error {e}, retrying", file=sys.stderr)
            time.sleep(5)
    raise SystemExit(f"Gave up on {path}")


def top_hero(squads):
    best = None
    for s in squads or []:
        for h in s.get("heroes") or []:
            if h.get("power") and (best is None or h["power"] > best["power"]):
                best = h
    return {"name": best.get("name"), "power": best.get("power"), "level": best.get("level")} if best else None


def slim_squads(squads):
    out = []
    for s in squads or []:
        out.append({
            "power": s.get("power"), "strongest": s.get("strongest"), "seen_at": s.get("seen_at"),
            "troops": s.get("troops"), "troops_max": s.get("troops_max"),
            "troop_types": [{k: t.get(k) for k in ("name", "tier", "count")} for t in s.get("troop_types") or []],
            "heroes": [{k: h.get(k) for k in ("name", "level", "rank", "power")} for h in s.get("heroes") or []],
        })
    return out


def record(m, p):
    """Merge the alliance member row (m) with the full player answer (p)."""
    p = p or {}
    pbs = p.get("power_by_source") or {}
    return {
        "uid": str(m["uid"]), "name": p.get("name") or m.get("name"),
        "rank": m.get("rank"), "office": m.get("office") or None,
        "hq": p.get("hq_level", m.get("hq_level")),
        "power": p.get("power", m.get("power")), "max_power": p.get("max_power"),
        "kills": p.get("kills", m.get("kills")),
        "hero": pbs.get("heroes"), "build": pbs.get("buildings"), "research": pbs.get("science"),
        "troops": pbs.get("army"), "vehicle": pbs.get("vehicle"),
        "lost": p.get("troops_lost"), "won": p.get("battles_won"), "blost": p.get("battles_lost"),
        "scouts": p.get("scouts"), "vip": p.get("vip"), "likes": p.get("likes"),
        "x": m.get("x", p.get("x")), "y": m.get("y", p.get("y")),
        "joined_at": m.get("joined_at"),
    }


def fetch_state(state):
    """State overview (President, court, stats, top lists) from the public Last Z Radar
    state page. Not part of their API, so it's fetched once a day and failures are ignored."""
    req = urllib.request.Request(f"https://lastzradar.com/api/state/{state}", headers={"User-Agent": UA, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except Exception as e:  # noqa: BLE001
        print(f"  state info not available ({e}); keeping the last copy", file=sys.stderr)
        return None


def game_day(now):
    return (now - timedelta(hours=RESET_HOUR_UTC)).date().isoformat()


def main():
    key = os.environ.get("LASTZ_API_KEY", "").strip()
    if not key:
        sys.exit("LASTZ_API_KEY is not set (add it as a GitHub Actions secret)")
    cfg = json.loads((DATA / "config.json").read_text())
    state, tag = cfg["state"], cfg["tag"]

    now = datetime.now(timezone.utc)
    day = game_day(now)
    if os.environ.get("ONLY_IF_MISSING") == "1" and (DATA / "snapshots" / f"{day}.json").exists():
        print(f"Snapshot for {day} already saved by an earlier run; nothing to do")
        return
    print(f"Pulling [{tag}] in state {state} for game day {day}")

    a = get(f"/alliances/{state}/{urllib.parse.quote(tag)}", key)
    if not a or not a.get("members"):
        sys.exit("Alliance not found or has no members — check state and tag in data/config.json")

    members, latest = [], []
    for i, m in enumerate(a["members"], 1):
        p = get(f"/players/{m['uid']}", key)
        r = record(m, p)
        members.append(r)
        latest.append({**r,
            "country": (p or {}).get("country"), "playing_since": (p or {}).get("playing_since"),
            "previous_names": (p or {}).get("previous_names") or [], "shield": (p or {}).get("shield"),
            "skin": (p or {}).get("skin"), "location": (p or {}).get("location"),
            "seen_on_map_at": (p or {}).get("seen_on_map_at"), "avatar": (p or {}).get("avatar"),
            "top_hero": top_hero((p or {}).get("squads")), "squads": slim_squads((p or {}).get("squads")),
            "updated_at": (p or {}).get("updated_at"),
            "state_ranks": [{k: r.get(k) for k in ("board", "label", "pos", "value")} for r in (p or {}).get("ranks") or []],
        })
        if i % 10 == 0:
            print(f"  {i}/{len(a['members'])}")
        time.sleep(0.4)

    alliance = {k: a.get(k) for k in ("id", "tag", "name", "server", "power", "member_count", "max_members",
                                       "leader", "language", "country", "gift_level", "founded_at", "ranks", "notice", "intro")}
    taken = now.isoformat(timespec="seconds")
    quota = (a.get("quota") or {})

    (DATA / "snapshots").mkdir(parents=True, exist_ok=True)
    (DATA / "members").mkdir(parents=True, exist_ok=True)
    json.dump({"day": day, "taken_at": taken, "alliance": alliance, "members": latest, "quota": quota},
              open(DATA / "latest.json", "w"), ensure_ascii=False, separators=(",", ":"))

    index_path = DATA / "index.json"
    index = json.loads(index_path.read_text()) if index_path.exists() else {"days": []}
    snap_path = DATA / "snapshots" / f"{day}.json"
    save = os.environ.get("SAVE_SNAPSHOT") == "1" or not snap_path.exists()
    if save:
        json.dump({"day": day, "taken_at": taken, "alliance": {"power": alliance["power"], "member_count": alliance["member_count"]},
                   "members": members}, open(snap_path, "w"), ensure_ascii=False, separators=(",", ":"))
        index["days"] = sorted(set(index["days"]) | {day})
        for r in members:
            mp = DATA / "members" / f"{r['uid']}.json"
            hist = json.loads(mp.read_text()) if mp.exists() else {"uid": r["uid"], "entries": []}
            entry = {"day": day, **{k: v for k, v in r.items() if k not in ("uid", "x", "y", "joined_at")}}
            hist["entries"] = [e for e in hist["entries"] if e["day"] != day] + [entry]
            hist["entries"].sort(key=lambda e: e["day"])
            hist["name"] = r["name"]
            json.dump(hist, open(mp, "w"), ensure_ascii=False, separators=(",", ":"))
        print(f"Saved snapshot {snap_path.name}")
    else:
        print("Snapshot for today already exists; refreshed latest.json only")
    st = fetch_state(state)
    if st:
        st["fetched_at"] = taken
        json.dump(st, open(DATA / "state.json", "w"), ensure_ascii=False, separators=(",", ":"))
        if save:
            hp = DATA / "state_history.json"
            sh = json.loads(hp.read_text()) if hp.exists() else {"entries": []}
            stats = st.get("stats") or {}
            ours = next((a for a in st.get("top_alliances") or [] if a.get("abbr") == tag), None)
            entry = {"day": day, "commanders": stats.get("commanders"), "active": stats.get("active"), "alliances": stats.get("alliances"),
                     "avg_hq": stats.get("avg_hq"), "strength": st.get("strength"), "president": (st.get("king") or {}).get("name"),
                     "our_pos": ours and ours.get("pos")}
            sh["entries"] = [e for e in sh["entries"] if e["day"] != day] + [entry]
            sh["entries"].sort(key=lambda e: e["day"])
            json.dump(sh, open(hp, "w"), ensure_ascii=False, separators=(",", ":"))
        print("Saved state info")

    index["updated_at"] = taken
    json.dump(index, open(index_path, "w"), indent=1)
    print(f"Done: {len(members)} members, quota {quota.get('used')}/{quota.get('limit')}")


if __name__ == "__main__":
    main()
