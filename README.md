# My TV Tracker

**Discover. Watch. Track. Never miss a moment.**

My TV Tracker 1.1.4 is a mobile-first, offline-capable TV watchlist built with HTML, CSS and JavaScript. It uses browser storage and has no runtime dependencies, accounts or API keys. Discover, programme linking and metadata refresh use TVmaze’s public API directly.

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

Use **Add Series** to enter a title, your viewing status, its production status and optional seasons. Add episode counts and, if desired, episode titles. For seasons with an episode 0, select **Include episode 0 in this count** and count it as one of the episodes. Episode titles follow the displayed numerical order. Open a series to mark individual episodes or apply a confirmed change to a season, a whole series, or every recorded episode through a chosen one. **Undo** reverses the latest saved change during the current app session. Your viewing status is editable independently of production status and episode progress. Use **Up to Date** when you have watched all currently available episodes of a programme that may return. From the series editor, record a premiere year, the next season and episode, completed seasons, or **Progress unknown** when the exact watch history is unavailable. Existing episode marks remain available. An explicit whole-series mark or unmark resolves unknown progress for the episodes already recorded. Spoiler protection is on for new installations. It hides titles, descriptions and images for unwatched episodes and hides programme synopses. It preserves the setting chosen in V1.0. In the series editor, blank lines preserve hidden manual episode titles.

## Discover, link and refresh

Use **Discover** to search for a programme and its numbered episodes. An existing TVmaze ID opens the linked library entry. Otherwise, Discover checks unlinked entries for a matching title, ignoring case, accents and punctuation. An explicit premiere year or a suffix such as `(1999)`, `[1999]` or ` - 1999` helps distinguish programmes when TVmaze also supplies a premiere year. When possible matches exist, choose **Merge and Link**, **Add as Separate Series**, or **Cancel**. You can also open a manual entry and select **Link to TVmaze**.

Linking matches existing unlinked episodes by season and episode number. Refresh uses stable TVmaze episode IDs and adds new numbered episodes as unwatched. It keeps your local title, existing episode numbering, manual titles, viewing status, watched flags, explicit next episode, unknown-progress setting and completed-season records. Refresh also keeps the stored production status. The initial TVmaze link can fill programme information. Status and season-level records leave episode marks unchanged, so newly released or newly found episodes can only be marked through an explicit viewing action. It retains existing entries when TVmaze removes or renumbers episodes. If a numbering conflict or local limit prevents adding a new episode, the app reports it. Season numbers from 1 through 9999 and episode numbers from 0 through 9999 are kept as supplied, including year-based seasons. TVmaze entries without valid numbers are reported when skipped.

**Upcoming** shows future episodes for linked programmes using each programme’s last saved schedule. From Upcoming or the Library, open a programme and choose **Refresh from TVmaze** to check for updates. Times are shown in the device’s local timezone. For each date, episodes with confirmed times appear in airing order, followed by entries labeled **Time TBA**. An undated next episode appears separately.

Programme metadata, saved searches and previously loaded artwork are cached separately from the personal library. The Library and Continue Watching cards use cached TVmaze posters when available and a television icon otherwise. You can view cached data and edit your library offline. New searches, missing artwork and schedule refreshes need a network connection. If metadata has been evicted or you restore on another device, refresh linked programmes to rebuild the cache.

### TVmaze Library Maintenance

In **Settings**, **Refresh Missing Details** checks linked programmes for missing or outdated cached catalogues, posters, summaries or linked episode details. **Refresh Entire Library** updates every linked programme. A programme can still need details after a successful refresh if TVmaze does not supply artwork or descriptions. Unlinked entries stay out of the refresh.

The progress bar counts programmes checked and shows successful, skipped and failed refreshes. **Cancel** stops the remaining work and keeps any updates already saved. **Retry Failed Refreshes** retries the programmes listed under **Failed programmes and reasons** in the current session. A refresh can continue while you browse other pages in the same tab. Keep the tab open until it finishes. The app prevents overlapping bulk runs in browsers with the Web Locks API and always prevents them within one tab.

TVmaze requests run one at a time and honor rate-limit backoff. If TVmaze asks for a longer wait, retry after the cooldown. Bulk refresh caches programme posters when available. Episode artwork loads as needed and follows spoiler protection. A refresh with an incomplete catalogue or failed response keeps the last usable cache. When TVmaze omits individual fields, previously saved details can still be displayed. Newly added episodes start unwatched, and existing episodes and personal viewing data are retained. The standard JSON backup remains schema 3.

### TVmaze attribution and limits

