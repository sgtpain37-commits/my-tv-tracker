import {
  VERSION, SCHEMA_VERSION, STORAGE_KEY, VIEWING, PRODUCTION, freshLibrary, validateLibrary,
  validateCollection, mergeCollection, episodeCounts, setWatched, legacyBackup, seriesFromTvmaze, findTvmazeMatch, nextToWatch,
  MAX_SEASON_NUMBER, MAX_EPISODE_NUMBER, isSeasonNumber,
} from './model.js';
import {
  TVMAZE, TVMAZE_LICENSE, searchTvmaze, loadProgramme, readProgramme, needsProgrammeDetails, cacheProgrammePoster,
} from './tvmaze.js';

const paths = {
  tv: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="m8 3 4 3 4-3M9 22h6"/>',
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M9 21v-7h6v7"/>',
  library: '<rect x="3" y="4" width="4" height="16" rx="1"/><rect x="9" y="4" width="4" height="16" rx="1"/><path d="m16 5 3-1 4 15-4 1z"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-12 5h.01m3 0h.01m3 0h.01"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m10 3-.6 2.2-1.7 1-2.3-.6-2 3.5 1.7 1.6v2.6l-1.7 1.6 2 3.5 2.3-.6 1.7 1 .6 2.2h4l.6-2.2 1.7-1 2.3.6 2-3.5-1.7-1.6v-2.6l1.7-1.6-2-3.5-2.3.6-1.7-1L14 3z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  play: '<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z"/>',
  caughtUp: '<path d="M20 12a8 8 0 1 1-2.4-5.7M20 3v5h-5M8.5 12l2.2 2.2 4.8-4.9"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  stop: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  shield: '<path d="M12 22s7-3.5 7-10V5l-7-3-7 3v7c0 6.5 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4"/>',
};

const pages = {
  home: 'Home', library: 'Library', discover: 'Discover', upcoming: 'Upcoming',
  settings: 'Settings', about: 'About',
};

