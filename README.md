# Last Z live tracker

A live tracker for one Last Z alliance ([0ATH] UNBRØKEN, state 273). It has four views:

- **Ranking**: every stat, highest first, as of any day, with the change since any earlier day
- **Changes**: every member's gains by week, by day or over a date range, for 15 stats
- **Members**: leadership and the full member list
- **Member pages**: overview, power breakdown, squads and a day-by-day history

Data comes from the [Last Z Radar API](https://api.lastzradar.com/docs).

## How it works

- `.github/workflows/pull.yml` runs every day at **02:05 UTC**, just after the game's reset (1:05 pm Sydney in daylight saving, 12:05 pm otherwise).
- `scripts/pull.py` gets the alliance and each member, about 100 API requests a run. The free tier allows 1,000 a day.
- Results go into `data/`:
  - `latest.json` holds the newest pull.
  - `snapshots/<day>.json` holds one snapshot per game day.
  - `members/<uid>.json` holds each member's history.
- The site (`index.html`, `assets/`) is plain HTML/JS served by GitHub Pages and reads those files.

## Setup (one time)

1. **API key**: log in at https://api.lastzradar.com/account with a free Patreon account and create a key (`lz_…`). The key is shown only once, so copy it straight away.
2. **Add the key to GitHub**: in the repo, go to Settings → Secrets and variables → Actions → New repository secret. Name it `LASTZ_API_KEY` and paste the key as the value.
3. **Turn on Pages**: go to Settings → Pages, set Source to *Deploy from a branch*, and pick Branch `main`, folder `/ (root)`.
4. **First pull**: go to Actions → *Pull alliance data* → Run workflow, and tick *save snapshot*. When it finishes (about 3–4 minutes), the site has data.

After that, it updates itself every day.

## Settings

Edit `data/config.json` to change the alliance (`state`, `tag`) or the member highlighted as "You" (`me_uid`).

## Run locally

```
python3 -m http.server 8000      # then open http://localhost:8000
LASTZ_API_KEY=lz_xxx python3 scripts/pull.py   # pulls fresh data into data/
```
