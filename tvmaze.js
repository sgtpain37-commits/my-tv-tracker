import { isEpisodeNumber, isSeasonNumber, isTvmazeId } from './model.js';

const api = 'https://api.tvmaze.com';
const hour = 3600_000;
const scope = new URL('.', import.meta.url).href;
const groups = { search: { limit: 40, items: new Map() }, programmes: { limit: 350, items: new Map() } };
const decoder = document.createElement('textarea');
const inFlight = new Map();
const catalogueVersion = 2;
let queue = Promise.resolve();
let nextRequest = 0;

export const TVMAZE = 'https://www.tvmaze.com/';
export const TVMAZE_LICENSE = 'https://creativecommons.org/licenses/by-sa/4.0/';

function text(value, length) {
  if (typeof value !== 'string') return '';
  const plain = value.replace(/<\/?(?:p|br|div|li)\b[^>]*>/gi, ' ').replace(/<[^>]*>/g, '');
  decoder.innerHTML = plain.replace(/</g, '&lt;');
  return decoder.value.replace(/\s+/g, ' ').trim().slice(0, length);
}

function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? value : '';
}

function image(value) {
  return typeof value === 'string' && /^https:\/\/static\.tvmaze\.com\/uploads\/images\/[a-z_]+\/\d+\/\d+\.(?:jpe?g|png|webp|gif)$/i.test(value) ? value : '';
}

function safeShowUrl(value, id) {
  return typeof value === 'string' && new RegExp(`^https://www\\.tvmaze\\.com/shows/${id}(?:/[a-z0-9-]+)?/?$`, 'i').test(value)
    ? value : `${TVMAZE}shows/${id}`;
}

function normalizeShow(value) {
  if (!isTvmazeId(value?.id)) return null;
  const name = text(value.name, 200);
  if (!name) return null;
  return {
    id: value.id, name, url: safeShowUrl(value.url, value.id),
    poster: image(value.image?.medium), artwork: image(value.image?.original),
    summary: text(value.summary, 6000), premiered: date(value.premiered),
    network: text(value.network?.name ?? value.webChannel?.name, 100),
    language: text(value.language, 60), type: text(value.type, 60),
    genres: Array.isArray(value.genres) ? value.genres.slice(0, 12).map(genre => text(genre, 60)).filter(Boolean) : [],
    productionStatus: value.status === 'Running' ? 'returning' : value.status === 'Ended' ? 'ended' : '',
  };
}

function normalizeBundle(value, id) {
  const show = normalizeShow(value);
  if (!show || show.id !== id) throw new Error('TVmaze returned incomplete programme information.');
  const embedded = value._embedded?.episodes;
  // A missing list is treated as an incomplete response, not an empty season history.
  const hasEpisodes = Array.isArray(embedded);
  const all = hasEpisodes ? embedded : [];
  const next = value._embedded?.nextepisode;
  const ids = new Set();
  let omitted = 0;
  const episodes = all.flatMap(episode => {
    if (!isTvmazeId(episode?.id) || !isSeasonNumber(episode.season) || !isEpisodeNumber(episode.number)
      || ids.has(episode.id)) {
      omitted++;
      return [];
    }
    ids.add(episode.id);
    return [{
      id: episode.id, season: episode.season, number: episode.number,
      name: text(episode.name, 200), summary: text(episode.summary, 4000),
      image: image(episode.image?.medium),
      airdate: date(episode.airdate) || (next?.id === episode.id ? date(next.airdate) : ''),
      airstamp: timestamp(episode.airstamp) ?? (next?.id === episode.id ? timestamp(next.airstamp) : null),
    }];
  });
  // The next-episode reference may be present before the regular episode list is updated.
  const nextEpisode = !ids.has(next?.id) && isTvmazeId(next?.id) ? {
    id: next.id,
    season: isSeasonNumber(next.season) ? next.season : null,
    number: isEpisodeNumber(next.number) ? next.number : null,
    name: text(next.name, 200), summary: text(next.summary, 4000), image: image(next.image?.medium),
    airdate: date(next.airdate), airstamp: timestamp(next.airstamp),
  } : null;
  return { show, episodes, nextEpisode, nextEpisodeId: isTvmazeId(next?.id) ? next.id : null, hasEpisodes, omitted };
}