[TVmaze’s public API](https://www.tvmaze.com/api) documents [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) licensing, attribution links back to TVmaze, CORS, and a limit of at least 20 calls per 10 seconds per IP. The app links back to TVmaze and the license, strips markup and shortens some display fields, paces requests, and backs off on HTTP 429. Public API records and adapted display data retain that license. Artwork is loaded from TVmaze’s CDN as described in its API documentation.

Only explicit search terms, selected programme IDs and requested artwork URLs are sent to TVmaze. Viewing history, local settings, backups and imports stay in the browser.

## Back up and restore

Your library stays in the browser profile and is shared by pages on the same origin running this app. Back up before clearing site data, moving to another device or changing the deployment URL. From **Settings**, choose **Download Backup** to save the versioned JSON file. **Restore Backup** validates the entire file and asks for confirmation before replacing the library and settings. You can download your current data from the confirmation dialog. Invalid or unsupported files leave the saved data intact.

V1.1.4 reads schema 1, 2 and 3 libraries and backups. It keeps the existing origin and storage key and writes schema 3. The data structure is unchanged, and the wider number ranges require no migration for existing schema 3 data. Older app releases can reject backups containing seasons numbered above 999 or episode 0. **Download Backup** preserves all supported fields, including TVmaze links and recorded progress. **Download V1.0-compatible Backup** remains available for viewing data that schema 1 can represent. It omits TVmaze links and the separate premiere year. Libraries with Up to Date, unknown progress, an explicit next episode, recorded completed seasons, seasons numbered above 999 or episode 0 require the standard backup. If a browser cannot read existing app storage, Settings offers a raw recovery download.

## Import an existing collection

Use **Settings → Import Collection** to add a schema 1, 2 or 3 collection JSON file. Collection import keeps current viewing records and preferences. Every entry needs a stable, unique ID. A duplicate local or TVmaze ID, a possible duplicate by normalized title and premiere year, an invalid record or an unsupported version rejects the entire file before changes are saved. Different TVmaze IDs distinguish programmes even when titles match. For unlinked entries with the same title, provide distinct premiere years. Files up to 10 MB are accepted for validation, and saving also requires sufficient browser storage.

The example below is fictional and illustrates the complete collection format. Convert any external data to this format locally before importing it. Schema 2 and 3 support optional positive integer `tvmazeId` values on programmes and their episodes. Schema 3 supports the optional fields shown below. A full backup uses the same `series` structure and adds a top-level `settings` object with a Boolean `spoilerProtection` field.

```json
{
  "schemaVersion": 3,
  "series": [
    {
      "id": "fictional-example",
      "title": "Example Series",
      "viewingStatus": "watching",
      "productionStatus": "returning",
      "premiereYear": 2020,
      "progressUnknown": false,
      "nextEpisode": { "season": 2, "episode": 1 },
      "completedSeasons": [1],
      "seasons": [
        {
          "number": 1,
          "episodes": [
            { "number": 1, "title": "", "watched": true }
          ]
        }
      ]
    }
  ]
}
```

- Viewing status values are `completed`, `watching`, `up_to_date`, `awaiting` and `abandoned`. Use `completed` to record a completed programme even when individual episode data is unavailable.
- Use `progressUnknown: true` to omit a numeric progress total while retaining any existing watched flags. `nextEpisode` may refer to an episode whose details are still unavailable. List `completedSeasons` as sorted, unique season numbers. These fields never set watched flags by themselves.
- Production status values are `unknown`, `returning`, `ended` and `cancelled`.
- Use integers from 1 to 9999 for season numbers and from 0 to 9999 for episode numbers, including recorded next episodes and completed seasons. Keep numbers unique within each list and in ascending numerical order. Gaps in numbering are supported. A series can have up to 100 seasons and a season up to 500 episodes.
- Use an empty string for unknown episode titles and empty lists for series or seasons without recorded episodes. Titles are single-line for episodes. IDs can have up to 128 characters, and series and episode titles up to 200 characters.
- Keep collection and backup files private. The 102-series collection will be mapped once supplied.

## Tests

Run `node --test` with Node.js 22 or later to check storage migration, episode identity, duplicate IDs and TVmaze cache retention. With the local server running, Python Playwright and Chromium can run `python tests/bulk_refresh_browser.py` against synthetic TVmaze responses. Set `TV_TRACKER_TEST_URL` for a different server URL or `TV_TRACKER_TEST_CHROMIUM` to use an installed Chromium binary. To test the browser workflow manually, use **Discover**, **Library**, **Upcoming** and **Settings**. Load a linked programme online before using the browser's offline mode to test cached details.

For a manual bulk refresh, open the local app in a fresh browser profile and restore `tests/manual-refresh-library.json` from **Settings → Restore Backup**. This schema 3 fixture has two linked programmes with synthetic viewing progress and one unlinked programme. A fresh install shows two linked programmes needing details. Refresh with internet access, then check that **Under the Dome (test)** remains Watching with one watched episode and S1E2 next, **Person of Interest (test)** remains Completed with two watched episodes, and new episodes start unwatched. The unlinked entry stays untouched.

## Changelog

- **1.1.4** · Settings adds bulk TVmaze refresh for missing details or the entire linked library, with progress, cancellation and retries.
- **1.1.3** · Year-based seasons and episode 0 in the editor, viewing controls, TVmaze catalogues, backups and collection imports.
- **1.1.2** · Up to Date, unknown progress, explicit next episodes, completed-season records, premiere years and schema 3 collection support.
- **1.1.1** · Discover checks TVmaze IDs first and lets you confirm potential manual or legacy matches while preserving viewing progress.
- **1.1.0** · Live TVmaze search, linking, episode retrieval, programme refresh, upcoming schedules, offline metadata and stronger spoiler protection.
- **1.0.0** · Manual series library, viewing dashboard, episode and season controls, spoiler protection, backup and restore, collection import, and PWA installation with offline support.

## Development roadmap

- Improve schedule filters and programme discovery.
- Import the separately supplied collection when it is available.
