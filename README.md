# My TV Tracker

**Discover. Watch. Track. Never miss a moment.**

My TV Tracker 1.0.0 is a mobile-first, offline-capable TV watchlist built with HTML, CSS and JavaScript. It uses browser storage and has no runtime dependencies, accounts or API keys.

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
3. Open My TV Tracker from the launcher. The app and your local library are available offline after the first online load and cache setup.

## Track viewing

Use **Add Series** to enter a title, your viewing status, its production status and optional seasons. Add episode counts and, if desired, episode titles. Open a series to mark individual episodes or apply a confirmed change to a season, a whole series, or every recorded episode through a chosen one. **Undo** reverses the latest saved change during the current app session. Your viewing status is editable independently of production status and episode progress. Spoiler protection hides titles in the viewing interface by default.

Discover and Upcoming are awaiting live television database integration. The app does not show live search results or air dates in V1.

## Back up and restore

Your library stays in the browser profile and is shared by pages on the same origin running this app. Back up before clearing site data, moving to another device or changing the deployment URL. From **Settings**, choose **Download Backup** to save the versioned JSON file. **Restore Backup** validates the entire file and asks for confirmation before replacing the library and settings. You can download your current data from the confirmation dialog. Invalid or unsupported files leave the saved data intact. If a browser cannot read existing app storage, Settings offers a raw recovery download.

## Import an existing collection

Use **Settings → Import Collection** to add a version 1 collection JSON file. Collection import keeps current viewing records and preferences. Every entry needs a stable, unique ID. A duplicate ID, invalid record or unsupported version rejects the entire file before any changes are saved. Files up to 10 MB are accepted for validation, and saving also requires sufficient browser storage.

The example below is fictional and illustrates the complete collection format. Convert any external data to this format locally before importing it. A full backup uses the same `series` structure and adds a top-level `settings` object with a Boolean `spoilerProtection` field.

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

## Changelog

- **1.0.0** · Manual series library, viewing dashboard, episode and season controls, spoiler protection, backup and restore, collection import, and PWA installation with offline support.

## Development roadmap

- Connect a live television database for Discover and Upcoming.
- Map the separately supplied collection to the V1 import format.
