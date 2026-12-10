export const VERSION = '1.0.0';
export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'my-tv-tracker';
export const VIEWING = {
  completed: 'Completed',
  watching: 'Watching',
  awaiting: 'Awaiting Viewing',
  abandoned: 'Abandoned',
};
export const PRODUCTION = {
  unknown: 'Unknown',
  returning: 'Returning',
  ended: 'Ended',
  cancelled: 'Cancelled',
};

export function freshLibrary() {
  return { schemaVersion: SCHEMA_VERSION, settings: { spoilerProtection: true }, series: [] };
}

function invalid(path, message) {
  throw new Error(`${path}: ${message}`);
}

function fields(value, expected, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path, 'expected an object');
  for (const key of expected) {
    if (!Object.hasOwn(value, key)) invalid(path, `missing "${key}"`);
  }
  for (const key of Object.keys(value)) {
    if (!expected.includes(key)) invalid(path, `unexpected field "${key}"`);
  }
}

function strings(value, max, path, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    invalid(path, `expected ${required ? 'non-empty ' : ''}text up to ${max} characters`);
  }
}

function list(value, max, path) {
  if (!Array.isArray(value) || value.length > max) invalid(path, `expected a list of up to ${max} items`);
}

function increasingNumber(value, previous, max, path) {
  if (!Number.isSafeInteger(value) || value <= previous || value > max) {
    invalid(path, `expected a unique number between 1 and ${max}, in ascending order`);
  }
}

function validateSeries(items) {
  list(items, 10000, 'Series');
  const ids = new Set();
  items.forEach((series, index) => {
    const path = `Series ${index + 1}`;
    fields(series, ['id', 'title', 'viewingStatus', 'productionStatus', 'seasons'], path);
    strings(series.id, 128, `${path} ID`, true);
    if (ids.has(series.id)) invalid(path, 'duplicate series ID');
    ids.add(series.id);
    strings(series.title, 200, `${path} title`, true);
    if (typeof series.viewingStatus !== 'string' || !Object.hasOwn(VIEWING, series.viewingStatus)) {
      invalid(path, 'unknown viewing status');
    }
    if (typeof series.productionStatus !== 'string' || !Object.hasOwn(PRODUCTION, series.productionStatus)) {
      invalid(path, 'unknown production status');
    }
    list(series.seasons, 100, `${path} seasons`);
    let lastSeason = 0;
    for (const season of series.seasons) {
      fields(season, ['number', 'episodes'], `${path} season`);
      increasingNumber(season.number, lastSeason, 999, `${path} season number`);
      lastSeason = season.number;
      const seasonPath = `${path}, season ${season.number}`;
      list(season.episodes, 500, `${seasonPath} episodes`);
      let lastEpisode = 0;
      for (const episode of season.episodes) {
        fields(episode, ['number', 'title', 'watched'], `${seasonPath} episode`);
        increasingNumber(episode.number, lastEpisode, 9999, `${seasonPath} episode number`);
        lastEpisode = episode.number;
        strings(episode.title, 200, `${seasonPath} episode title`);
        if (/[\r\n]/.test(episode.title)) invalid(seasonPath, 'episode titles must be a single line');
        if (typeof episode.watched !== 'boolean') invalid(seasonPath, 'episode watched must be true or false');
      }
    }
  });
  return items;
}

function checkVersion(value) {
  if (value?.schemaVersion !== SCHEMA_VERSION) invalid('Schema', 'unsupported or missing schema version');
}

export function validateLibrary(value) {
  checkVersion(value);
  fields(value, ['schemaVersion', 'settings', 'series'], 'Backup');
  fields(value.settings, ['spoilerProtection'], 'Settings');
  if (typeof value.settings.spoilerProtection !== 'boolean') invalid('Settings', 'spoilerProtection must be true or false');
  validateSeries(value.series);
  return value;
}

export function validateCollection(value) {
  checkVersion(value);
  fields(value, ['schemaVersion', 'series'], 'Collection');
  return validateSeries(value.series);
}

export function mergeCollection(library, collection) {
  const existing = new Set(library.series.map(series => series.id));
  const collision = collection.find(series => existing.has(series.id));
  if (collision) throw new Error(`Series ID "${collision.id}" already exists. The collection was not imported.`);
  return validateLibrary({ ...library, series: [...library.series, ...collection] });
}

export function episodeCounts(series) {
  let total = 0;
  let watched = 0;
  for (const season of series.seasons) {
    total += season.episodes.length;
    for (const episode of season.episodes) watched += Number(episode.watched);
  }
  return { total, watched, percent: total ? Math.round(watched / total * 100) : 0 };
}

export function setWatched(series, scope, watched) {
  for (const season of series.seasons) {
    for (const episode of season.episodes) {
      const selected = scope.all
        || (scope.through !== undefined && season.number < scope.season)
        || (season.number === scope.season && (
          scope.episode === episode.number
          || (scope.through !== undefined && episode.number <= scope.through)
          || (scope.episode === undefined && scope.through === undefined)
        ));
      if (selected) episode.watched = watched;
    }
  }
}