const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`;
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const main = document.querySelector('main');
const dialog = document.querySelector('#dialog');
const dialogBody = dialog.querySelector('.dialog-body');
const notice = document.querySelector('#notice');
const undoButton = document.querySelector('#undo');
const filters = { query: '', viewing: '', production: '', sort: 'title' };
let library = freshLibrary();
let storedRaw = null;
let storageError = '';
let unavailable = false;
let undo = null;
let opener = null;
let currentPage = '';
let discoverSearch = null;
let maintenance = null;
let missingDetails = null;
let detailsCheck = 0;

function loadStorage() {
  library = freshLibrary();
  storedRaw = null;
  storageError = '';
  unavailable = false;
  try {
    storedRaw = localStorage.getItem(STORAGE_KEY);
  } catch {
    unavailable = true;
    storageError = 'Browser storage is unavailable.';
    return;
  }
  if (storedRaw === null) return;
  try {
    library = validateLibrary(JSON.parse(storedRaw));
  } catch (error) {
    storageError = `The saved library could not be opened. ${error.message}`;
  }
}

function commit(next, message, { undoable = true, recover = false, noChangeMessage = 'No changes to save.', quiet = false } = {}) {
  try {
    if (unavailable || (storageError && !recover)) {
      throw new Error(unavailable ? storageError : 'Open Settings to recover your saved library first.');
    }
    if (localStorage.getItem(STORAGE_KEY) !== storedRaw) {
      throw new Error('The saved library changed in another tab. Reload this tab before trying again.');
    }
    const raw = JSON.stringify(validateLibrary(next));
    if (!storageError && raw === JSON.stringify(library)) {
      if (!quiet) tell(noChangeMessage);
      return true;
    }
    localStorage.setItem(STORAGE_KEY, raw);
    if (undoable) undo = { previous: library, raw };
    else undo = null;
    library = next;
    storedRaw = raw;
    storageError = '';
    if (!quiet) tell(message);
    else undoButton.hidden = !undo;
    return true;
  } catch (error) {
    tell(error.name === 'QuotaExceededError'
      ? 'Browser storage is full. Download a backup before freeing space.'
      : error.message);
    return false;
  }
}

function tell(message) {
  notice.hidden = false;
  document.querySelector('#notice-text').textContent = message;
  undoButton.hidden = !undo;
}

undoButton.addEventListener('click', () => {
  if (!undo || undo.raw !== storedRaw) return;
  const openSeries = dialogBody.querySelector('[data-series-id]')?.dataset.seriesId;
  const expanded = currentSeasons();
  if (commit(undo.previous, 'Last change undone.', { undoable: false })) {
    render();
    if (openSeries && findSeries(openSeries)) openDetail(openSeries, { expanded });
    else closeDialog();
  } else if (openSeries) {
    showProgressError(dialogBody);
  }
});

document.querySelector('#dismiss').addEventListener('click', () => { notice.hidden = true; });
document.querySelector('#add-series').addEventListener('click', () => openEditor());
document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault();
  main.focus();
});

function options(items, selected) {
  return Object.entries(items).map(([key, label]) =>
    `<option value="${key}" ${key === selected ? 'selected' : ''}>${label}</option>`).join('');
}

function page() {
  const hash = location.hash.slice(1);
  return Object.hasOwn(pages, hash) ? hash : 'home';
}

function emptyPanel(symbol, title, description, action = '') {
  return `<div class="empty panel"><span class="empty-icon">${icon(symbol)}</span>
    <h3>${title}</h3><p>${description}</p>${action}</div>`;
}

function nextEpisodeLabel(next) {
  return `Next: Season ${next.season}, Episode ${next.episode}`;
}

function progressLabel(series, progress, compact = false) {
  if (progress.watched === null) return 'Progress unknown';
  const reported = ['completed', 'up_to_date'].includes(series.viewingStatus) || series.completedSeasons?.length;
  if (reported && !progress.total) return 'No individual episodes recorded';
  const marked = reported && progress.watched < progress.total ? ' marked' : '';
  if (compact) return `${progress.watched} / ${progress.total} episodes${marked}`;
  return `${progress.watched} of ${progress.total} episodes${marked} watched`;
}

function seriesCard(series) {
  const progress = episodeCounts(series);
  const next = (series.nextEpisode || series.viewingStatus === 'watching') && nextToWatch(series);
  return `<article class="series-card panel">
    <div class="series-heading"><div${series.tvmazeId ? ` data-card-poster="${series.tvmazeId}"` : ''}>${artwork('', 'card-poster', '')}</div>
      <div><h3><button class="text-button series-title" type="button" data-open="${escape(series.id)}">${escape(series.title)}</button></h3>
      <p class="series-meta">${series.premiereYear ? `${series.premiereYear} · ` : ''}${PRODUCTION[series.productionStatus]} · ${series.seasons.length} ${series.seasons.length === 1 ? 'season' : 'seasons'}</p></div>
    </div>
    <div class="series-progress"><span class="pill ${series.viewingStatus}">${VIEWING[series.viewingStatus]}</span>
      <span>${progressLabel(series, progress, true)}</span></div>
    ${progress.percent === null || !progress.total ? '' : `<progress max="100" value="${progress.percent}" aria-label="${escape(series.title)} viewing progress"></progress>`}
    ${next ? `<p class="series-meta">${nextEpisodeLabel(next)}</p>` : ''}
  </article>`;
}

function showCardPosters(container) {
  for (const slot of container.querySelectorAll('[data-card-poster]')) {
    readProgramme(Number(slot.dataset.cardPoster)).then(entry => {
      const poster = entry?.data?.show?.poster;
      if (slot.isConnected && poster) slot.innerHTML = artwork(poster, 'card-poster', '');
    });
  }
}

function homeView() {
  const statIcons = { completed: 'check', watching: 'play', up_to_date: 'caughtUp', awaiting: 'clock', abandoned: 'stop' };
  const stats = Object.entries(VIEWING).map(([key, label]) => {
    const count = library.series.filter(series => series.viewingStatus === key).length;
    return `<a href="#library" class="stat panel ${key}" data-viewing="${key}">
      <span class="stat-icon">${icon(statIcons[key])}</span>
      <span class="stat-value">${count}</span><span class="stat-label">${label}</span>
    </a>`;
  }).join('');
  const watching = library.series.filter(series => series.viewingStatus === 'watching').slice(0, 3);
  return `<section class="hero" aria-labelledby="hero-title">
      <div class="hero-copy"><h1 id="hero-title">Your TV.<br><em>Your pace.</em></h1>
      <p>Discover. Watch. Track. Never miss a moment.</p>
      <a class="button primary" href="#library" data-reset>Browse Library ${icon('arrow')}</a></div>
    </section>
    <section class="dashboard-section"><div class="section-head"><h2>Viewing overview</h2></div>
      <div class="stats">${stats}</div>
    </section>
    <section class="dashboard-section"><div class="section-head"><h2>Continue watching</h2>
      <a class="quiet-link" href="#library" data-reset>View library ${icon('arrow')}</a></div>
      ${watching.length ? `<div class="series-grid">${watching.map(seriesCard).join('')}</div>`
        : emptyPanel('tv', 'Nothing in progress', library.series.length
          ? 'Set a series to Watching to see it here.' : 'Add a series to start building your watchlist.',
          library.series.length ? '' : '<button class="button secondary small" type="button" data-add>Add your first series</button>')}
    </section>`;
}

function libraryView() {
  return `<div class="page-heading"><h1>Library</h1><p>Manage your series and keep track of every episode.</p></div>
    <div class="filter-bar">
      <label class="search-field">${icon('search')}<span class="sr-only">Search series</span>
        <input type="search" id="search" placeholder="Search series…" value="${escape(filters.query)}"></label>
      <label><span class="sr-only">Viewing status</span><select id="viewing-filter" aria-label="Viewing status">
        ${options({ '': 'All viewing statuses', ...VIEWING }, filters.viewing)}</select></label>
      <label><span class="sr-only">Production status</span><select id="production-filter" aria-label="Production status">
        ${options({ '': 'All production statuses', ...PRODUCTION }, filters.production)}</select></label>
      <label><span class="sr-only">Sort by</span><select id="sort" aria-label="Sort by">
        ${options({ title: 'Title A–Z', reverse: 'Title Z–A', progress: 'Highest progress', recent: 'Recently added' }, filters.sort)}</select></label>
    </div><p class="result-count" id="result-count" role="status"></p><div id="results"></div>`;
}

function drawResults() {
  const results = main.querySelector('#results');
  if (!results) return;
  const query = filters.query.trim().toLocaleLowerCase();
  const matches = library.series.filter(series => (
    (!query || series.title.toLocaleLowerCase().includes(query))
    && (!filters.viewing || series.viewingStatus === filters.viewing)
    && (!filters.production || series.productionStatus === filters.production)
  ));
  const byTitle = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
  if (filters.sort === 'recent') matches.reverse();
  else if (filters.sort === 'reverse') matches.sort((a, b) => byTitle(b, a));
  else if (filters.sort === 'progress') {
    const percentages = new Map(matches.map(series => [series.id, episodeCounts(series).percent ?? -1]));
    matches.sort((a, b) => percentages.get(b.id) - percentages.get(a.id) || byTitle(a, b));
  } else matches.sort(byTitle);
  main.querySelector('#result-count').textContent = `${matches.length} series`;
  results.innerHTML = matches.length ? `<div class="series-grid">${matches.map(seriesCard).join('')}</div>`
    : library.series.length
      ? emptyPanel('search', 'No matching series', 'Try a different search or clear the filters.', '<button class="button secondary" type="button" data-clear>Clear filters</button>')
      : emptyPanel('library', 'Your library is empty', 'Add a series manually or import a collection from Settings.', '<button class="button secondary" type="button" data-add>Add Series</button>');
  showCardPosters(results);
}

function attribution(show) {
  return `<p class="attribution"><a href="${escape(show?.url || TVMAZE)}" target="_blank" rel="noopener noreferrer">${show ? 'Programme on TVmaze' : 'Data from TVmaze'}</a>
    <a href="${TVMAZE_LICENSE}" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a></p>`;
}

function artwork(src, className, alt) {
  if (!src) return `<span class="${className} artwork">${icon('tv')}</span>`;
  return `<span class="${className} artwork">${icon('tv')}<img src="${escape(src)}" alt="${escape(alt)}" loading="lazy" crossorigin="anonymous" referrerpolicy="no-referrer"></span>`;
}

function searchForm(value = '') {
  return `<form class="tv-search" data-tv-search>
    <label><span class="sr-only">Programme name</span><input type="search" name="query" required maxlength="200" placeholder="Search programmes…" value="${escape(value)}"></label>
    <button type="submit" class="button primary">${icon('search')}Search TVmaze</button>
    </form><div role="status" class="tv-state" data-tv-status></div><div data-tv-results></div>`;
}

function discoverView() {
  return `<div class="page-heading"><h1>Discover</h1><p>Search TVmaze and add programmes with their seasons and episodes.</p></div>
    ${searchForm(discoverSearch?.query)}${attribution()}`;
}

function programmeFacts(show) {
  return [show.premiered.slice(0, 4), show.network, show.type, show.language, ...show.genres].filter(Boolean).join(' · ');
}

function showSearchResults(container, entry, localId) {
  const state = container.querySelector('[data-tv-status]');
  const results = container.querySelector('[data-tv-results]');
  state.textContent = entry.warning || `${entry.data.length} ${entry.data.length === 1 ? 'result' : 'results'}`;
  results.innerHTML = entry.data.length ? `<div class="programme-grid">${entry.data.map(show => {
    const existing = library.series.find(series => series.tvmazeId === show.id);
    const action = existing
      ? localId ? '<button class="button small secondary" type="button" disabled>Already in Library</button>'
        : `<button class="button small secondary" type="button" data-open="${escape(existing.id)}">In Library</button>`
      : `<button type="button" class="button small secondary" data-maze-add="${show.id}" ${storageError ? 'disabled' : ''}>${localId ? 'Select Programme' : 'Add to Library'}</button>`;
    return `<article class="programme-card panel">
      ${artwork(show.poster, 'poster', `Poster for ${show.name}`)}
      <div class="programme-card-copy"><h3>${escape(show.name)}</h3>
      <p class="series-meta">${escape(programmeFacts(show) || 'Programme details unavailable')}</p>
      <div class="actions">${action}</div>${attribution(show)}</div></article>`;
  }).join('')}</div>` : emptyPanel('search', 'No programmes found', 'Try another title or a shorter search.');
}

function bindTvSearch(container, localId) {
  const form = container.querySelector('[data-tv-search]');
  const state = container.querySelector('[data-tv-status]');
  const results = container.querySelector('[data-tv-results]');
  const submit = form.querySelector('button');
  if (!localId && discoverSearch) showSearchResults(container, discoverSearch.entry);
  else state.textContent = navigator.onLine ? 'Enter a programme title to find it on TVmaze.' : 'Offline. Previously saved searches are available.';
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const query = form.elements.query.value.trim();
    if (!query) {
      state.textContent = 'Enter a programme title to search.';
      return;
    }
    const repeat = form.dataset.lastQuery === query;
    form.dataset.lastQuery = query;
    state.textContent = 'Searching TVmaze…';
    results.replaceChildren();
    submit.disabled = true;
    try {
      const entry = await searchTvmaze(query, { refresh: repeat });
      if (!form.isConnected) return;
      if (!localId) discoverSearch = { query, entry };
      showSearchResults(container, entry, localId);
    } catch (error) {
      if (form.isConnected) state.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
}

function openLinkSearch(localId) {
  const series = findSeries(localId);
  if (!series || series.tvmazeId || storageError) return;
  modal('Link to TVmaze', `<div data-link-for="${escape(localId)}">
    <p class="dialog-description">Choose the TVmaze record for “${escape(series.title)}”. Existing episodes and viewing progress will be kept.</p>
    ${searchForm(series.title)}${attribution()}</div>`, '[name="query"]');
  bindTvSearch(dialogBody.querySelector('[data-link-for]'), localId);
}

function syncMessage(entry, skipped) {
  const parts = [];
  if (entry.warning) parts.push(entry.warning);
  if (!entry.data.hasEpisodes) parts.push('TVmaze did not provide a numbered episode list.');
  if (entry.data.omitted) parts.push(`${entry.data.omitted} unnumbered, unsupported or duplicate episode entries were skipped.`);
  if (skipped) parts.push(`${skipped} TVmaze entries could not be added because of existing episode numbering or library limits.`);
  return parts.join(' ');
}

function applyProgramme(entry, localId, { quiet = false } = {}) {
  const { show } = entry.data;
  const prior = localId === undefined ? undefined : findSeries(localId);
  const duplicate = library.series.find(series => series.tvmazeId === show.id && series.id !== localId);
  if (duplicate || (localId !== undefined && (!prior || (prior.tvmazeId && prior.tvmazeId !== show.id)))) {
    tell(duplicate ? 'This TVmaze programme is already in your library.' : 'This series changed. Open it again before linking.');
    return false;
  }
  const { series, skipped } = seriesFromTvmaze(entry.data, prior, { preserveProductionStatus: Boolean(prior?.tvmazeId) });
  // Manual IDs are user-provided, so avoid a collision with an unlinked import.
  if (!prior && findSeries(series.id)) series.id = crypto.randomUUID();
  const next = { ...library, series: prior
    ? library.series.map(item => item.id === prior.id ? series : item) : [...library.series, series] };
  const message = prior?.tvmazeId ? 'TVmaze information refreshed. Viewing progress kept.'
    : prior ? 'Series linked to TVmaze. Viewing progress kept.' : 'TVmaze programme added.';
  if (!commit(next, message, { noChangeMessage: prior?.tvmazeId ? message : undefined, quiet })) return false;
  const syncNote = [prior?.tvmazeId ? message : '', syncMessage(entry, skipped)].filter(Boolean).join(' ');
  return { id: series.id, syncNote, skipped };
}

function saveProgramme(entry, localId) {
  const applied = applyProgramme(entry, localId);
  if (!applied) return false;
  render();
  openDetail(applied.id, { syncNote: applied.syncNote });
  return true;
}

function reviewLegacyMatch(entry, candidates) {
  const { show } = entry.data;
  modal('Review possible library matches', `
    <p class="dialog-description">Choose an existing entry for “${escape(show.name)}”${show.premiered ? ` (${escape(show.premiered.slice(0, 4))})` : ''}. Merging keeps the selected entry’s viewing status and watched episodes. Add a separate series if these are different programmes.</p>
    <form data-legacy-merge>
      <fieldset class="legacy-matches"><legend>Existing library entries</legend>${candidates.map(({ series, year }) => {
        const { watched, total } = episodeCounts(series);
        return `<label class="legacy-option">
          <input type="radio" name="seriesId" value="${escape(series.id)}" required>
          <span><strong>${escape(series.title)}</strong><small>${year ? `Premiere year ${year}` : 'No premiere year recorded'} · ${VIEWING[series.viewingStatus]} · ${watched === null ? 'Progress unknown' : `${watched}/${total} watched`}</small></span>
        </label>`;
      }).join('')}</fieldset>
      <p class="form-error" role="alert" hidden></p>
      <div class="dialog-footer">
        <button type="button" class="button secondary" data-close>Cancel</button>
        <button type="button" class="button secondary" data-add-separate>Add as Separate Series</button>
        <button type="submit" class="button primary" disabled>Merge and Link</button>
      </div>
    </form>`);
  const form = dialogBody.querySelector('[data-legacy-merge]');
  function save(id) {
    if (saveProgramme(entry, id)) return;
    const error = form.querySelector('.form-error');
    error.textContent = document.querySelector('#notice-text').textContent;
    error.hidden = false;
  }
  form.addEventListener('change', () => {
    form.querySelector('[type="submit"]').disabled = false;
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    save(new FormData(form).get('seriesId'));
  });
  form.querySelector('[data-add-separate]').onclick = () => save();
}

async function chooseProgramme(button) {
  const id = Number(button.dataset.mazeAdd);
  const link = button.closest('[data-link-for]');
  const localId = link?.dataset.linkFor;
  const state = (link || main).querySelector('[data-tv-status]');
  if (!state || storageError) return;
  button.disabled = true;
  state.textContent = 'Loading programme and episodes…';
  try {
    const entry = await loadProgramme(id);
    if (!button.isConnected || (link ? !dialog.open : dialog.open)) return;
    if (link) {
      const nodes = [...dialogBody.children];
      confirmChange({
        title: 'Link this programme?',
        message: `Link to “${entry.data.show.name}”${entry.data.show.premiered ? ` (${entry.data.show.premiered.slice(0, 4)})` : ''}? Existing unlinked episodes will be matched by season and episode number.`,
        label: 'Link Programme',
        back: () => {
          dialogBody.replaceChildren(...nodes);
          state.textContent = '';
          button.focus();
        },
        action: () => saveProgramme(entry, localId),
      });
    } else {
      const { linked, candidates } = findTvmazeMatch(library, entry.data.show);
      if (linked) openDetail(linked.id);
      else if (candidates.length) {
        state.textContent = '';
        reviewLegacyMatch(entry, candidates);
      } else if (!saveProgramme(entry)) state.textContent = document.querySelector('#notice-text').textContent;
    }
  } catch (error) {
    if (button.isConnected) state.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function upcomingView() {
  return `<div class="page-heading"><h1>Upcoming</h1><p>Upcoming episodes for linked programmes. Air times use your device’s time zone.</p></div>
    <div id="upcoming-results" aria-busy="true"><p class="tv-state" role="status">Loading saved schedules…</p></div>${attribution()}`;
}

function calendarDay(now) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function dateLabel(episode) {
  if (episode.airstamp !== null) {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(episode.airstamp);
  }
  if (!episode.airdate) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(episode.airdate));
}

function episodeMayShow(episode) {
  return !library.settings.spoilerProtection || episode?.watched === true;
}

async function drawUpcoming() {
  const container = main.querySelector('#upcoming-results');
  const linked = library.series.filter(series => series.tvmazeId);
  const sources = await Promise.all(linked.map(async series => ({ series, entry: await readProgramme(series.tvmazeId) })));
  if (!container?.isConnected) return;
  const now = new Date();
  const today = calendarDay(now);
  const dated = [];
  const undated = [];
  for (const { series, entry } of sources) {
    if (!entry) continue;
    const { episodes, nextEpisode, nextEpisodeId } = entry.data;
    const known = new Map(series.seasons.flatMap(season => season.episodes
      .filter(episode => episode.tvmazeId).map(episode => [episode.tvmazeId, episode])));
    for (const episode of nextEpisode ? [...episodes, nextEpisode] : episodes) {
      if (episode.cachedOnly) continue;
      const { airstamp, airdate } = episode;
      const day = airstamp === null ? airdate : calendarDay(new Date(airstamp));
      const row = { series, episode, day, visible: episodeMayShow(known.get(episode.id)) };
      if (airstamp === null ? day >= today : airstamp >= now.getTime()) dated.push(row);
      else if (!day && episode.id === nextEpisodeId) undated.push(row);
    }
  }
  const sortTime = row => row.episode.airstamp ?? Number.MAX_SAFE_INTEGER;
  dated.sort((a, b) => a.day.localeCompare(b.day) || sortTime(a) - sortTime(b) || a.series.title.localeCompare(b.series.title));

  const rows = items => items.map(({ series, episode, day, visible }) => {
    const dateTime = episode.airstamp === null ? day : new Date(episode.airstamp).toISOString();
    const schedule = dateTime
      ? `<time datetime="${dateTime}" class="schedule-date">${dateLabel(episode)}${episode.airstamp === null ? ' · Time TBA' : ''}</time>`
      : '<span class="schedule-date">Air date to be announced</span>';
    return `<li class="schedule-row panel">
      <div><h3><button type="button" class="text-button" data-open="${escape(series.id)}">${escape(series.title)}</button></h3>
        <p>${episode.season !== null && episode.number !== null ? `Season ${episode.season} · Episode ${episode.number}` : 'Next episode'}${visible && episode.name ? ` · ${escape(episode.name)}` : ''}</p></div>
      ${schedule}</li>`;
  }).join('');
  const state = navigator.onLine ? 'Schedules use saved TVmaze data. Refresh a programme to check for changes.'
    : 'Offline. Showing saved schedules.';
  container.setAttribute('aria-busy', 'false');
  container.innerHTML = linked.length ? `<p class="tv-state" role="status">${state}</p>
    ${dated.length ? `<ul class="schedule-list">${rows(dated)}</ul>` : ''}
    ${undated.length ? `<section class="dashboard-section"><h2>Air date to be announced</h2><ul class="schedule-list">${rows(undated)}</ul></section>` : ''}
    ${!dated.length && !undated.length ? emptyPanel('calendar', 'No upcoming episodes in saved schedules', 'Refresh a linked programme to check for new air dates.') : ''}
    <details class="panel schedule-programmes"><summary>Refresh a programme schedule</summary><div class="actions">
      ${sources.map(({ series, entry }) => `<button type="button" class="button secondary small" data-open="${escape(series.id)}" title="${entry ? `Saved ${new Date(entry.savedAt).toLocaleDateString()}` : 'Schedule not cached'}">${escape(series.title)}</button>`).join('')}
    </div></details>`
    : emptyPanel('calendar', 'No linked programmes', 'Add programmes from Discover or link an existing series to TVmaze.',
      '<a href="#discover" class="button secondary">Search Discover</a>');
}

function programmeDetail(entry) {
  if (!entry) return '<p class="field-help">No TVmaze details are saved on this device. Refresh when online.</p>';
  const { show, hasEpisodes, omitted } = entry.data;
  return `<div class="programme-summary panel">
    ${artwork(show.poster, 'poster detail-poster', `Poster for ${show.name}`)}
    <div><h3>${escape(show.name)}</h3><p class="series-meta">${escape(programmeFacts(show) || 'Programme details unavailable')}</p>
    ${!library.settings.spoilerProtection && show.summary ? `<p class="programme-synopsis">${escape(show.summary)}</p>` : ''}
    ${attribution(show)}
    ${show.artwork ? `<a class="quiet-link" href="${escape(show.artwork)}" target="_blank" rel="noopener noreferrer">View full poster</a>` : ''}
    <p class="series-meta">${navigator.onLine ? 'Saved' : 'Offline · Saved'} ${escape(new Date(entry.savedAt).toLocaleString())}</p>
    ${!hasEpisodes || omitted ? `<p class="field-help">${escape(syncMessage(entry, 0))}</p>` : ''}</div></div>`;
}

function paintProgrammeDetail(detail, entry) {
  detail.querySelector('[data-programme-info]').innerHTML = programmeDetail(entry);
  if (!entry) return;
  const map = new Map(entry.data.episodes.map(episode => [episode.id, episode]));
  for (const slot of detail.querySelectorAll('[data-provider-episode]')) {
    const episode = map.get(Number(slot.dataset.providerEpisode));
    if (!episode) continue;
    const row = slot.closest('.episode');
    const title = row.querySelector('[data-episode-title]');
    // A manually authored title takes precedence over the provider title.
    if (!title.textContent && episode.name) title.textContent = ` · ${episode.name}`;
    slot.innerHTML = `${episode.image ? artwork(episode.image, 'episode-art', '') : ''}
      ${episode.summary ? `<p>${escape(episode.summary)}</p>` : ''}`;
    slot.hidden = !episode.image && !episode.summary;
  }
}

async function refreshProgramme(detail, series) {
  const status = detail.querySelector('[data-sync-state]');
  const button = detail.querySelector('[data-refresh]');
  button.disabled = true;
  status.textContent = 'Refreshing TVmaze information…';
  try {
    const entry = await loadProgramme(series.tvmazeId, { refresh: true });
    if (!dialog.open || !detail.isConnected) return;
    if (entry.warning) {
      status.textContent = entry.warning;
      paintProgrammeDetail(detail, entry);
    } else if (!saveProgramme(entry, series.id)) status.textContent = document.querySelector('#notice-text').textContent;
  } catch (error) {
    if (detail.isConnected) status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function checkMissingDetails() {
  const panel = main.querySelector('[data-maintenance]');
  if (!panel) return;
  const linked = library.series.filter(series => series.tvmazeId);
  const check = ++detailsCheck;
  missingDetails = null;
  paintMaintenance();
  const results = await Promise.all(linked.map(async series => ({
    id: series.id, missing: needsProgrammeDetails(await readProgramme(series.tvmazeId), series),
  })));
  if (!panel.isConnected || check !== detailsCheck) return;
  missingDetails = results.filter(result => result.missing).length;
  paintMaintenance();
}

function paintMaintenance() {
  const panel = main.querySelector('[data-maintenance]');
  if (!panel) return;
  const run = maintenance;
  const running = Boolean(run?.running);
  const linked = library.series.filter(series => series.tvmazeId).length;
  const count = panel.querySelector('[data-maintenance-count]');
  count.textContent = storageError ? 'Recover your library first.' : missingDetails === null ? 'Checking saved details…'
    : `${missingDetails} of ${linked} linked programmes require refresh.`;
  const ready = navigator.onLine && !storageError && !running;
  panel.querySelector('[data-maintenance-online]').hidden = navigator.onLine;
  panel.querySelector('[data-maintenance-action="missing"]').disabled = !ready || !missingDetails;
  panel.querySelector('[data-maintenance-action="all"]').disabled = !ready || !linked;
  panel.querySelector('[data-maintenance-action="retry"]').disabled = !ready || !run?.failed.length;
  panel.querySelector('[data-maintenance-action="retry"]').hidden = !run?.failed.length;
  panel.querySelector('[data-maintenance-action="cancel"]').hidden = !running;
  panel.querySelector('[data-maintenance-action="cancel"]').disabled = Boolean(run?.controller.signal.aborted);
  const summary = panel.querySelector('[data-maintenance-summary]');
  summary.hidden = !run;
  if (!run) return;
  const progress = panel.querySelector('progress');
  progress.max = run.total || 1;
  progress.value = run.completed;
  panel.querySelector('[data-maintenance-progress]').textContent = `${run.completed} / ${run.total} completed`;
  panel.querySelector('[data-maintenance-status]').textContent = run.current ? `Refreshing ${run.current}…` : run.message;
  panel.querySelector('[data-maintenance-results]').textContent =
    `${run.success} successful · ${run.skipped} skipped · ${run.failed.length} failed`;
  const failures = panel.querySelector('[data-maintenance-errors]');
  failures.hidden = !run.failed.length;
  failures.querySelector('ul').innerHTML = run.failed.map(({ title, reason }) =>
    `<li><strong>${escape(title)}</strong> · ${escape(reason)}</li>`).join('');
  const notes = panel.querySelector('[data-maintenance-notes]');
  notes.hidden = !run.notes.length;
  notes.querySelector('ul').innerHTML = run.notes.map(({ title, message }) =>
    `<li><strong>${escape(title)}</strong> · ${escape(message)}</li>`).join('');
}

function cancelMaintenance() {
  if (!maintenance?.running) return;
  maintenance.controller.abort();
  maintenance.current = '';
  maintenance.message = 'Cancelling refresh…';
  paintMaintenance();
}

async function refreshLibrary(mode) {
  if (maintenance?.running || storageError || !navigator.onLine) return;
  const last = maintenance;
  const targets = mode === 'retry' ? last?.failed ?? [] : library.series;
  const linked = targets.filter(series => series.tvmazeId);
  const run = {
    controller: new AbortController(), running: true, total: linked.length,
    completed: 0, success: 0, skipped: 0, failed: [], notes: [], current: '', message: 'Preparing refresh…',
  };
  const { signal } = run.controller;
  maintenance = run;
  paintMaintenance();

  async function refreshLinked() {
    for (const target of linked) {
      if (signal.aborted) break;
      const prior = findSeries(target.id);
      try {
        if (prior?.tvmazeId !== target.tvmazeId
          || (mode === 'missing' && !needsProgrammeDetails(await readProgramme(target.tvmazeId), prior))) {
          run.skipped++;
        } else {
          signal.throwIfAborted();
          run.current = prior.title;
          paintMaintenance();
          const entry = await loadProgramme(target.tvmazeId, { refresh: true, signal });
          signal.throwIfAborted();
          if (entry.warning) throw new Error(entry.warning);
          if (!entry.data.episodes.length && prior.seasons.some(season => season.episodes.length)) {
            throw new Error('TVmaze returned an empty catalogue. Existing episodes were kept.');
          }
          if (findSeries(target.id)?.tvmazeId !== target.tvmazeId) {
            run.skipped++;
          } else {
            const applied = applyProgramme(entry, target.id, { quiet: true });
            if (!applied) throw new Error(document.querySelector('#notice-text').textContent);
            const message = syncMessage(entry, applied.skipped);
            if (message) run.notes.push({ title: prior.title, message });
            run.success++;
            await cacheProgrammePoster(entry.data.show.poster, signal);
          }
        }
      } catch (error) {
        if (signal.aborted) break;
        run.failed.push({ id: target.id, tvmazeId: target.tvmazeId, title: prior?.title ?? target.title, reason: error.message });
      }
      run.completed++;
      run.current = '';
      if (!signal.aborted) paintMaintenance();
    }
  }

  try {
    if (navigator.locks) {
      await navigator.locks.request(`${STORAGE_KEY}-bulk-tvmaze-refresh`, { ifAvailable: true }, async lock => {
        if (lock) await refreshLinked();
        else run.message = 'A library refresh is already running in another tab.';
      });
    } else await refreshLinked();
    if (run.message === 'Preparing refresh…') run.message = 'Library refresh complete.';
    if (signal.aborted) run.message = `Refresh cancelled. ${run.total - run.completed} programmes left to check.`;
  } catch (error) {
    run.message = error.message;
  } finally {
    run.running = false;
    run.current = '';
    if (currentPage === 'settings') checkMissingDetails();
    else if (!dialog.open) render();
  }
}

function settingsView() {
  return `<div class="page-heading"><h1>Settings</h1><p>Manage spoilers and make a copy of your library.</p></div>
    <section class="panel setting"><span class="setting-icon">${icon('shield')}</span><div class="setting-copy">
      <h2>Spoiler protection</h2><p>Hide titles, descriptions and images for unwatched episodes.</p></div>
      <label class="switch"><input id="spoilers" aria-label="Spoiler protection" type="checkbox" ${library.settings.spoilerProtection ? 'checked' : ''} ${storageError ? 'disabled' : ''}><span></span></label>
    </section>
    <section class="panel setting stack-mobile"><span class="setting-icon">${icon('download')}</span><div class="setting-copy">
      <h2>Backup and restore</h2><p>Download your library and settings as JSON. The standard backup keeps all progress fields. Restoring a backup replaces the current library and settings.</p></div>
      <div class="actions">
        <button type="button" class="button secondary" data-export ${unavailable ? 'disabled' : ''}>${storageError ? 'Download saved data' : 'Download Backup'}</button>
        <button type="button" class="button secondary" data-file="restore" ${unavailable ? 'disabled' : ''}>Restore Backup</button>
        ${!storageError ? '<button type="button" class="button secondary" data-export="legacy">Download V1.0-compatible Backup</button>' : ''}
      </div>
    </section>
    <section class="panel setting stack-mobile"><span class="setting-icon">${icon('upload')}</span><div class="setting-copy">
      <h2>Import collection</h2><p>Add a schema 1, 2 or 3 collection JSON file to your library. Existing series and settings are kept.</p></div>
      <button type="button" class="button secondary" data-file="import" ${storageError ? 'disabled' : ''}>Import Collection</button>
    </section>
    <section class="panel setting stack-mobile" data-maintenance>
      <span class="setting-icon">${icon('tv')}</span><div class="setting-copy">
        <h2>TVmaze Library Maintenance</h2>
        <p data-maintenance-count>Checking saved details…</p>
        <p data-maintenance-online hidden>Connect to the internet to refresh linked programmes.</p>
      </div>
      <div class="actions">
        <button type="button" class="button primary" data-maintenance-action="missing" disabled>Refresh Missing Details</button>
        <button type="button" class="button secondary" data-maintenance-action="all" disabled>Refresh Entire Library</button>
        <button type="button" class="button secondary" data-maintenance-action="retry" hidden>Retry Failed Refreshes</button>
        <button type="button" class="button secondary" data-maintenance-action="cancel" hidden>Cancel</button>
      </div>
      <div class="maintenance-summary" data-maintenance-summary hidden>
        <progress max="1" value="0" aria-label="TVmaze refresh progress"></progress>
        <div role="status"><p data-maintenance-progress></p><p data-maintenance-status></p><p data-maintenance-results></p></div>
        <details data-maintenance-errors hidden><summary>Failed programmes and reasons</summary><ul></ul></details>
        <details data-maintenance-notes hidden><summary>Catalogue entries skipped during refresh</summary><ul></ul></details>
      </div>
    </section>
    <a class="quiet-link settings-about" href="#about">About My TV Tracker ${icon('arrow')}</a>
    <input type="file" id="json-file" accept=".json,application/json" hidden>`;
}

function aboutView() {
  return `<div class="page-heading"><h1>About My TV Tracker</h1><p>Discover. Watch. Track. Never miss a moment.</p></div>
    <section class="panel about-panel"><h2>Version ${VERSION}</h2>
      <p>My TV Tracker is a personal TV watchlist. Your library, episode progress and preferences are stored in this browser. You can download a JSON backup from Settings.</p>
    </section>
    <section class="panel about-panel"><h2>Changelog</h2><h3>${VERSION} · Bulk TVmaze refresh</h3>
      <p>Refresh missing TVmaze details or all linked programmes from Settings, with progress, cancellation and retries.</p>
      <h3>1.1.3 · Catalogue compatibility</h3>
      <p>Year-based season numbers and episode 0 are supported in the library, TVmaze catalogues and backups.</p>
      <h3>1.1.2 · Collection import preparation</h3>
      <p>Up to Date, unknown progress, explicit next episodes, recorded completed seasons and premiere years.</p>
      <h3>1.1.1 · Duplicate series handling</h3>
      <p>Discover checks TVmaze IDs first and lets you review possible matches in your manual or restored library. Linking keeps your existing viewing progress.</p>
      <h3>1.1.0 · Live television integration</h3>
      <p>TVmaze search, artwork, programme linking, refresh and upcoming episodes. Existing libraries and V1.0 backups can be opened directly.</p>
      <h3>1.0.0 · Foundation</h3>
      <p>Manual library management, episode and season tracking, spoiler protection, collection import, backup and restore, and offline support.</p>
    </section>
    <section class="panel about-panel"><h2>Development roadmap</h2><ul>
      <li>Improve schedule filters and programme discovery.</li>
      <li>Import the existing collection after it is supplied.</li>
    </ul></section>
    <section class="panel about-panel"><h2>Programme data</h2>
      <p>Programme data is provided by TVmaze under CC BY-SA 4.0. Artwork is displayed from TVmaze. Descriptions are displayed as plain text and some fields are shortened. Search terms and requested programme IDs go directly to TVmaze. Viewing progress, library backups and settings stay on this device.</p>
      ${attribution()}</section>`;
}

function render({ focus = false } = {}) {
  currentPage = page();
  document.querySelector('#location-label').textContent = pages[currentPage];
  const locationIcon = { about: 'info', discover: 'compass', upcoming: 'calendar' };
  document.querySelector('#location-icon').innerHTML = icon(locationIcon[currentPage] || currentPage);
  document.querySelectorAll('.nav a, .about-link').forEach(link => {
    if (link.hash === `#${currentPage}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  document.querySelector('#add-series').disabled = Boolean(storageError);
  document.title = currentPage === 'home' ? 'My TV Tracker' : `${pages[currentPage]} | My TV Tracker`;
  const content = {
    home: homeView, library: libraryView, discover: discoverView,
    upcoming: upcomingView, settings: settingsView, about: aboutView,
  }[currentPage]();
  main.innerHTML = (storageError ? `<div class="storage-error" role="alert">${escape(storageError)}
    ${unavailable ? 'Check your browser storage settings.' : 'Download the saved data in Settings before replacing it with a valid backup.'}</div>` : '') + content;
  if (currentPage === 'home') showCardPosters(main);
  if (currentPage === 'library') drawResults();
  if (currentPage === 'discover') bindTvSearch(main);
  if (currentPage === 'upcoming') drawUpcoming();
  if (currentPage === 'settings') checkMissingDetails();
  if (focus) main.focus({ preventScroll: true });
}

