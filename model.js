export const VERSION = '1.1.4';
export const SCHEMA_VERSION = 3;
export const STORAGE_KEY = 'my-tv-tracker';
export const MAX_SEASON_NUMBER = 9999;
export const MAX_EPISODE_NUMBER = 9999;
export const VIEWING = {
  completed: 'Completed',
  watching: 'Watching',
  up_to_date: 'Up to Date',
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

function inRange(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

export function isSeasonNumber(value) {
  return inRange(value, 1, MAX_SEASON_NUMBER);
}

export function isEpisodeNumber(value) {
  return inRange(value, 0, MAX_EPISODE_NUMBER);
}

function increasingNumber(value, previous, min, max, path) {
  if (!inRange(value, min, max)) invalid(path, `expected an integer between ${min} and ${max}`);
  if (value <= previous) invalid(path, 'expected unique numbers in ascending order');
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

function isPremiereYear(value) {
  return Number.isInteger(value) && value >= 1800 && value <= 2199;
}

function validateProgress(series, path) {
  if (Object.hasOwn(series, 'premiereYear') && !isPremiereYear(series.premiereYear)) {
    invalid(path, 'premiereYear must be an integer between 1800 and 2199');
  }
  if (Object.hasOwn(series, 'progressUnknown') && typeof series.progressUnknown !== 'boolean') {
    invalid(path, 'progressUnknown must be true or false');
  }
  if (Object.hasOwn(series, 'nextEpisode')) {
    const next = series.nextEpisode;
    const nextPath = `${path} next episode`;
    fields(next, ['season', 'episode'], nextPath);
    increasingNumber(next.season, 0, 1, MAX_SEASON_NUMBER, `${nextPath} season number`);
    increasingNumber(next.episode, -1, 0, MAX_EPISODE_NUMBER, `${nextPath} episode number`);
  }
  if (Object.hasOwn(series, 'completedSeasons')) {
    list(series.completedSeasons, 100, `${path} completed seasons`);
    let previous = 0;
    for (const number of series.completedSeasons) {
      increasingNumber(number, previous, 1, MAX_SEASON_NUMBER, `${path} completed season number`);
      previous = number;
    }
  }
}

function validateSeries(items, version) {
  list(items, 10000, 'Series');
  const ids = new Set();
  const providerIds = new Set();
  const episodeOptional = version >= 2 ? ['tvmazeId'] : [];
  const seriesOptional = version >= 3
    ? ['tvmazeId', 'premiereYear', 'progressUnknown', 'nextEpisode', 'completedSeasons']
    : episodeOptional;
  items.forEach((series, index) => {
    const path = `Series ${index + 1}`;
    fields(series, ['id', 'title', 'viewingStatus', 'productionStatus', 'seasons'], path, seriesOptional);
    validateProgress(series, path);
    validateTvmazeId(series, providerIds, path);
    strings(series.id, 128, `${path} ID`, true);
    if (ids.has(series.id)) invalid(path, 'duplicate series ID');
    ids.add(series.id);
    strings(series.title, 200, `${path} title`, true);
    if (typeof series.viewingStatus !== 'string' || !Object.hasOwn(VIEWING, series.viewingStatus)
      || (version < 3 && series.viewingStatus === 'up_to_date')) {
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
      increasingNumber(season.number, lastSeason, 1, MAX_SEASON_NUMBER, `${path} season number`);
      lastSeason = season.number;
      const seasonPath = `${path}, season ${season.number}`;
      list(season.episodes, 500, `${seasonPath} episodes`);
      let lastEpisode = -1;
      for (const episode of season.episodes) {
        fields(episode, ['number', 'title', 'watched'], `${seasonPath} episode`, episodeOptional);
        if (Object.hasOwn(episode, 'tvmazeId') && !Object.hasOwn(series, 'tvmazeId')) {
          invalid(seasonPath, 'a TVmaze episode requires a linked programme');
        }
        validateTvmazeId(episode, episodeIds, seasonPath);
        increasingNumber(episode.number, lastEpisode, 0, MAX_EPISODE_NUMBER, `${seasonPath} episode number`);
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
  if (![1, 2, SCHEMA_VERSION].includes(value?.schemaVersion)) {
    invalid('Schema', 'unsupported or missing schema version');
  }
}

export function validateLibrary(value) {
  checkVersion(value);
  fields(value, ['schemaVersion', 'settings', 'series'], 'Backup');
  fields(value.settings, ['spoilerProtection'], 'Settings');
  if (typeof value.settings.spoilerProtection !== 'boolean') invalid('Settings', 'spoilerProtection must be true or false');
  validateSeries(value.series, value.schemaVersion);
  return value.schemaVersion === SCHEMA_VERSION ? value : { ...value, schemaVersion: SCHEMA_VERSION };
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
  const next = validateLibrary({ ...validateLibrary(library), series: [...library.series, ...collection] });
  const titles = new Map();
  for (const [index, series] of next.series.entries()) {
    const { name, year } = seriesIdentity(series);
    if (!name) continue;
    const entries = titles.get(name) || [];
    if (index >= library.series.length && entries.some(entry => (
      (!entry.tvmazeId || !series.tvmazeId) && yearsMatch(year, entry.year)
    ))) {
      throw new Error(`Possible duplicate title "${series.title}". Check the premiere years or TVmaze IDs before importing.`);
    }
    entries.push({ year, tvmazeId: series.tvmazeId });
    titles.set(name, entries);
  }
  return next;
}

export function legacyBackup(library) {
  if (library.series.some(series => series.viewingStatus === 'up_to_date' || series.progressUnknown
    || series.nextEpisode || series.completedSeasons?.length)) {
    throw new Error('Use Download Backup to keep Up to Date and recorded progress. A V1.0 backup cannot represent these fields.');
  }
  if (library.series.some(series => series.seasons.some(season =>
    season.number > 999 || season.episodes.some(episode => episode.number === 0)))) {
    throw new Error('Use Download Backup to keep seasons numbered above 999 and episode 0. V1.0 cannot read these numbers.');
  }
  return {
    schemaVersion: 1,
    settings: library.settings,
    series: library.series.map(series => ({
      id: series.id,
      title: series.title,
      viewingStatus: series.viewingStatus,
      productionStatus: series.productionStatus,
      seasons: series.seasons.map(season => ({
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
  const year = isPremiereYear(Number(suffixYear)) ? suffixYear : '';
  const name = (year ? value.slice(0, suffix.index) : value)
    .normalize('NFKD').toLowerCase().replace(/\p{M}|['’]/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return { name, year };
}

function seriesIdentity(series) {
  const { name, year } = titleKey(series.title);
  return { name, year: series.premiereYear ? String(series.premiereYear) : year };
}

function yearsMatch(first, second) {
  return !first || !second || first === second;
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
      const local = seriesIdentity(series);
      if (local.name !== title.name || !yearsMatch(year, local.year)) continue;
      candidates.push({ series, year: local.year });
    }
  }
  if (year) candidates.sort((a, b) => Number(b.year === year) - Number(a.year === year));
  return { candidates };
}

export function seriesFromTvmaze(bundle, existing, { preserveProductionStatus = false } = {}) {
  const { show, episodes } = bundle;
  const series = existing ? structuredClone(existing) : {
    id: `tvmaze-${show.id}`, title: show.name, viewingStatus: 'awaiting',
    productionStatus: 'unknown', seasons: [],
  };
  series.tvmazeId = show.id;
  const year = Number(show.premiered?.slice(0, 4));
  if (!seriesIdentity(series).year && isPremiereYear(year)) series.premiereYear = year;
  if (show.productionStatus && !preserveProductionStatus) series.productionStatus = show.productionStatus;

  // Existing keys stay put when TVmaze renumbers or removes an episode. IDs
  // preserve identity, while local positions still govern viewing controls.
  const seasons = new Map(series.seasons.map(season => [season.number, season]));
  const positions = new Map(series.seasons.map(season => [
    season.number, new Map(season.episodes.map(episode => [episode.number, episode])),
  ]));
  const linked = new Set(series.seasons.flatMap(season => season.episodes.map(episode => episode.tvmazeId)));
  let skipped = 0;
  for (const episode of episodes) {
    if (episode.cachedOnly) continue;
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
  return series.progressUnknown
    ? { total, watched: null, percent: null }
    : { total, watched, percent: total ? Math.round(watched / total * 100) : 0 };
}

function firstUnwatched(series, after) {
  for (const season of series.seasons) {
    if (after && season.number < after.season) continue;
    const episode = season.episodes.find(item => !item.watched
      && (!after || season.number > after.season || item.number > after.episode));
    if (episode) return { season: season.number, episode: episode.number };
  }
  return undefined;
}

export function nextToWatch(series) {
  if (series.nextEpisode) return series.nextEpisode;
  // A season-level report may describe episodes whose individual flags have
  // not been confirmed. Only derive a next episode from ordinary episode data.
  if (series.progressUnknown || series.completedSeasons?.length || series.viewingStatus === 'completed') return undefined;
  return firstUnwatched(series);
}

export function setWatched(series, scope, watched) {
  const next = series.nextEpisode;
  let markedNext = false;
  for (const season of series.seasons) {
    for (const episode of season.episodes) {
      const selected = scope.all
        || (scope.through !== undefined && season.number < scope.season)
        || (season.number === scope.season && (
          scope.episode === episode.number
          || (scope.through !== undefined && episode.number <= scope.through)
          || (scope.episode === undefined && scope.through === undefined)
        ));
      if (selected) {
        episode.watched = watched;
        if (watched && next?.season === season.number && next.episode === episode.number) markedNext = true;
      }
    }
  }
  if (scope.all && series.seasons.some(season => season.episodes.length)) delete series.progressUnknown;
  if (markedNext) {
    const following = firstUnwatched(series, next);
    if (following) series.nextEpisode = following;
    else delete series.nextEpisode;
  }
  if (!watched && series.completedSeasons) {
    const kept = scope.all ? [] : series.completedSeasons.filter(number => number !== scope.season);
    if (kept.length) series.completedSeasons = kept;
    else delete series.completedSeasons;
  }
}
