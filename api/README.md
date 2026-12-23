# wxdu-api

REST API that runs on the WXDU station machine and bridges the Cloudflare Pages frontend (`wxdu.art`) to the on-prem MySQL `plmanager` database.

## Architecture

```
Cloudflare Pages (wxdu.art)
        |
        | HTTPS  →  https://api.wxdu.art
        v
nginx reverse proxy (port 443 → 3001, terminates TLS)
        |
        v
Node/Express API  (127.0.0.1:3001)
        |
        +──→ MySQL plmanager  (localhost:3306)   read-only DJ/playlist/schedule data
        |
        +──→ MySQL requests   (localhost:3306)   listener song requests (SELECT, INSERT only)
```

## Server setup

**Prerequisites:** Node.js ≥ 14 (install via nvm), nginx, certbot with the nginx plugin (`python3-certbot-nginx`).

> **Note:** `api.wxdu.art` is fronted by **nginx** (it terminates TLS and proxies straight to Node). It used to sit behind Apache; that setup is preserved for reference in `apache.conf.example`, but the live config is `nginx.conf.example`.

> **Where the live config actually is:** beachyhead names nginx site files after
> the **IP they bind to**, not the hostname — so this config lives at
> `/etc/nginx/sites-available/152.229`, not `.../api.wxdu.art`. Don't guess the
> filename; find it:
>
> ```bash
> grep -rln "api.wxdu.art" /etc/nginx/sites-available/
> ```

```bash
# 1. Install dependencies
cd api/
npm install

# 2. Configure environment
cp .env.example .env
# Edit .env — set DB_PASSWORD, REQUESTS_DB_PASSWORD
# ALLOWED_ORIGINS must list EVERY origin you serve, exactly. Note that
# https://www.wxdu.org and https://wxdu.org are different origins.

# 3. Start with PM2
#    First update ecosystem.config.js with the correct cwd and interpreter paths,
#    then run:
pm2 start ecosystem.config.js
pm2 save

# 4. Set up the nginx server block and TLS.
#    ON BEACHYHEAD, DO NOT `cp` THIS FILE OVER 152.229 — that file also holds
#    the beachyhead.wxdu.duke.edu default_server blocks (Apache :8080, 6 GB
#    upload limits, the itunes-crawler /api/confirm carve-outs). Copying over
#    it deletes them. Merge the two api.wxdu.* server blocks in by hand.
#    On a genuinely fresh host, copy it in under whatever name matches local
#    convention (beachyhead uses the bound IP):
sudo cp nginx.conf.example /etc/nginx/sites-available/152.229
sudo ln -s /etc/nginx/sites-available/152.229 /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d api.wxdu.art -d api.wxdu.org

# 5. Smoke test
curl https://api.wxdu.art/api/health
curl https://api.wxdu.art/api/nowplaying
# SSE stream — should print an immediate `data: {...}` line and stay open
# (Ctrl-C to stop). If it hangs with no output or drops, the nginx proxy is
# buffering/timing out — see "Live now-playing stream" below.
curl -N https://api.wxdu.art/api/playlists/current/stream
```

## Deploying updates

After pushing to git, pull and restart on the server:

```bash
cd /var/www/wxdnew   # where the repo lives on the server
git pull
pm2 restart wxdu-api
```

## Serving api.wxdu.org

`api.wxdu.org` already resolves to `152.3.0.229` — the DNS record exists, so
nothing here waits on Duke OIT. Until the steps below are done it is *not*
served: requests fall through to nginx's catch-all block, get proxied to
Apache, and return a 404. TLS fails first anyway, because the `api.wxdu.art`
cert has a single SAN that does not cover `.org`.

This matters on a deadline: the moment `wxdu.org` serves the new frontend,
`lib/api.js` starts sending every call to `https://api.wxdu.org`. **Do this
before the DNS cutover, not after.**

1. **nginx config** — add `api.wxdu.org` to `server_name` on **both** server
   blocks (find the file with the `grep` under "Server setup" — it's
   `152.229`, not `api.wxdu.art`):
   ```nginx
   server_name api.wxdu.art api.wxdu.org;
   ```
   then `sudo nginx -t && sudo systemctl reload nginx`. Reload *before*
   certbot, so nginx already answers for the name when validation runs.
2. **Expand the TLS cert** to cover both names — take certbot's "expand"
   option rather than creating a second lineage, so renewal stays one job:
   ```bash
   sudo certbot --nginx -d api.wxdu.art -d api.wxdu.org
   sudo systemctl reload nginx
   ```