function resetFilters() {
  Object.assign(filters, { query: '', viewing: '', production: '', sort: 'title' });
}

function findSeries(id, state = library) {
  return state.series.find(series => series.id === id);
}

function modal(title, body, focusSelector) {
  if (!dialog.open) opener = document.activeElement;
  dialogBody.innerHTML = `<div class="dialog-head"><h2 id="dialog-title" tabindex="-1">${escape(title)}</h2>
    <button class="icon-button" type="button" aria-label="Close dialog" data-close>${icon('close')}</button></div>${body}`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  dialogBody.querySelector(focusSelector || '#dialog-title')?.focus({ preventScroll: true });
}

function closeDialog() {
  if (!dialog.open) return;
  dialog.close();
  dialogBody.replaceChildren();
}

dialog.addEventListener('close', () => {
  if (dialog.open) return;
  dialogBody.replaceChildren();
  const target = opener?.isConnected && !opener.disabled ? opener : main;
  target.focus({ preventScroll: true });
  opener = null;
});

function confirmChange({ title, message, label, action, back, danger = false, extra = '' }) {
  modal(title, `<p class="dialog-description">${escape(message)}</p>${extra}
    <p class="form-error" role="alert" hidden></p>
    <div class="dialog-footer"><button type="button" class="button secondary" data-cancel>Cancel</button>
    <button type="button" class="button ${danger ? 'danger' : 'primary'}" data-confirm>${label}</button></div>`, '[data-cancel]');
  dialogBody.querySelector('[data-cancel]').onclick = back || closeDialog;
  dialogBody.querySelector('[data-confirm]').onclick = () => {
    if (action() === false) {
      const error = dialogBody.querySelector('.form-error');
      error.textContent = document.querySelector('#notice-text').textContent;
      error.hidden = false;
    }
  };
}

