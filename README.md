# My TV Tracker

**Discover. Watch. Track. Never miss a moment.**

My TV Tracker 1.1.1 is a mobile-first, offline-capable TV watchlist built with HTML, CSS and JavaScript. It uses browser storage and has no runtime dependencies, accounts or API keys. Discover, programme linking and metadata refresh use TVmaze’s public API directly.

## Run locally

From the repository root, start a static server and open <http://localhost:8000/>. Use the browser on the same computer for localhost service-worker support.

```sh
python3 -m http.server 8000
```

## Deploy to GitHub Pages

1. After the pull request is reviewed and merged, open **Settings → Pages** in this GitHub repository.
2. Set **Source** to **Deploy from a branch**, choose `main` and `/ (root)`, then select **Save**.
3. When the deployment completes, open the HTTPS URL shown in **Settings → Pages**. The expected project URL is <https://sgtpain37-commits.github.io/my-tv-tracker/>.
4. Load the app online once. After the service worker finishes caching the app, reload offline to verify installation and offline access.

Assets, navigation and the manifest use the app's directory as their base, so the same build works at the GitHub Pages project path. When shipping changes to precached files, update the cache version in `sw.js`. The new service worker normally activates once all open tabs for the previous version have closed.

## Install on Android

1. Open the deployed HTTPS app in Chrome on Android.
2. Open Chrome's menu and select **Install app** or **Add to Home screen**. The exact wording depends on the browser version.
3. Open My TV Tracker from the launcher. The app and your local library are available offline after the first online load and cache setup. For an update, open the same installed app online and close any open app windows and browser tabs for the old version once the update downloads. Reopen from the same origin to keep your library.

## Track viewing

Use **Add Series** to enter a title, your viewing status, its production status and optional seasons. Add episode counts and, if desired, episode titles. Open a series to mark individual episodes or apply a confirmed change to a season, a whole series, or every recorded episode through a chosen one. **Undo** reverses the latest saved change during the current app session. Your viewing status is editable independently of production status and episode progress. Spoiler protection is on for new installations. It hides titles, descriptions and images for unwatched episodes and hides programme synopses. It preserves the setting chosen in V1.0. In the series editor, blank lines preserve hidden manual episode titles.

## Discover, link and refresh

Use **Discover** to search by title, compare results and add a programme with its episodes. To attach data to an existing manual entry, open the series and select **Link to TVmaze**. The app shows the selected record before linking. When another entry already owns that TVmaze ID, choose **Review Existing Link** and confirm **Move TVmaze Link**. Both entries keep their own viewing status and history. The previously linked entry becomes a manual entry. Only one entry holds the TVmaze link, and **Undo** can reverse the move.

Linking matches existing unlinked episodes by season and episode number. Refresh uses stable TVmaze episode IDs and adds new episodes as unwatched. Linking and refresh retrieve available seasons, specials and season posters, along with programme artwork and episode stills. Spoiler protection applies to specials and regular episodes. It keeps your local title, existing episode numbering, manual titles, viewing status, and watched flags. It retains existing entries when TVmaze removes or renumbers episodes. If a numbering conflict or local limit prevents adding a new episode, the app reports it. Unnumbered specials use stable tracker positions within their TVmaze season, so existing episode numbers and backups remain compatible.

**Upcoming** shows future episodes for linked programmes using each programme’s last saved schedule. From Upcoming or the Library, open a programme and choose **Refresh from TVmaze** to check for updates. Times are shown in the device’s local timezone. For each date, episodes with confirmed times appear in airing order, followed by entries labeled **Time TBA**. An undated next episode appears separately.

Programme metadata, saved searches and previously loaded artwork are cached separately from the personal library. The Library and Continue Watching cards use cached TVmaze posters when available and a television icon otherwise. You can view cached data and edit your library offline. New searches, missing artwork and schedule refreshes need a network connection. If metadata has been evicted or you restore on another device, refresh linked programmes to rebuild the cache.