function timestamp(value) {
  if (typeof value !== 'string' || !/T\d\d:\d\d/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

function cacheName(group) {
  // This public-only cache survives application shell updates.
  return `my-tv-tracker-tvmaze:${scope}:normalized-v1:${group}`;
}

function remember(group, key, entry) {
  const { items, limit } = groups[group];
  items.delete(key);
  items.set(key, entry);
  if (items.size > limit) items.delete(items.keys().next().value);
}

async function readCache(group, key) {
  const memory = groups[group].items.get(key);
  if (memory) return memory;
  try {
    if (!('caches' in window)) return null;
    const response = await (await caches.open(cacheName(group))).match(key);
    if (!response) return null;
    const entry = await response.json();
    remember(group, key, entry);
    return entry;
  } catch {
    return null;
  }
}

async function persist(group, key, entry) {
  remember(group, key, entry);
  try {
    if (!('caches' in window)) return;
    const cache = await caches.open(cacheName(group));
    await cache.put(key, new Response(JSON.stringify(entry), { headers: { 'Content-Type': 'application/json' } }));
    const keys = await cache.keys();
    const excess = keys.length - groups[group].limit;
    if (excess > 0) await Promise.all(keys.slice(0, excess).map(item => cache.delete(item)));
  } catch {
    // A cache quota or privacy restriction must not affect personal storage.
  }
}

function delay(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function fetchJson(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const cooldown = nextRequest - Date.now();
    if (cooldown > 10_000) throw new Error('TVmaze is rate limiting requests. Please wait and try again.');
    if (cooldown > 0) await delay(cooldown);
    if (!navigator.onLine) throw new Error('Offline. Connect to TVmaze to retrieve new information.');
    nextRequest = Date.now() + 550;
    let response;
    try {
      response = await fetch(url, {
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      throw new Error(navigator.onLine ? 'TVmaze could not be reached. Try again shortly.' : 'Offline. Connect to TVmaze to try again.');
    }
    if (response.status === 429) {
      const retryAfter = response.headers.get('Retry-After');
      const seconds = Number(retryAfter);
      const suggested = !retryAfter ? 0 : Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
      const wait = Math.max(3000, suggested || 0);
      nextRequest = Math.max(nextRequest, Date.now() + wait);
      if (attempt === 0 && wait <= 10_000) continue;
      throw new Error('TVmaze is rate limiting requests. Please wait and try again.');
    }
    if (!response.ok) {
      throw new Error(response.status === 404 ? 'This programme is no longer listed by TVmaze.'
        : `TVmaze returned an error (${response.status}). Try again shortly.`);
    }
    try {
      return await response.json();
    } catch {
      throw new Error('TVmaze returned an unreadable response.');
    }
  }
}

async function request(group, key, normalize, refresh) {
  const cached = await readCache(group, key);
  if (!navigator.onLine) {
    if (cached) return { ...cached, warning: 'Offline. Showing saved TVmaze information.' };
    throw new Error('Offline. No saved TVmaze information is available for this request.');
  }
  // Fetch fresh programme data once online: old normalized entries may have
  // dropped year-based seasons or episode zero. Keep them as offline fallback.
  const current = group !== 'programmes' || cached?.catalogueVersion === catalogueVersion;
  if (!refresh && cached && current && Date.now() - cached.savedAt < hour) return cached;
  if (!inFlight.has(key)) {
    const work = queue.then(async () => {
      try {
        const data = normalize(await fetchJson(key));
        // A temporarily incomplete programme response must not replace a usable list.
        if (cached?.data.hasEpisodes && data.hasEpisodes === false) {
          return { ...cached, warning: 'TVmaze did not return the episode list. Showing the previously saved information.' };
        }
        const entry = { data, savedAt: Date.now(), ...(group === 'programmes' ? { catalogueVersion } : {}) };
        await persist(group, key, entry);
        return entry;
      } catch (error) {
        if (cached) return { ...cached, warning: `${error.message} Showing saved information.` };
        throw error;
      }
    });
    queue = work.catch(() => {});
    inFlight.set(key, work);
    work.then(() => inFlight.delete(key), () => inFlight.delete(key));
  }
  return inFlight.get(key);
}

export function searchTvmaze(query, { refresh = false } = {}) {
  const url = new URL('/search/shows', api);
  url.searchParams.set('q', query);
  return request('search', url.href, data => {
    if (!Array.isArray(data)) throw new Error('TVmaze returned unreadable search results.');
    return data.slice(0, 30).map(result => normalizeShow(result?.show)).filter(Boolean);
  }, refresh);
}

function showKey(id) {
  if (!isTvmazeId(id)) throw new Error('Invalid TVmaze programme ID.');
  const url = new URL(`/shows/${id}`, api);
  url.searchParams.append('embed[]', 'episodes');
  url.searchParams.append('embed[]', 'nextepisode');
  return url.href;
}

export function loadProgramme(id, { refresh = false } = {}) {
  return request('programmes', showKey(id), value => normalizeBundle(value, id), refresh);
}

export function readProgramme(id) {
  return readCache('programmes', showKey(id));
}