3. **`ALLOWED_ORIGINS` in `.env`** — add every frontend origin you will serve.
   `https://www.wxdu.org` is **not** covered by `https://wxdu.org`; if `www` is
   canonical it needs its own entry, as does any temporary test hostname.
   Then `pm2 restart wxdu-api` — `allowedOrigins` is read once at module load,
   so a reload won't pick it up.
4. **No frontend change is needed.** `lib/api.js` derives the API host from
   `window.location.hostname` at runtime, so the same build works on either
   domain. Leave `NEXT_PUBLIC_API_URL` unset in Cloudflare Pages: it only
   applies to hostnames that aren't `wxdu.art`/`wxdu.org` — i.e. `*.pages.dev`
   previews — which should keep pointing at `api.wxdu.art`.
5. **Verify** before touching frontend DNS:
   ```bash
   curl https://api.wxdu.org/api/health                       # {"ok":true}, valid TLS
   curl -N https://api.wxdu.org/api/playlists/current/stream  # immediate data: line, stays open
   curl -s -o /dev/null -w "%{http_code}\n" https://api.wxdu.org/api/health \
     -H "Origin: https://www.wxdu.org"                        # 200, not 500
   ```
6. Once `.org` is confirmed working, the `api.wxdu.art` name can be retired at
   your discretion — but only after no deployed frontend falls back to it
   (`*.pages.dev` previews still do).

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Returns `{"ok":true}` — use to confirm the server is up |
| GET | `/api/nowplaying` | Most recently logged track from the active show |
| GET | `/api/playlists/current` | Full active show with DJ info and all tracks |
| GET | `/api/playlists/current/stream` | Server-Sent Events stream of the current playlist — pushes the same payload as `/current`, but only when it changes (see [Live now-playing stream](#live-now-playing-stream-sse)) |
| GET | `/api/playlists/recent` | List of recent shows, newest first. Accepts `?limit=`, `?offset=`, and an optional `?start=`/`?end=` (`YYYY-MM-DD`, inclusive) date window. With no `?limit=` or `?start=`, defaults to the last 10 days |
| GET | `/api/playlists/:id` | One or more shows with tracks and DJ info. Accepts comma-separated IDs. |
| GET | `/api/playlists/dj/:djId` | Shows by one or more DJs. Accepts comma-separated IDs, `?limit=`, `?offset=` |
| GET | `/api/djs` | All active DJs. Accepts `?ids=`, `?firstname=`, `?lastname=` (see below) |
| GET | `/api/djs/:id` | One or more DJ profiles. Accepts comma-separated IDs. |
| GET | `/api/schedule` | Current schedule with one row per time slot |
| GET | `/api/requests` | All listener song requests, newest first. Accepts `?limit=` (max 100) and `?offset=` |
| POST | `/api/requests` | Submit a song request. Rate-limited to 5 per minute per IP. |
| GET | `/api/releases` | New music releases, newest first. Accepts `?limit=` (max 100), `?offset=`, `?artist=`, `?title=` (case-insensitive partial match). Includes `cover_url` per release. |
| GET | `/api/releases/cover-match` | The library release a playlist entry refers to, for its cover: `?artist=&album=` (required) and `?song=` (helps with compilations). Returns `{ release_id, artist, title, cover_url, score }`, or `null` when no release is a clear match. See "Cover matching" below. |
| GET | `/api/releases/:id` | One or more releases with downloads data and cover URL. Accepts comma-separated IDs. |
| GET | `/api/releases/:id/cover` | Streams the release cover image. Accepts `?size=small` (300px) or `?size=medium` (600px) for resized JPEG output; resized images are disk-cached. Browsers may keep covers for a day (`Cache-Control: max-age=86400`). |
| GET | `/api/recenttracks` | Most recently played tracks across all shows, with cover art matched the same way as `cover-match`. Accepts `?limit=` (max 50, default 10). |
| GET | `/api/charts/mostplayed` | Most played songs (or albums, with `?isChart=true`) over a date range. Accepts `?dateStart=` and `?dateEnd=` (`YYYY-MM-DD`); if both are omitted, defaults to the last month. Accepts `?limit=` (max 500, default 50). |
| GET | `/api/events` | Upcoming events with venue info, ordered by date. Pass `?all=1` to include past events. |
| GET | `/api/events/:id` | One or more events with venue info. Accepts comma-separated IDs. |
| GET | `/api/shazam` | Dump of the `shazamplaying` table — every column, newest first. Defaults to the 1000 most recent rows; `?limit=all` returns the whole table. Also accepts `?limit=`, `?offset=`, `?since=`. |
| GET | `/api/shazam/latest` | The single most recent track recognized on the live stream. `404` if nothing has been recognized yet. |
| POST | `/api/shazam` | Ingest a recognized track. Shared-secret gated (`X-Ingest-Secret`); rate-limited to 30 per minute per IP. |
| GET | `/api/twitch/status` | Whether the WXDU Twitch channel is live right now. Powers the homepage takeover widget (see below). |

### Multi-ID lookups

Several endpoints accept comma-separated IDs in the path or as a query parameter. A single ID returns a plain object (backward-compatible); multiple IDs return an array.

**DJs — query params on `GET /api/djs`:**
```
# Fetch specific DJs by ID
GET /api/djs?ids=103,278,431

# Look up a DJ by name (searches first/last name; does not return them)
GET /api/djs?firstname=Jane&lastname=Smith
GET /api/djs?lastname=Smith        # either param works alone
```

**DJs — comma-separated path on `GET /api/djs/:id`:**
```
GET /api/djs/103,278,431
```

**Playlists:**
```
# One or more shows (each with full track list and DJ info)
GET /api/playlists/42,87,156

# Shows from one or more DJs
GET /api/playlists/dj/103,278
```

**Releases — search by artist/title on `GET /api/releases`:**
```
GET /api/releases?artist=magic+tuber
GET /api/releases?title=heavy+water
GET /api/releases?artist=magic+tuber&title=heavy+water
```
Matches are case-insensitive and partial — `artist=magic` matches "Magic Tuber Stringband". Combines with `?limit=` and `?offset=` for pagination.

**Cover matching** (`coverMatch.js`, tests: `npm test`). Playlists are free
text with no link to the library, so the site finds a playlist entry's
release by matching its artist and album text:

- both sides are normalized: case, accents, punctuation, apostrophes,
  `&`/`and`, `vol.`/`volume`/`v.13`, Roman numerals (`II` = `2`), trailing
  `(Remastered)`-style extras, a leading or trailing "The" on artists
  (and the library's `Beatles~The`)
- the library's own habits are cleaned off, the same way the Discogs
  lookup cleans them: format tags on the end of titles (`MIGHT AS WELL
  7i`, `BLUE EP`), notes in square brackets, the artist's name at the start
  of the title (`Jack Teagarden: Jazz Great`, `Sunwatchers II`), and `S/T` /
  `Self-Titled` for an album named after the artist
- a playlist album may match the start of a longer library title
  (`Cumbia Beat Vol. 2` → `Cumbia Beat, Vol. 2: Tropical Sounds from Peru
  1966-1983`), or the library title the start of a longer album, or either
  without its subtitle or B-side (`Fenfo - Something To Say`, `Somedays /
  Annalisa`); otherwise albums of one short word must match exactly
- different volumes never match: `Vol. 2` vs `Vol. 1`, and `Vol. 2` (or
  above) vs a title with no number, which is usually the first. A number in
  a longer note (`(The Asch Recordings Vol. 3)`) names a series and doesn't
  count; nor do disc numbers
- compilations filed under "Various Artists" (where the DJ typed the
  track's artist) match by title, and the song being in the release's
  tracklist settles them; a one-word compilation title needs the song
- an exact title beats a near one; two different albums scoring the same
  means no cover, and an album that isn't in the library gets no cover
  rather than another album's by the same artist

Candidates come from a `title_fold` index on releases that ignores case,
accents and punctuation (`TITLE_COLLATION`): "titles starting with
*cumbia beat*" is a range in it, about 1–2 ms a lookup. beachyhead creates
it (`mongo wxdu utils/create-title-fold-index.js` in that repo); without
it the same queries work, reading every release (about 100 ms). Keep the
collation the same in both places, or MongoDB won't use the index. The
index counts symbols and non-Latin letters, so the album's own spelling is
looked up too ("Cold + Liquid", "для FOR").

Results are also cached in memory for an hour. On two weeks of real
playlists (996 unique artist/album entries), the old artist-and-title
search found a release for 629 and this finds 797.

**Edge cases shared with the Discogs lookup.** beachyhead's Discogs lookup
(`scripts/discogs-lookup` in the beachyhead repo) matches the same library
titles against Discogs. The repos can't share code, so they share
`matching-edge-cases.json`: the same file is in beachyhead's
`scripts/discogs-lookup/test/`, and both test suites run every case. When
a match goes wrong, add the case to both copies, then fix whichever side
fails.

**Cover image resizing** — append `?size=` to the cover endpoint:
```
GET /api/releases/6a262304.../cover?size=small    # 300px wide, quality 80
GET /api/releases/6a262304.../cover?size=medium   # 600px wide, quality 85
GET /api/releases/6a262304.../cover               # original file, no processing
```
Resized images are cached to disk (`/tmp/wxdu-covers/`) and served from cache on subsequent requests.

**Recent tracks with cover art:**
```
GET /api/recenttracks          # last 10 played tracks
GET /api/recenttracks?limit=5  # last 5
```
Each track includes `artist`, `song`, `album`, `label`, `starttime`, and `cover_url`. Append `?size=small` to `cover_url` when rendering on the homepage widget.

**Releases — comma-separated IDs:**
```
GET /api/releases/6a262304372acb6bfe63ae5a,6a1f24daf563803ba0ff8a70
```

The `:id` in `/api/releases/:id/cover` is always the `releases` collection `_id`, not the downloads ID.

**Events:**
```
GET /api/events/1,4,7
```

### POST `/api/requests`

**Request body** (JSON):

| Field | Required | Max length | Notes |
|-------|----------|------------|-------|
| `text` | Yes | 500 chars | The request text |
| `user_name` | No | 100 chars | Requester's display name |
| `email` | No | 200 chars | Stored but never returned by the GET endpoint |

**Response:** `201 {"ok":true}` on success, `400` for validation errors, `429` if rate-limited.

### Database access for requests

The requests endpoints use a dedicated MySQL user with only `SELECT` and `INSERT` on `requests.request`. To create it:

```sql
CREATE USER 'wxdu_requests'@'localhost' IDENTIFIED BY '<strong_password>';
GRANT SELECT, INSERT ON requests.request TO 'wxdu_requests'@'localhost';
FLUSH PRIVILEGES;
```

Add the corresponding credentials to `.env`:

```
REQUESTS_DB_HOST=localhost
REQUESTS_DB_USER=wxdu_requests
REQUESTS_DB_PASSWORD=<strong_password>
REQUESTS_DB_NAME=requests
```

### Events (MySQL `tickets` database)

The events endpoints use a dedicated MySQL user with `SELECT` on both `tickets.event` and `tickets.location`. To create it:

```sql
CREATE USER 'wxdu_tickets'@'localhost' IDENTIFIED BY '<strong_password>';
GRANT SELECT ON tickets.event TO 'wxdu_tickets'@'localhost';
GRANT SELECT ON tickets.location TO 'wxdu_tickets'@'localhost';
FLUSH PRIVILEGES;
```

Add to `.env`:

```
TICKETS_DB_HOST=localhost
TICKETS_DB_USER=wxdu_tickets
TICKETS_DB_PASSWORD=<strong_password>
TICKETS_DB_NAME=tickets
```

Each event response includes `location_name`, `location_city`, and `location_url` joined from the `location` table. The location `phone`, `email`, and `callin_pref` fields are never returned.

### Releases (MongoDB)

The releases endpoints connect to the `wxdu` MongoDB database (collections: `releases`, `downloads`). They use a dedicated read-only MongoDB user. To create it (run in `mongosh`):

```javascript
use wxdu
db.createUser({
  user: "wxdu_api_reader",
  pwd: "<strong_password>",
  roles: [{ role: "read", db: "wxdu" }]
})
```

Add to `.env`:

```
MONGO_URI=mongodb://wxdu_api_reader:<strong_password>@localhost:27017/wxdu
```

The `GET /api/releases/:id/cover` endpoint serves cover images directly from disk at `/mnt/md1/music-database/public/media/{downloads_id}/`. It picks the best available `.jpg` from the release's `nonaudio` file list (prefers a file with "cover" in the name, falls back to `embeddedcover.jpg`).

**Fields stripped from all releases responses:** `review`, `reviewer`, `edits`, `alphabetize_by`, and from linked downloads data: `edits`, `checkedoutby_*`, `reuploader_*`, `assignee_*`, `origfilename`, `dirname`, `rec_alph`, and track `absolute_path` / `itunes_unique_id`.

### Stream Shazam recognition (MySQL `plmanager.shazamplaying`)

The [stream-sleuth](https://github.com/wxdufm/stream-sleuth) tool runs on the WXDU iMac, samples the live stream every ~25 seconds, identifies the track with Shazam, and — **only when the song changes** — POSTs it to `/api/shazam`. The API stores it in `plmanager.shazamplaying`, an append-only log of distinct tracks heard on air. Adrenalin's playlist entry page reads the 5 most recent captures and renders them as one-click suggestions for live DJs.

stream-sleuth can identify with the `shazamio` library, with [SongRec](https://github.com/marin-m/SongRec), or with both on the same capture (for comparing accuracy). Every row records which engine produced it in the `source` column. In `both` mode the same song is written twice, seconds apart, once per engine; the API returns those rows as-is (it is a faithful dump of the log), and Adrenalin collapses them into one button labelled `both`.

```
stream-sleuth  ──POST /api/shazam (X-Ingest-Secret)──▶  wxdu API  ──▶  plmanager.shazamplaying
                                                                              │
                          GET /api/shazam · /api/shazam/latest  ◀──────────────┘
```

Run `api/shazam_table.sql` once to create the table, its indexes, and the dedicated `wxdu_shazam` MySQL user (`SELECT, INSERT` on that one table — no `UPDATE`/`DELETE`, since the log is append-only). The file's `CREATE TABLE` is a no-op on an existing install; a table created before the `source` column needs the commented `ALTER` at the bottom of that file instead. Then add to `.env`:

```
SHAZAM_DB_HOST=localhost
SHAZAM_DB_USER=wxdu_shazam
SHAZAM_DB_PASSWORD=<strong_password>
SHAZAM_DB_NAME=plmanager
SHAZAM_INGEST_SECRET=<shared_secret>
```

`SHAZAM_INGEST_SECRET` must match `WXDU_SHAZAM_SECRET` in stream-sleuth's `.env`. Generate one with `openssl rand -hex 32`.

The table is `utf8mb4` even though the surrounding legacy `plmanager` tables are `latin1` — charset is per-table in MySQL, so it coexists fine and stores Shazam's UTF-8 metadata losslessly. The pool sets `charset: 'utf8mb4'` to match.

#### Reading the data

Both read endpoints return **all columns** — `id`, `created`, `artist`, `song`, `album`, `label`, `source` — ordered newest first.

```
GET /api/shazam/latest    # single object: the most recent recognized track
GET /api/shazam           # array: the whole table
```

```json
{
  "id": 1482,
  "created": "2026-07-29T14:03:21.000Z",
  "artist": "Björk",
  "song": "Hunter",
  "album": "Homogenic",
  "label": "One Little Indian",
  "source": "shazamio"
}
```

`source` is `shazamio` or `songrec`. A POST that omits it defaults to `shazamio` (so older recognizers keep working); a POST with any other value is rejected with `400`. See [stream-sleuth's `docs/songrec.md`](https://github.com/wxdufm/stream-sleuth/blob/main/docs/songrec.md) for the comparison setup.

`/api/shazam/latest` returns `404 {"error":"No tracks recognized yet"}` when the table is empty (same convention as `/api/nowplaying` when off air).

`/api/shazam` returns the **1000 most recent rows by default**, and `?limit=all` opts into the whole table:

```
GET /api/shazam                                # 1000 most recent (default)
GET /api/shazam?limit=all                      # the entire table, no cap
GET /api/shazam?limit=5                        # 5 most recent
GET /api/shazam?limit=100&offset=100           # page back through history
GET /api/shazam?since=2026-07-29               # only rows after this date
GET /api/shazam?since=2026-07-29T14:03:21.000Z # incremental poll (feed back the last `created`)
```

The table is an append-only log that grows forever (~300 rows/day — roughly 16 MB of JSON per year, or ~80 MB after five years), so an unbounded default would eventually turn a careless `curl` into a very large response. mysql2 materializes the whole result set and `res.json` builds the entire string on top of it, both in the process that serves every other endpoint — so the default is bounded and the full dump has to be asked for by name. `?limit=all` itself has no ceiling.

Two response headers make the cap visible, so a capped result is never silently mistaken for a complete one:

| Header | Meaning |
|--------|---------|
| `X-Limit` | The effective limit — a number, or `all` |
| `X-Truncated` | `true` when the result filled the limit exactly, so more rows probably exist |

Both are listed in `Access-Control-Expose-Headers`, which browser JS needs in order to read them on a cross-origin response. `X-Truncated` is deliberately conservative: a table with exactly 1000 rows reports `true` even though there is nothing more to fetch.

`?since=` accepts anything `Date` can parse, and is exclusive (`created > since`). Feeding back the `created` value from a previous response is the intended incremental-poll pattern and round-trips exactly. Note that a bare `YYYY-MM-DD` is parsed as **UTC** midnight per the JS `Date` rules, so it lands a few hours before local midnight — pass a full timestamp if that matters.

Both endpoints order by `id`, not `created`, so tracks recognized within the same second still come back in stable insertion order and `?offset=` paging stays consistent between requests. Invalid `?limit=`/`?offset=`/`?since=` values return `400`.

Responses carry `Cache-Control: s-maxage=15, stale-while-revalidate=30` — short, since the data turns over as fast as the songs do. That header only does something if a shared cache is running in front of Node; see [Response caching](#response-caching).

Reads are public (no secret); only the `POST` ingest is gated. The table holds nothing but broadcast track metadata, which is already public on air.

#### POST `/api/shazam`

Sent by stream-sleuth, not by browsers. Requires an `X-Ingest-Secret` header matching `SHAZAM_INGEST_SECRET`; rate-limited to 30 requests per minute per IP.

**Request body** (JSON):

| Field | Required | Max length | Notes |
|-------|----------|------------|-------|
| `artist` | Yes | 255 chars | Longer values are truncated, not rejected |
| `song` | Yes | 255 chars | |
| `album` | No | 255 chars | Stored as `''` when absent |
| `label` | No | 255 chars | Stored as `''` when absent |

**Response:** `201 {"ok":true}` on success, `400` if `artist` or `song` is missing, `401` on a bad/missing secret, `429` if rate-limited.

```bash
curl -X POST https://api.wxdu.art/api/shazam \
  -H 'Content-Type: application/json' \
  -H "X-Ingest-Secret: $SHAZAM_INGEST_SECRET" \
  -d '{"artist":"Björk","song":"Hunter","album":"Homogenic","label":"One Little Indian"}'
```

The shared secret is the only auth on the ingest endpoint — keep `.env` readable only by the service account. Optionally also restrict `/api/shazam` `POST` to the iMac's static IP at the nginx/Apache layer.

### Twitch live status (Twitch Helix API)

Backs the homepage **takeover** widget (`components/homepage/TwitchTakeover.js`), which shows the livestream at the top of the homepage whenever [twitch.tv/wxdu887](https://twitch.tv/wxdu887) is broadcasting.

This lives on the server because the Twitch API needs an app access token, which needs a client **secret** — and the frontend is a static export with no secrets. It also means visitors load no Twitch code at all while the channel is dark.

#### One-time setup

1. Sign in at [dev.twitch.tv/console/apps](https://dev.twitch.tv/console/apps) → **Register Your Application**.
   - Name: anything (`WXDU website`), Category: *Website Integration*.
   - OAuth Redirect URL: `http://localhost` — unused. We only use the client-credentials flow, which authenticates the *app*, not a Twitch user, so nobody has to stay logged in and nothing expires that we don't refresh ourselves.
2. Copy the **Client ID**, then **New Secret** and copy that too (it's shown once).
3. Add both to `api/.env`:
   ```
   TWITCH_CLIENT_ID=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   TWITCH_CLIENT_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   TWITCH_CHANNEL=wxdu887
   ```
4. `pm2 restart wxdu-api`, then smoke test:
   ```bash
   curl https://api.wxdu.art/api/twitch/status
   # {"live":false,"channel":"wxdu887"}   → widget hidden
   # {"live":true,"channel":"wxdu887","title":"...","viewers":12,"startedAt":"..."}
   ```

Leaving the credentials blank is a supported state: the endpoint returns `{"live":false,...,"configured":false}` and the widget simply never appears.

#### Behaviour

- **Cached ~60s in memory.** Every homepage visitor polls this once a minute, so without the cache a busy homepage would eat Twitch's rate limit (800 points/min per client id). With it we make at most one Helix call per minute regardless of traffic, and concurrent misses are collapsed into a single upstream request.
- **App access tokens are cached until just before they expire** (~60 days) and re-fetched automatically; a `401` drops the token and retries once, so a rotated secret self-heals.
- **Fails soft.** If Twitch is unreachable we serve the last known answer for up to 10 minutes, then fall back to "not live". The endpoint always returns `200` — the widget treats any failure as offline, and a 500 would just spam every visitor's console once a minute.
- No database involvement; nothing to provision.

The uncached upstream call is Twitch's, not ours, so this endpoint costs nothing when the widget is idle beyond one small HTTPS request a minute — and only while people are actually on the homepage.

## Response caching

Several routes set `Cache-Control: s-maxage=...` (`/api/shazam`, `/api/shazam/latest`, `/api/recenttracks`). `s-maxage` targets **shared** caches — it is ignored by browsers' private caches. Since `api.wxdu.art` is served by nginx straight to Node with no CDN in front, **nothing currently acts on those headers**: every request reaches Node and MySQL. They are inert until you turn nginx into a cache.

To enable it:

**1. Declare the cache zone** in the `http { }` block of `/etc/nginx/nginx.conf`. It cannot go in the site file's `server`/`location` blocks — this is the usual first stumble:

```nginx
proxy_cache_path /var/cache/nginx/wxdu-api levels=1:2
                 keys_zone=wxdu_api:10m max_size=512m
                 inactive=10m use_temp_path=off;
```

**2. Uncomment the caching directives** in the `location /` block of `nginx.conf.example` (already written out there, with comments):

```nginx
proxy_cache wxdu_api;
proxy_cache_valid 200 15s;
proxy_cache_lock on;
proxy_cache_use_stale updating error timeout;
proxy_cache_background_update on;
add_header X-Cache-Status $upstream_cache_status always;
```

**3. Create the directory and reload:**

```bash
sudo mkdir -p /var/cache/nginx/wxdu-api
sudo chown www-data:www-data /var/cache/nginx/wxdu-api
sudo nginx -t && sudo systemctl reload nginx
```

**4. Verify** — the second request should report `HIT`:

```bash
curl -sI https://api.wxdu.art/api/shazam/latest | grep -i x-cache-status   # MISS
curl -sI https://api.wxdu.art/api/shazam/latest | grep -i x-cache-status   # HIT
```

### Things worth knowing

- **`proxy_cache_valid` is only a fallback.** nginx prefers the upstream `Cache-Control` when the response has one, so routes that set `s-maxage` keep control of their own freshness; `proxy_cache_valid 200 15s` covers the routes that send nothing. Support for reading `s-maxage` specifically landed in **nginx 1.19.7** — on anything older nginx falls back to `max-age` (which these routes don't send) and then to `proxy_cache_valid`, so caching still works, just at the fallback TTL. Check with `nginx -v`.
- **Keep the directives in `location /`, not `server`.** The SSE endpoint at `/api/playlists/current/stream` must never be cached. It has its own `location`, and sibling locations don't inherit from each other — but they *do* inherit from `server`, so hoisting the directives up would break the live stream.
- **Writes are unaffected.** nginx caches only `GET`/`HEAD` by default, so `POST /api/shazam` always reaches Node.
- **The cache key includes the query string**, so `?limit=5` and `?limit=all` are separate entries. A large `?limit=all` response is cached to disk and counts against `max_size`.
- **CORS is handled correctly.** The middleware sets `Vary: Origin`, which nginx honours, so one origin's `Access-Control-Allow-Origin` is never replayed to another. The cost is one cache entry per origin.
- **Purging** requires the commercial `proxy_cache_purge` directive. On open-source nginx, drop entries by deleting files: `sudo rm -rf /var/cache/nginx/wxdu-api/* && sudo systemctl reload nginx`.

With `s-maxage=15`, a busy endpoint collapses to at most 4 origin requests per minute regardless of client count — the same shape of win as the SSE poller, one tier further out.

## Live now-playing stream (SSE)

`GET /api/playlists/current/stream` is a [Server-Sent Events](https://developer.mozilla.org/docs/Web/API/Server-sent_events) endpoint that keeps the now-playing ticker and the `/current` playlist page live without every browser polling on its own timer.

**How it works:**

- A single shared poller in the API queries the DB every `STREAM_POLL_MS` (2s) — but **only while at least one client is connected**, and it stops again when the last one disconnects.
- It computes a small change signature (active show + track count + latest track ID) and pushes the full `{ show, dj, tracks }` payload to all connected clients **only when that signature changes**. So N listeners cost one DB query per tick, not N, and idle time sends nothing but a heartbeat.
- On connect, a client is sent the current state immediately (so it isn't blank until the next change), then updates as they happen.
- When nothing is on air, the stream sends `{ "show": null, "dj": null, "tracks": [] }` rather than a 404, so clients render the off-air state as data.
- A comment heartbeat (`: ping`) is sent every ~25s to keep the connection open through the proxy.

The payload is byte-for-byte the same shape as `GET /api/playlists/current`, so clients can share one reducer between the one-shot fetch and the stream.

**nginx proxy requirements:** SSE needs nginx to *not* buffer the response and to *not* time out the long-lived connection. `nginx.conf.example` handles both with a dedicated `location` for the stream path (`proxy_buffering off;` + `proxy_read_timeout 3600s;`). The Node route also sends `X-Accel-Buffering: no`, which nginx honours. Without these, events arrive batched/delayed or the connection is dropped. If you hand-maintain the server block, replicate that `location`.

**Latency:** a newly logged track reaches every connected browser within the poll interval (≤2s) plus network. To trade latency against DB query volume, adjust `STREAM_POLL_MS` in `routes/playlists.js` — cost scales with the interval, not with the number of listeners.

## Using the API from the frontend

### 1. Set the API base URL

In `wxdnew/.env.local` (gitignored, create it locally and in Cloudflare Pages settings):

```
NEXT_PUBLIC_API_URL=https://api.wxdu.art
```

### 2. Import the fetch helper

```js
// lib/api.js is already in this repo
import { apiFetch } from '../lib/api';
```

### 3. Example: now-playing ticker (live via SSE)

`lib/nowPlaying.js` provides `subscribeNowPlaying`, which prefers the SSE stream and transparently falls back to polling if `EventSource` is unavailable or the connection drops. It hands back a reduced `{ artist, song, album, label, dj, comments }` shape and returns an unsubscribe function.

```jsx
import { useState, useEffect } from 'react';
import { subscribeNowPlaying } from '../lib/nowPlaying';

export default function NowPlaying() {
  const [track, setTrack] = useState(null);

  useEffect(() => {
    // Pushes an update whenever the on-air track changes; no manual timer.
    return subscribeNowPlaying(setTrack);
  }, []);

  if (!track?.song) return null; // off air
  return <span>{track.artist} — {track.song}</span>;
}
```

### 4. Example: current playlist page (live via SSE)

`subscribeCurrentPlaylist` streams the raw `{ show, dj, tracks }` payload (the off-air payload has `show: null`). Same fetch-vs-stream fallback as above.

```jsx
import { useState, useEffect } from 'react';
import { subscribeCurrentPlaylist } from '../lib/nowPlaying';

export default function CurrentPlaylist() {
  const [data, setData] = useState(null);

  useEffect(() => {
    return subscribeCurrentPlaylist((payload) =>
      setData(payload?.show ? payload : null)
    );
  }, []);

  if (!data) return <p>Off air</p>;

  const { show, dj, tracks } = data;
  return (
    <>
      <h1>{show.title || show.othergenre} with {show.djname}</h1>
      <table>
        <tbody>
          {tracks.map((t) =>
            t.artist === '*****' ? null : (
              <tr key={t.ID}>
                <td>{t.artist}</td>
                <td>{t.song}</td>
                <td>{t.album}</td>
                <td>{t.label}</td>
              </tr>
            )
          )}
        </tbody>
      </table>
    </>
  );
}
```

### 5. Example: song request form

```jsx
import { useState } from 'react';
import { apiFetch } from '../lib/api';

export default function RequestForm() {
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [status, setStatus] = useState(null); // 'ok' | 'error' | 'ratelimit'

  async function handleSubmit(e) {
    e.preventDefault();
    try {
      await apiFetch('/api/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, user_name: name }),
      });
      setStatus('ok');
      setText('');
      setName('');
    } catch (err) {
      setStatus(err.status === 429 ? 'ratelimit' : 'error');
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name (optional)" />
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Request a song..." required maxLength={500} />
      <button type="submit">Submit</button>
      {status === 'ok' && <p>Request sent!</p>}
      {status === 'ratelimit' && <p>Too many requests — try again in a minute.</p>}
      {status === 'error' && <p>Something went wrong, please try again.</p>}
    </form>
  );
}
```

### 6. Example: schedule grid

```jsx
import { useState, useEffect } from 'react';
import { apiFetch } from '../lib/api';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function Schedule() {
  const [data, setData] = useState(null);

  useEffect(() => {
    apiFetch('/api/schedule')
      .then(setData)
      .catch(() => setData(null));
  }, []);

  if (!data) return <p>Loading...</p>;

  return (
    <>
      {DAYS.map((day, i) => (
        <div key={day}>
          <h2>{day}</h2>
          {data
            .filter((s) => s.day === i)
            .map((s) => (
              <div key={s.ID}>
                {s.start}–{s.end}: {s.title}
              </div>
            ))}
        </div>
      ))}
    </>
  );
}
```
