export const VERSION = '1.1.1';
export const SCHEMA_VERSION = 2;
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

function fields(value, expected, path, optional = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path, 'expected an object');
  for (const key of expected) {
    if (!Object.hasOwn(value, key)) invalid(path, `missing "${key}"`);
  }
  for (const key of Object.keys(value)) {
    if (!expected.includes(key) && !optional.includes(key)) invalid(path, `unexpected field "${key}"`);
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

export function isTvmazeId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function validateTvmazeId(value, seen, path) {
  if (!Object.hasOwn(value, 'tvmazeId')) return;
  if (!isTvmazeId(value.tvmazeId)) invalid(path, 'invalid TVmaze ID');
  if (seen.has(value.tvmazeId)) invalid(path, 'duplicate TVmaze ID');
  seen.add(value.tvmazeId);
}

function validateSeries(items, version) {
  list(items, 10000, 'Series');
  const ids = new Set();
  const providerIds = new Set();
  const optional = version === SCHEMA_VERSION ? ['tvmazeId'] : [];
  items.forEach((series, index) => {
    const path = `Series ${index + 1}`;
    fields(series, ['id', 'title', 'viewingStatus', 'productionStatus', 'seasons'], path, optional);
    validateTvmazeId(series, providerIds, path);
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
    const episodeIds = new Set();
    let lastSeason = 0;
    for (const season of series.seasons) {
      fields(season, ['number', 'episodes'], `${path} season`);
      increasingNumber(season.number, lastSeason, 999, `${path} season number`);
      lastSeason = season.number;
      const seasonPath = `${path}, season ${season.number}`;
      list(season.episodes, 500, `${seasonPath} episodes`);
      let lastEpisode = 0;
      for (const episode of season.episodes) {
        fields(episode, ['number', 'title', 'watched'], `${seasonPath} episode`, optional);
        if (Object.hasOwn(episode, 'tvmazeId') && !Object.hasOwn(series, 'tvmazeId')) {
          invalid(seasonPath, 'a TVmaze episode requires a linked programme');
        }
        validateTvmazeId(episode, episodeIds, seasonPath);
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
  if (value?.schemaVersion !== 1 && value?.schemaVersion !== SCHEMA_VERSION) {
    invalid('Schema', 'unsupported or missing schema version');
  }
}

export function validateLibrary(value) {
  checkVersion(value);
  fields(value, ['schemaVersion', 'settings', 'series'], 'Backup');
  fields(value.settings, ['spoilerProtection'], 'Settings');
  if (typeof value.settings.spoilerProtection !== 'boolean') invalid('Settings', 'spoilerProtection must be true or false');
  validateSeries(value.series, value.schemaVersion);
  return value.schemaVersion === 1 ? { ...value, schemaVersion: SCHEMA_VERSION } : value;
}

export function validateCollection(value) {
  checkVersion(value);
  fields(value, ['schemaVersion', 'series'], 'Collection');
  return validateSeries(value.series, value.schemaVersion);
}

export function mergeCollection(library, collection) {
  const existing = new Set(library.series.map(series => series.id));
  const collision = collection.find(series => existing.has(series.id));
  if (collision) throw new Error(`Series ID "${collision.id}" already exists. The collection was not imported.`);
  return validateLibrary({ ...library, series: [...library.series, ...collection] });
}

export function legacyBackup(library) {
  return {
    schemaVersion: 1,
    settings: library.settings,
    series: library.series.map(({ tvmazeId, seasons, ...series }) => ({
      ...series,
      seasons: seasons.map(season => ({
        number: season.number,
        episodes: season.episodes.map(({ number, title, watched }) => ({ number, title, watched })),
      })),
    })),
  };
}

function titleKey(title) {
  const value = title.normalize('NFKC').trim();
  // Only a delimited trailing year is a qualifier. Titles such as "1883"
  // and "Space 1999" keep their numbers.
  const suffix = /(?:\((\d{4})\)|\[(\d{4})\]|\s[-–—]\s*(\d{4}))$/.exec(value);
  const suffixYear = suffix?.[1] || suffix?.[2] || suffix?.[3];
  const year = suffixYear >= 1800 && suffixYear <= 2199 ? suffixYear : '';
  const name = (year ? value.slice(0, suffix.index) : value)
    .normalize('NFKD').toLowerCase().replace(/\p{M}|['’]/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return { name, year };
}

export function findTvmazeMatch(library, show) {
  const linked = library.series.find(series => series.tvmazeId === show.id);
  if (linked) return { linked, candidates: [] };

  const title = titleKey(show.name);
  const year = show.premiered?.slice(0, 4) || title.year;
  const candidates = [];
  if (title.name) {
    for (const series of library.series) {
      // A different provider ID already identifies this as a separate show.
      if (series.tvmazeId) continue;
      const local = titleKey(series.title);
      if (local.name !== title.name || (year && local.year && year !== local.year)) continue;
      candidates.push({ series, year: local.year });
    }
  }
  if (year) candidates.sort((a, b) => Number(b.year === year) - Number(a.year === year));
  return { candidates };
}

export function seriesFromTvmaze(bundle, existing) {
  const { show, episodes } = bundle;
  const series = existing ? structuredClone(existing) : {
    id: `tvmaze-${show.id}`, title: show.name, viewingStatus: 'awaiting',
    productionStatus: 'unknown', seasons: [],
  };
  series.tvmazeId = show.id;
  if (show.productionStatus) series.productionStatus = show.productionStatus;

  // Existing keys stay put when TVmaze renumbers or removes an episode. IDs
  // preserve identity, while local positions still govern viewing controls.
  const seasons = new Map(series.seasons.map(season => [season.number, season]));
  const positions = new Map(series.seasons.map(season => [
    season.number, new Map(season.episodes.map(episode => [episode.number, episode])),
  ]));
  const linked = new Set(series.seasons.flatMap(season => season.episodes.map(episode => episode.tvmazeId)));
  let skipped = 0;
  for (const episode of episodes) {
    if (linked.has(episode.id)) continue;
    let season = seasons.get(episode.season);
    const prior = positions.get(episode.season)?.get(episode.number);
    if (prior) {
      if (prior.tvmazeId) skipped++;
      else {
        prior.tvmazeId = episode.id;
        linked.add(episode.id);
      }
      continue;
    }
    if ((!season && seasons.size >= 100) || season?.episodes.length >= 500) {
      skipped++;
      continue;
    }
    if (!season) {
      season = { number: episode.season, episodes: [] };
      seasons.set(episode.season, season);
      positions.set(episode.season, new Map());
      series.seasons.push(season);
    }
    const added = { number: episode.number, title: '', watched: false, tvmazeId: episode.id };
    season.episodes.push(added);
    positions.get(episode.season).set(episode.number, added);
    linked.add(episode.id);
  }
  series.seasons.sort((a, b) => a.number - b.number);
  for (const season of series.seasons) season.episodes.sort((a, b) => a.number - b.number);
  return { series, skipped };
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