function seasonFields(season = { number: '', episodes: [] }, original = '') {
  const titles = season.episodes.map(episode => episodeMayShow(episode) ? episode.title : '').join('\n').replace(/\n+$/, '');
  const editor = document.createElement('fieldset');
  editor.className = 'season-fields';
  editor.dataset.original = original;
  editor.innerHTML = `<div class="season-form-row">
    <label>Season number<input name="seasonNumber" type="number" min="1" max="${MAX_SEASON_NUMBER}" step="1" required value="${season.number}"></label>
    <label>Episode count<input name="episodeCount" type="number" min="0" max="500" step="1" required value="${season.episodes.length}"></label>
    <button type="button" class="icon-button" aria-label="Remove season" data-remove-season>${icon('close')}</button>
    </div><label class="check-row"><input name="includeEpisodeZero" type="checkbox" ${season.episodes[0]?.number === 0 ? 'checked' : ''}>Include episode 0 in this count</label>
    <details><summary>Episode titles (optional)</summary>
    <label class="title-lines">One title per line, in episode order. With spoiler protection on, blank lines preserve hidden titles.
      <textarea rows="3" name="episodeTitles" placeholder="Optional episode titles"></textarea>
    </label></details>`;
  // Assign through the DOM so editor text is never interpreted as markup.
  const titleInput = editor.querySelector('textarea');
  titleInput.value = titles;
  titleInput.defaultValue = titles;
  const includeZero = editor.querySelector('[name="includeEpisodeZero"]');
  let zeroTitle = '';
  let originalZeroTitle = '';
  includeZero.onchange = () => {
    const current = titleInput.value.split('\n');
    const defaults = titleInput.defaultValue.split('\n');
    if (includeZero.checked) {
      current.unshift(zeroTitle);
      defaults.unshift(originalZeroTitle);
    } else {
      zeroTitle = current.shift();
      originalZeroTitle = defaults.shift();
    }
    titleInput.defaultValue = defaults.join('\n');
    titleInput.value = current.join('\n');
  };
  return editor;
}