### TVmaze attribution and limits

[TVmaze’s public API](https://www.tvmaze.com/api) documents [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) licensing, attribution links back to TVmaze, CORS, and a limit of at least 20 calls per 10 seconds per IP. The app links back to TVmaze and the license, strips markup and shortens some display fields, paces requests, and backs off on HTTP 429. Public API records and adapted display data retain that license. Artwork is loaded from TVmaze’s CDN as described in its API documentation.

Only explicit search terms, selected programme IDs and requested artwork URLs are sent to TVmaze. Viewing history, local settings, backups and imports stay in the browser.

## Back up and restore

Your library stays in the browser profile and is shared by pages on the same origin running this app. Back up before clearing site data, moving to another device or changing the deployment URL. From **Settings**, choose **Download Backup** to save the versioned JSON file. **Restore Backup** validates the entire file and asks for confirmation before replacing the library and settings. You can download your current data from the confirmation dialog. Invalid or unsupported files leave the saved data intact.

V1.1 reads V1.0 stored libraries and backups. It keeps the same origin and storage key and writes schema 2 only when you save a change. A regular V1.1 backup preserves all TVmaze links. **Download V1.0-compatible Backup** preserves manual library data, viewing progress and settings in schema 1 for use in V1.0. That export omits TVmaze links and provider metadata. If a browser cannot read existing app storage, Settings offers a raw recovery download.

## Import an existing collection

Use **Settings → Import Collection** to add a schema 1 or schema 2 collection JSON file. Collection import keeps current viewing records and preferences. Every entry needs a stable, unique ID. A duplicate local or TVmaze ID, invalid record or unsupported version rejects the entire file before any changes are saved. Files up to 10 MB are accepted for validation, and saving also requires sufficient browser storage.

The example below is fictional and illustrates the complete collection format. Convert any external data to this format locally before importing it. Schema 2 also supports optional positive integer `tvmazeId` values on programmes and their episodes. A full backup uses the same `series` structure and adds a top-level `settings` object with a Boolean `spoilerProtection` field.

```json
{
  "schemaVersion": 1,
  "series": [
    {
      "id": "fictional-example",
      "title": "Example Series",
      "viewingStatus": "awaiting",
      "productionStatus": "unknown",
      "seasons": [
        {
          "number": 1,
          "episodes": [
            { "number": 1, "title": "", "watched": false }
          ]
        }
      ]
    }
  ]
}
```

- Viewing status values are `completed`, `watching`, `awaiting` and `abandoned`.
- Production status values are `unknown`, `returning`, `ended` and `cancelled`.
- Keep season and episode numbers positive, unique within their list and in ascending order. Gaps in numbering are supported. A series can have up to 100 seasons and a season up to 500 episodes.
- Use an empty string for unknown episode titles and empty lists for series or seasons without recorded episodes. Titles are single-line for episodes. IDs can have up to 128 characters, and series and episode titles up to 200 characters.
- Keep collection and backup files private. The 102-series collection will be mapped once supplied.

## Tests

Run `node --test tests/library.test.mjs` with Node.js 22 or later to check storage migration, episode identity preservation and duplicate IDs. To test the browser workflow, run the static server using the instructions above, then use **Discover**, **Library**, **Upcoming** and **Settings**. Load a linked programme online before using the browser's offline mode to test cached details.

## Changelog

- **1.1.1** · Review and move duplicate TVmaze links safely. Linking and refresh retrieve available specials and season artwork.
- **1.1.0** · Live TVmaze search, linking, episode retrieval, programme refresh, upcoming schedules, offline metadata and stronger spoiler protection.
- **1.0.0** · Manual series library, viewing dashboard, episode and season controls, spoiler protection, backup and restore, collection import, and PWA installation with offline support.

## Development roadmap

- Improve schedule filters and programme discovery.
- Map the separately supplied collection to the V1 import format.
