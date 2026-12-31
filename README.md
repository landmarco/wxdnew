<p>A statically generated site for WXDU, built off of a fork from our buddies over at WXYC. Built using the frontend framework React, NextJs as a static site generator and TinaCMS as a Git-based content management system. Styled using TailwindCSS, with help from the MUI Joy UI component library on implementing breadcrumbs and Headless UI on implementing dropdown menus.</p>

<p>Supports content management for the radio station's blog and for an archive of the radio station's specialty shows and live events. Very much a work in progress!</p>

<a href="https://wxdu.org/" target="_blank"> Visit live site</a>

## Updating the DJ schedule

The weekly schedule is CSV text stored in a Tina document,
`content/schedule/schedule.yaml`. It's read at build time, so changes appear
after the next deploy (a few minutes). Three ways to edit it:

1. **Schedule screen (recommended).** Log in at `/admin` → ☰ → **Schedule**.
   Edit slots in the grid and click **Save to site**. That's one commit that
   replaces the file.
2. **Raw CSV in the admin.** `/admin` → **Schedule (raw CSV)**. Paste in a whole
   CSV, for example a new semester's sheet exported from a spreadsheet, and
   save.
3. **Edit the file in git.** Every CSV line sits under `csv: |`, indented two
   spaces with no tabs:

   ```yaml
   csv: |
     fall26,monday,tuesday,...
     12 am–1 am,[X] Matty T | 934,...
   ```

   To paste in a full CSV, indent it first, e.g.
   `sed 's/^/  /' schedule.csv`. A row that loses its indentation fails the
   build with `SCHEDULE_PARSE_BAD_YAML`. The live site keeps the last good
   deploy until that's fixed.

The cell syntax (`[X]`, `[SP]`, `| id` pins) is explained on the Schedule screen
under "How schedule.csv entries are read".

## Editing the homepage banner

The collage around the logo at the top of the homepage is edited in Tina.
Changes go live after the next deploy (a few minutes).

1. Log in at `/admin` and open **Page Content** → **home** → **Homepage Banner**.
2. Pick the part of the collage to change:
   - **Columns**: the tall columns on either side of the logo. The first half of
     the list goes on the left and the second half on the right. The outermost
     columns only show on desktop-sized screens.
   - **Columns Above Logo** and **Columns Below Logo**: the images directly over
     and under the logo. In both, the first image in a column sits closest to the
     logo.
3. Open a column. Click **+** next to **Images** to add one, or drag to reorder.
4. Open the image's entry, then click its image box to upload a picture or pick one that's already in the media
   library. Fill in **Alt Text** with a short description for screen readers.
5. Click **Save**.

Uploads are shrunk automatically, so photos straight off a phone are fine. The
collage is cropped to fit the screen, so images at the far end of a long column
may not be visible.

To do it in git instead, put a WebP about 700px on its long edge in
`public/uploads/` and add it under `homepageBanner` in `content/page/home.mdx`.

## Adding stickers to the vinyl player

The stickers in the vinyl player's sticker box are edited in Tina too, and also go
live after the next deploy.

1. Log in at `/admin` and open **Stickers** → **stickers**.
2. Click **+** next to **Stickers**, then open the new entry.
3. Click the image box and upload a picture. It's trimmed, shrunk and given a white
   sticker border on the way up. A transparent background (PNG or WebP) works best,
   because the border follows the shape. Anything else becomes a rectangle.
4. Fill in **Description**, and **Size** if 13 looks wrong: smaller for tall images,
   bigger for wide ones.
5. Click **Save**.

Always upload the image from that entry rather than picking one from elsewhere in
the media library, since only uploads to the `stickers` folder get the border.
Removing a sticker from the list also takes it off the player of anyone who had
used it. So does renaming its image file.

From the command line, with ImageMagick installed, this does the same and adds the
entry for you:

```bash
scripts/add-sticker.sh path/to/image.png my-sticker
```

The list is `content/stickers/stickers.json` and the images are in
`public/uploads/stickers/`.

## Deployment

`npm run build` runs TinaCMS, then `next build && next export`, then
`scripts/generate-sitemap.js`. The result is a fully static `out/` directory —
there is no Next.js server at runtime, which is why `images: { unoptimized: true }`
is set and why image sizing has to happen before assets are committed.

Two **Cloudflare Pages** projects build this repo:

| Host           | Role                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------- |
| `www.wxdu.org` | Production. Built from the `wxdufm/website` fork; also reachable at `wxdu-website.pages.dev`. |
| `wxdu.art`     | Dev/staging.                                                                                  |

Three things that are _not_ Cloudflare Pages, and are easy to mistake for it:

- **`wxdu.org` (the apex)** is nginx on a local machine. Duke's DNS supports
  neither ALIAS nor ANAME, so the zone apex cannot point at Pages. It routes
  three ways instead — live endpoints proxied in place, legacy Drupal paths
  redirected to the archive, everything else sent to `www.wxdu.org`. The config
  and the reasoning are in [docs/cutover-wxdu-org.md](docs/cutover-wxdu-org.md),
  which also carries a **TLS renewal deadline** worth reading before it bites.
- **`old.wxdu.org`** is the frozen archive of the previous Drupal site, served
  from the same box. `functions/_middleware.js` falls back to it when this site
  404s on a URL the archive still has.
- **`api.wxdu.org` / `api.wxdu.art`** is a Node/Express service on the station
  machine, behind nginx. See [api/README.md](api/README.md).

### Files Pages reads from the build output

`next export` copies `public/` verbatim into `out/`, which is how these get
where Pages expects them:

- `public/_headers` — cache policy per asset class.
- `public/_routes.json` — keeps the Function off asset requests.
- `functions/` — deployed from the repo root, not from `public/`.


### Testing Functions locally

`next dev` and `npm run serve` serve `out/` as plain static files and never load
`functions/`, so anything in there silently does nothing. Use the Pages runtime:

```bash
npm run build-notina
npx wrangler@3 pages dev out --port 8788
```