function openEditor(id) {
  if (storageError) return;
  const original = id === undefined ? undefined : findSeries(id);
  if (id !== undefined && !original) return;
  modal(original ? 'Edit series' : 'Add series', `<form id="series-form">
    <label>Series title<input name="title" required maxlength="200" placeholder="Enter a series title" value="${escape(original?.title || '')}"></label>
    <div class="form-grid">
      <div><label for="editor-viewing">Viewing status</label><select id="editor-viewing" name="viewingStatus">${options(VIEWING, original?.viewingStatus || 'awaiting')}</select></div>
      <div><label for="editor-production">Production status</label><select id="editor-production" name="productionStatus">${options(PRODUCTION, original?.productionStatus || 'unknown')}</select></div>
      <div><label for="editor-year">Premiere year (optional)</label><input id="editor-year" name="premiereYear" type="number" min="1800" max="2199" step="1" value="${original?.premiereYear ?? ''}"></div>
    </div>
    <p class="field-help editor-hint">Up to Date means you’ve watched all currently available episodes and the programme may return.</p>
    <fieldset class="editor-progress">
      <legend>Recorded progress</legend>
      <label class="check-row"><input type="checkbox" name="progressUnknown" ${original?.progressUnknown ? 'checked' : ''}>Progress unknown</label>
      <div class="form-grid">
        <label>Next season (optional)<input type="number" name="nextSeason" min="1" max="${MAX_SEASON_NUMBER}" step="1" value="${original?.nextEpisode?.season ?? ''}"></label>
        <label>Next episode (optional)<input type="number" name="nextEpisode" min="0" max="${MAX_EPISODE_NUMBER}" step="1" value="${original?.nextEpisode?.episode ?? ''}"></label>
      </div>
      <label>Completed seasons (optional)<input name="completedSeasons" aria-describedby="completed-seasons-help" placeholder="1, 2, 3" value="${original?.completedSeasons?.join(', ') || ''}"></label>
      <p id="completed-seasons-help" class="field-help">Separate season numbers with commas. This record leaves individual episode marks as they are.</p>
    </fieldset>
    <div class="section-head form-section"><h3>Seasons</h3><button type="button" class="button secondary small" data-add-season>${icon('plus')}Add Season</button></div>
    <p class="field-help">Add season numbers and episode counts to track progress. You can add episodes later.</p>
    <div id="season-fields"></div>
    <p role="alert" class="form-error" hidden></p>
    <div class="dialog-footer"><button type="button" class="button secondary" data-close>Cancel</button><button type="submit" class="button primary">Save Series</button></div>
    </form>`, '[name="title"]');
  const fieldsContainer = dialogBody.querySelector('#season-fields');
  for (const season of original?.seasons || []) fieldsContainer.append(seasonFields(season, season.number));
  const form = dialogBody.querySelector('form');

  fieldsContainer.onclick = event => {
    const remove = event.target.closest('[data-remove-season]');
    if (!remove) return;
    const row = remove.closest('fieldset');
    const nextFocus = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    (nextFocus?.querySelector('input') || form.querySelector('[data-add-season]')).focus();
  };

  dialogBody.querySelector('[data-add-season]').onclick = () => {
    if (fieldsContainer.children.length >= 100) return showError('A series can contain up to 100 seasons.');
    const numbers = new Set([...fieldsContainer.querySelectorAll('[name="seasonNumber"]')].map(input => Number(input.value)));
    let number = 1;
    while (numbers.has(number)) number++;
    const newRow = seasonFields({ number, episodes: [] });
    fieldsContainer.append(newRow);
    newRow.querySelector('[name="episodeCount"]').focus();
  };

  function showError(message) {
    const error = form.querySelector('.form-error');
    error.textContent = message;
    error.hidden = false;
  }

  form.onsubmit = event => {
    event.preventDefault();
    const data = new FormData(form);
    const title = data.get('title').trim();
    if (!title) return showError('Enter a series title.');
    const nextSeason = data.get('nextSeason');
    const nextEpisode = data.get('nextEpisode');
    if ((nextSeason === '') !== (nextEpisode === '')) return showError('Enter both the next season and episode, or leave both blank.');
    const seasonList = data.get('completedSeasons').trim();
    const completedSeasons = seasonList ? seasonList.split(',').map(number => number.trim()) : [];
    if (completedSeasons.some(number => !/^\d{1,4}$/.test(number) || !isSeasonNumber(Number(number)))) {
      return showError(`Enter completed season numbers from 1 to ${MAX_SEASON_NUMBER}, separated by commas.`);
    }
    const completed = [...new Set(completedSeasons.map(Number))].sort((a, b) => a - b);
    let removed = original?.seasons.reduce((total, season) => total + season.episodes.length, 0) || 0;
    const seasons = [];
    const seasonNumbers = new Set();
    for (const row of fieldsContainer.children) {
      const number = Number(row.querySelector('[name="seasonNumber"]').value);
      const count = Number(row.querySelector('[name="episodeCount"]').value);
      const includeZero = row.querySelector('[name="includeEpisodeZero"]').checked;
      if (includeZero && count === 0) return showError(`Count episode 0 as one episode in season ${number}.`);
      if (seasonNumbers.has(number)) return showError(`Season ${number} appears more than once.`);
      seasonNumbers.add(number);
      const existing = original?.seasons.find(season => season.number === Number(row.dataset.original))?.episodes || [];
      const existingZero = existing[0]?.number === 0 ? existing[0] : undefined;
      const retained = existing.filter(episode => episode.number !== 0);
      if (includeZero) retained.unshift(existingZero);
      const titleInput = row.querySelector('textarea');
      const titles = titleInput.value.split('\n');
      while (titles.at(-1) === '') titles.pop();
      if (titleInput.value !== titleInput.defaultValue && titles.length > count) {
        return showError(`Season ${number} has more title lines than episodes.`);
      }
      removed -= retained.slice(0, count).filter(Boolean).length;
      let lastNumber = existing.at(-1)?.number ?? 0;
      const episodes = Array.from({ length: count }, (_, index) => ({
        number: retained[index]?.number ?? (includeZero && index === 0 ? 0 : ++lastNumber),
        title: titleInput.value === titleInput.defaultValue || (!titles[index] && !episodeMayShow(retained[index]))
          ? retained[index]?.title || '' : titles[index] || '',
        watched: retained[index]?.watched ?? false,
        ...(retained[index]?.tvmazeId ? { tvmazeId: retained[index].tvmazeId } : {}),
      }));
      seasons.push({ number, episodes });
    }
    seasons.sort((a, b) => a.number - b.number);
    const next = structuredClone(library);
    const series = { id: original?.id || crypto.randomUUID(), title,
      viewingStatus: data.get('viewingStatus'), productionStatus: data.get('productionStatus'), seasons,
      ...(original?.tvmazeId ? { tvmazeId: original.tvmazeId } : {}),
      ...(data.get('premiereYear') ? { premiereYear: Number(data.get('premiereYear')) } : {}),
      ...(data.has('progressUnknown') || Object.hasOwn(original ?? {}, 'progressUnknown')
        ? { progressUnknown: data.has('progressUnknown') } : {}),
      ...(nextSeason ? { nextEpisode: { season: Number(nextSeason), episode: Number(nextEpisode) } } : {}),
      ...(completed.length ? { completedSeasons: completed } : {}) };
    if (original) next.series[next.series.findIndex(item => item.id === id)] = series;
    else next.series.push(series);
    const save = () => {
      if (!commit(next, original ? 'Series updated.' : 'Series added.')) {
        showError(document.querySelector('#notice-text').textContent);
        return false;
      }
      if (original) {
        render();
        openDetail(id);
      } else {
        closeDialog();
        resetFilters();
        if (page() === 'library') render({ focus: true });
        else location.hash = 'library';
      }
      return true;
    };
    if (!removed) return save();
    const nodes = [...dialogBody.children];
    const back = () => {
      dialogBody.replaceChildren(...nodes);
      form.querySelector('[type="submit"]').focus();
    };
    confirmChange({
      title: 'Remove episodes?', message: `Saving will remove ${removed} episode ${removed === 1 ? 'entry' : 'entries'} and any associated progress or titles.`,
      label: 'Save Changes', action: save, back, danger: true,
    });
  };
}

function currentSeasons() {
  return [...dialogBody.querySelectorAll('.season[open]')].map(item => Number(item.dataset.season));
}

function showProgressError(container) {
  const error = container.querySelector('.form-error');
  error.textContent = document.querySelector('#notice-text').textContent;
  error.hidden = false;
}

function openDetail(id, { expanded, target, scroll = 0, syncNote = '' } = {}) {
  const series = findSeries(id);
  if (!series) return;
  const progress = episodeCounts(series);
  const next = nextToWatch(series);
  const openSeasons = expanded ?? [next?.season ?? series.seasons[0]?.number];
  const reportedSeasons = series.completedSeasons || [];

  const seasons = series.seasons.map(season => {
    const watched = season.episodes.filter(episode => episode.watched).length;
    const total = season.episodes.length;
    const report = reportedSeasons.includes(season.number) ? 'Recorded complete'
      : series.progressUnknown ? 'Progress unknown' : `${watched} / ${total} watched`;
    const episodes = season.episodes.map(episode => {
      const visible = episodeMayShow(episode);
      const displayTitle = visible && episode.title ? ` · ${escape(episode.title)}` : '';
      const providerSlot = visible && episode.tvmazeId
        ? `<div class="episode-details" data-provider-episode="${episode.tvmazeId}" hidden></div>` : '';
      return `<li class="episode"><label>
        <input type="checkbox" data-episode="${episode.number}" ${episode.watched ? 'checked' : ''}>
        <span>Episode ${episode.number}<span class="episode-title" data-episode-title>${displayTitle}</span></span>
      </label><button type="button" class="button small secondary" data-through="${episode.number}" aria-label="Watched up to here, season ${season.number} episode ${episode.number}">Watched up to here</button>${providerSlot}</li>`;
    }).join('');
    return `<details class="season" data-season="${season.number}" ${openSeasons.includes(season.number) ? 'open' : ''}>
      <summary><span>Season ${season.number}</span><small>${report}</small>${icon('chevron')}</summary>
      ${total ? `<div class="season-body"><button type="button" class="button secondary small" data-season-mark="${watched !== total}">${watched === total ? 'Unmark season' : 'Mark season watched'}</button>
        <ol class="episode-list">${episodes}</ol></div>` : '<p class="season-body">No episodes added for this season.</p>'}
      </details>`;
  }).join('');

  modal(series.title, `<div class="detail" data-series-id="${escape(id)}">
    ${series.tvmazeId ? '<div data-programme-info><p class="field-help">Loading saved TVmaze details…</p></div>' : ''}
    <div class="detail-summary"><span class="pill ${series.viewingStatus}">${VIEWING[series.viewingStatus]}</span>
      <span>Production: ${PRODUCTION[series.productionStatus]}</span>
      ${series.premiereYear ? `<span>Premiered ${series.premiereYear}</span>` : ''}</div>
    <div class="detail-progress"><span>${progressLabel(series, progress)}</span>
      ${progress.percent === null || !progress.total ? '' : `<strong>${progress.percent}%</strong>`}</div>
    ${progress.percent === null || !progress.total ? ''
      : `<progress max="100" value="${progress.percent}" aria-label="Series viewing progress"></progress>`}
    ${next ? `<p class="detail-progress">${nextEpisodeLabel(next)}</p>` : ''}
    ${reportedSeasons.length ? `<p class="detail-progress">Recorded completed seasons: ${reportedSeasons.join(', ')}</p>` : ''}
    <div class="actions detail-actions"><button type="button" class="button secondary small" data-edit>Edit Series</button>
      ${series.tvmazeId ? '<button type="button" class="button secondary small" data-refresh>Refresh from TVmaze</button>'
        : '<button type="button" class="button secondary small" data-link>Link to TVmaze</button>'}
      ${progress.total ? `<button type="button" class="button secondary small" data-series-mark="${progress.watched !== progress.total}">${progress.watched === progress.total ? 'Unmark all episodes' : 'Mark series watched'}</button>` : ''}
      ${undo ? '<button type="button" class="button secondary small" data-undo>Undo Last Change</button>' : ''}
      <button type="button" class="button small text-danger" data-delete>Remove Series</button></div>
    <p class="form-error" role="alert" hidden></p>
    ${series.tvmazeId ? `<p class="tv-state sync-state" data-sync-state role="status">${escape(syncNote)}</p>` : ''}
    <div class="season-list">${seasons || '<p class="field-help">Edit the series to add seasons and episodes.</p>'}</div>
    </div>`, target);
  dialog.scrollTop = scroll;

  const detail = dialogBody.querySelector('.detail');
  if (series.progressUnknown) {
    for (const input of detail.querySelectorAll('[data-episode]:not(:checked)')) input.indeterminate = true;
  }
  detail.querySelector('[data-edit]').onclick = () => openEditor(id);
  if (series.tvmazeId) {
    detail.querySelector('[data-refresh]').onclick = () => refreshProgramme(detail, series);
    readProgramme(series.tvmazeId).then(entry => {
      if (detail.isConnected && dialog.open) paintProgrammeDetail(detail, entry);
    });
  } else {
    detail.querySelector('[data-link]').onclick = () => openLinkSearch(id);
  }
  detail.querySelector('[data-undo]')?.addEventListener('click', () => undoButton.click());
  detail.querySelector('[data-delete]').onclick = () => {
    const expanded = currentSeasons();
    confirmChange({
      title: 'Remove series?', message: `“${series.title}” and its episode progress will be removed from your library.`,
      label: 'Remove Series', danger: true, back: () => openDetail(id, { expanded, target: '[data-delete]' }),
      action: () => {
        if (!commit({ ...library, series: library.series.filter(item => item.id !== id) }, 'Series removed.')) return false;
        closeDialog();
        render();
        return true;
      },
    });
  };

  function changeProgress(scope, watched, target, bulkMessage) {
    const expanded = currentSeasons();
    const scroll = dialog.scrollTop;
    const next = structuredClone(library);
    setWatched(findSeries(id, next), scope, watched);
    const apply = () => {
      if (!commit(next, watched ? 'Progress marked as watched.' : 'Progress marked as unwatched.')) return false;
      render();
      openDetail(id, { expanded, target, scroll });
      return true;
    };
    if (bulkMessage) {
      confirmChange({ title: 'Update viewing progress?', message: bulkMessage, label: 'Confirm',
        action: apply, back: () => openDetail(id, { expanded, target, scroll }) });
    } else if (!apply()) {
      showProgressError(detail);
      return false;
    }
    return true;
  }

  detail.querySelector('[data-series-mark]')?.addEventListener('click', event => {
    const watched = event.currentTarget.dataset.seriesMark === 'true';
    changeProgress({ all: true }, watched, '[data-series-mark]',
      `Mark every recorded episode of “${series.title}” as ${watched ? 'watched' : 'unwatched'}?`);
  });

  detail.addEventListener('change', event => {
    const control = event.target.closest('[data-episode]');
    if (!control) return;
    const number = Number(control.dataset.episode);
    const season = Number(control.closest('.season').dataset.season);
    if (!changeProgress({ season, episode: number }, control.checked, `[data-season="${season}"] [data-episode="${number}"]`)) {
      control.checked = !control.checked;
      control.indeterminate = Boolean(series.progressUnknown && !control.checked);
    }
  });

  detail.addEventListener('click', event => {
    const control = event.target.closest('[data-season-mark], [data-through]');
    if (!control) return;
    const season = Number(control.closest('.season').dataset.season);
    if (control.hasAttribute('data-through')) {
      const through = Number(control.dataset.through);
      changeProgress({ season, through }, true, `[data-season="${season}"] [data-through="${through}"]`,
        `Mark all recorded episodes through season ${season}, episode ${through}, as watched? This includes earlier seasons.`);
    } else {
      const watched = control.dataset.seasonMark === 'true';
      changeProgress({ season }, watched, `[data-season="${season}"] [data-season-mark]`,
        `Mark every recorded episode in season ${season} as ${watched ? 'watched' : 'unwatched'}?`);
    }
  });
}

function exportBackup(legacy = false) {
  if (unavailable) return;
  let contents;
  try {
    contents = storageError ? storedRaw : JSON.stringify(legacy ? legacyBackup(library) : library, null, 2);
  } catch (error) {
    tell(error.message);
    return;
  }
  const blob = new Blob([contents], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const format = storageError ? 'recovery' : legacy ? 'v1.0-backup' : 'backup';
  link.download = `my-tv-tracker-${format}-${new Date().toISOString().slice(0, 10)}.json`;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function readJson(file, mode) {
  if (!file) return;
  const rawBeforeReading = storedRaw;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error('Choose a JSON file of 10 MB or less.');
    const data = JSON.parse(await file.text());
    if (rawBeforeReading !== storedRaw) throw new Error('The saved library changed. Choose the file again.');
    const restoring = mode === 'restore';
    const next = restoring ? validateLibrary(data) : mergeCollection(library, validateCollection(data));
    const incoming = restoring ? next.series.length : data.series.length;
    if (!restoring && incoming === 0) return tell('The collection contains no series to import.');
    const action = () => {
      if (!commit(next, restoring ? 'Backup restored.' : `Imported ${incoming} series.`,
        { recover: restoring, undoable: !storageError })) return false;
      if (restoring) cancelMaintenance();
      closeDialog();
      render();
      return true;
    };
    const count = library.series.length;
    const versionNote = restoring && data.schemaVersion < SCHEMA_VERSION
      ? ` This schema ${data.schemaVersion} backup will be upgraded when saved.` : '';
    confirmChange({
      title: restoring ? 'Restore backup?' : 'Import collection?',
      message: restoring
        ? (storageError
          ? `Replace the unreadable saved data with ${incoming} series and the settings from this file?`
          : `Replace your current library of ${count} series and its settings with ${incoming} series and the settings from this file?${versionNote}`)
        : `Add ${incoming} series to your current library of ${count} series?`,
      label: restoring ? 'Restore Backup' : 'Import Collection',
      danger: restoring,
      extra: restoring ? '<button type="button" class="button secondary small" data-export>Download Current Data First</button>' : '',
      action,
    });
  } catch (error) {
    tell(error instanceof SyntaxError ? 'This file is not valid JSON.' : error.message);
  }
}

main.addEventListener('input', event => {
  if (event.target.id !== 'search') return;
  filters.query = event.target.value;
  drawResults();
});

main.addEventListener('change', event => {
  const filter = { 'viewing-filter': 'viewing', 'production-filter': 'production', sort: 'sort' }[event.target.id];
  if (filter) {
    filters[filter] = event.target.value;
    drawResults();
  }
  if (event.target.id === 'spoilers') {
    const next = { ...library, settings: { spoilerProtection: event.target.checked } };
    if (!commit(next, event.target.checked ? 'Spoiler protection enabled.' : 'Spoiler protection disabled.')) {
      event.target.checked = library.settings.spoilerProtection;
    }
  }
  if (event.target.id === 'json-file') {
    const file = event.target.files[0];
    event.target.value = '';
    readJson(file, event.target.dataset.mode);
  }
});

document.addEventListener('click', event => {
  const control = event.target.closest('button, a');
  if (!control) return;
  if (control.matches('[data-add]')) openEditor();
  if (control.matches('[data-open]')) openDetail(control.dataset.open);
  if (control.matches('[data-clear]')) {
    resetFilters();
    render();
    main.querySelector('#search')?.focus();
  }
  if (control.matches('[data-viewing]')) {
    resetFilters();
    filters.viewing = control.dataset.viewing;
  }
  if (control.matches('[data-reset], .nav a[href="#library"]')) {
    resetFilters();
    if (page() === 'library') render({ focus: true });
  }
  if (control.matches('[data-file]')) {
    const input = main.querySelector('#json-file');
    input.dataset.mode = control.dataset.file;
    input.click();
  }
  if (control.matches('[data-export]')) exportBackup(control.dataset.export === 'legacy');
  if (control.matches('[data-maintenance-action]')) {
    const mode = control.dataset.maintenanceAction;
    if (mode === 'cancel') cancelMaintenance();
    else refreshLibrary(mode);
  }
  if (control.matches('[data-maze-add]')) chooseProgramme(control);
  if (control.matches('[data-close]')) closeDialog();
});

document.addEventListener('error', event => {
  if (event.target instanceof HTMLImageElement) {
    const image = event.target;
    if (image.closest('.artwork')) image.hidden = true;
  }
}, true);

for (const event of ['online', 'offline']) {
  window.addEventListener(event, () => {
    if (currentPage === 'upcoming') drawUpcoming();
    if (currentPage === 'settings') paintMaintenance();
    const state = main.querySelector('[data-tv-status]');
    if (state && !navigator.onLine) state.textContent = 'Offline. Previously saved searches are available.';
  });
}

window.addEventListener('hashchange', () => {
  closeDialog();
  render({ focus: true });
  window.scrollTo(0, 0);
});

window.addEventListener('storage', event => {
  if (event.storageArea !== localStorage || (event.key !== STORAGE_KEY && event.key !== null)) return;
  if (dialog.open) return;
  cancelMaintenance();
  undo = null;
  loadStorage();
  render();
  tell('Library updated from another tab.');
});

document.querySelectorAll('[data-icon]').forEach(element => { element.innerHTML = icon(element.dataset.icon); });
loadStorage();
render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Offline setup failed:', error));
  });
}
