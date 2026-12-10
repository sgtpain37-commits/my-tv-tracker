import {
  VERSION, STORAGE_KEY, VIEWING, PRODUCTION, freshLibrary, validateLibrary,
  validateCollection, mergeCollection, episodeCounts, setWatched,
} from './model.js';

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

function commit(next, message, { undoable = true, recover = false } = {}) {
  try {
    if (unavailable || (storageError && !recover)) {
      throw new Error(unavailable ? storageError : 'Open Settings to recover your saved library first.');
    }
    if (localStorage.getItem(STORAGE_KEY) !== storedRaw) {
      throw new Error('The saved library changed in another tab. Reload this tab before trying again.');
    }
    const raw = JSON.stringify(validateLibrary(next));
    if (!storageError && raw === JSON.stringify(library)) {
      tell('No changes to save.');
      return true;
    }
    localStorage.setItem(STORAGE_KEY, raw);
    if (undoable) undo = { previous: library, raw };
    else undo = null;
    library = next;
    storedRaw = raw;
    storageError = '';
    tell(message);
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

function seriesCard(series) {
  const progress = episodeCounts(series);
  return `<article class="series-card panel">
    <div class="series-heading"><span class="series-icon">${icon('tv')}</span>
      <div><h3><button class="text-button series-title" type="button" data-open="${escape(series.id)}">${escape(series.title)}</button></h3>
      <p class="series-meta">${PRODUCTION[series.productionStatus]} · ${series.seasons.length} ${series.seasons.length === 1 ? 'season' : 'seasons'}</p></div>
    </div>
    <div class="series-progress"><span class="pill ${series.viewingStatus}">${VIEWING[series.viewingStatus]}</span>
      <span>${progress.watched} / ${progress.total} episodes</span></div>
    <progress max="100" value="${progress.percent}" aria-label="${escape(series.title)} viewing progress"></progress>
  </article>`;
}

function homeView() {
  const statIcons = { completed: 'check', watching: 'play', awaiting: 'clock', abandoned: 'stop' };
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
    const percentages = new Map(matches.map(series => [series.id, episodeCounts(series).percent]));
    matches.sort((a, b) => percentages.get(b.id) - percentages.get(a.id) || byTitle(a, b));
  } else matches.sort(byTitle);
  main.querySelector('#result-count').textContent = `${matches.length} series`;
  results.innerHTML = matches.length ? `<div class="series-grid">${matches.map(seriesCard).join('')}</div>`
    : library.series.length
      ? emptyPanel('search', 'No matching series', 'Try a different search or clear the filters.', '<button class="button secondary" type="button" data-clear>Clear filters</button>')
      : emptyPanel('library', 'Your library is empty', 'Add a series manually or import a collection from Settings.', '<button class="button secondary" type="button" data-add>Add Series</button>');
}

function integrationView(route) {
  const discover = route === 'discover';
  return `<div class="page-heading"><h1>${pages[route]}</h1></div>
    ${emptyPanel(discover ? 'compass' : 'calendar', 'Awaiting live television database integration',
      discover ? 'Live search and discovery will appear here once a television database is connected.'
        : 'Air dates and release schedules will appear here once a television database is connected.',
      '<a href="#library" class="button secondary" data-reset>Open Library</a>')}`;
}

function settingsView() {
  return `<div class="page-heading"><h1>Settings</h1><p>Manage spoilers and make a copy of your library.</p></div>
    <section class="panel setting"><span class="setting-icon">${icon('shield')}</span><div class="setting-copy">
      <h2>Spoiler protection</h2><p>Hide episode titles until you choose to reveal them.</p></div>
      <label class="switch"><input id="spoilers" aria-label="Spoiler protection" type="checkbox" ${library.settings.spoilerProtection ? 'checked' : ''} ${storageError ? 'disabled' : ''}><span></span></label>
    </section>
    <section class="panel setting stack-mobile"><span class="setting-icon">${icon('download')}</span><div class="setting-copy">
      <h2>Backup and restore</h2><p>Download your library and settings as JSON. Restoring a backup replaces the current library and settings.</p></div>
      <div class="actions">
        <button type="button" class="button secondary" data-export ${unavailable ? 'disabled' : ''}>${storageError ? 'Download saved data' : 'Download Backup'}</button>
        <button type="button" class="button secondary" data-file="restore" ${unavailable ? 'disabled' : ''}>Restore Backup</button>
      </div>
    </section>
    <section class="panel setting stack-mobile"><span class="setting-icon">${icon('upload')}</span><div class="setting-copy">
      <h2>Import collection</h2><p>Add a V1 collection JSON file to your library. Existing series and settings are kept.</p></div>
      <button type="button" class="button secondary" data-file="import" ${storageError ? 'disabled' : ''}>Import Collection</button>
    </section>
    <a class="quiet-link settings-about" href="#about">About My TV Tracker ${icon('arrow')}</a>
    <input type="file" id="json-file" accept=".json,application/json" hidden>`;
}

function aboutView() {
  return `<div class="page-heading"><h1>About My TV Tracker</h1><p>Discover. Watch. Track. Never miss a moment.</p></div>
    <section class="panel about-panel"><h2>Version ${VERSION}</h2>
      <p>My TV Tracker is a personal TV watchlist. Your library, episode progress and preferences are stored in this browser. You can download a JSON backup from Settings.</p>
    </section>
    <section class="panel about-panel"><h2>Changelog</h2><h3>${VERSION} · Foundation</h3>
      <p>Manual library management, episode and season tracking, spoiler protection, collection import, backup and restore, and offline support.</p>
    </section>
    <section class="panel about-panel"><h2>Development roadmap</h2><ul>
      <li>Connect a live television database for Discover and Upcoming.</li>
      <li>Map the existing collection to the V1 import format when it is supplied.</li>
    </ul></section>`;
}

function render({ focus = false } = {}) {
  currentPage = page();
  document.querySelector('#location-label').textContent = pages[currentPage];
  document.querySelector('#location-icon').innerHTML = icon(currentPage === 'about' ? 'info' : currentPage);
  document.querySelectorAll('.nav a, .about-link').forEach(link => {
    if (link.hash === `#${currentPage}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  document.querySelector('#add-series').disabled = Boolean(storageError);
  document.title = currentPage === 'home' ? 'My TV Tracker' : `${pages[currentPage]} | My TV Tracker`;
  const content = {
    home: homeView, library: libraryView, discover: () => integrationView('discover'),
    upcoming: () => integrationView('upcoming'), settings: settingsView, about: aboutView,
  }[currentPage]();
  main.innerHTML = (storageError ? `<div class="storage-error" role="alert">${escape(storageError)}
    ${unavailable ? 'Check your browser storage settings.' : 'Download the saved data in Settings before replacing it with a valid backup.'}</div>` : '') + content;
  if (currentPage === 'library') drawResults();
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
  if (dialog.open) dialog.close();
}

dialog.addEventListener('close', () => {
  if (dialog.open) return;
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
  const titles = season.episodes.map(episode => episode.title).join('\n').replace(/\n+$/, '');
  const editor = document.createElement('fieldset');
  editor.className = 'season-fields';
  editor.dataset.original = original;
  editor.innerHTML = `<div class="season-form-row">
    <label>Season number<input name="seasonNumber" type="number" min="1" max="999" step="1" required value="${season.number}"></label>
    <label>Episode count<input name="episodeCount" type="number" min="0" max="500" step="1" required value="${season.episodes.length}"></label>
    <button type="button" class="icon-button" aria-label="Remove season" data-remove-season>${icon('close')}</button>
    </div><details><summary>Episode titles (optional)</summary>
    <label class="title-lines">One title per line, in episode order. Blank lines leave episodes unnamed.
      <textarea rows="3" name="episodeTitles" placeholder="Optional episode titles"></textarea>
    </label></details>`;
  // Assign through the DOM so editor text is never interpreted as markup.
  const titleInput = editor.querySelector('textarea');
  titleInput.value = titles;
  titleInput.defaultValue = titles;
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
    </div>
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
    let removed = original?.seasons.reduce((total, season) => total + season.episodes.length, 0) || 0;
    const seasons = [];
    const seasonNumbers = new Set();
    for (const row of fieldsContainer.children) {
      const number = Number(row.querySelector('[name="seasonNumber"]').value);
      const count = Number(row.querySelector('[name="episodeCount"]').value);
      if (seasonNumbers.has(number)) return showError(`Season ${number} appears more than once.`);
      seasonNumbers.add(number);
      const existing = original?.seasons.find(season => season.number === Number(row.dataset.original))?.episodes || [];
      const titleInput = row.querySelector('textarea');
      const titles = titleInput.value.split('\n');
      while (titles.at(-1) === '') titles.pop();
      if (titleInput.value !== titleInput.defaultValue && titles.length > count) {
        return showError(`Season ${number} has more title lines than episodes.`);
      }
      removed -= Math.min(count, existing.length);
      let lastNumber = existing.at(-1)?.number || 0;
      const episodes = Array.from({ length: count }, (_, index) => ({
        number: existing[index]?.number ?? ++lastNumber,
        title: titleInput.value === titleInput.defaultValue ? existing[index]?.title || '' : titles[index] || '',
        watched: existing[index]?.watched ?? false,
      }));
      seasons.push({ number, episodes });
    }
    seasons.sort((a, b) => a.number - b.number);
    const next = structuredClone(library);
    const series = { id: original?.id || crypto.randomUUID(), title,
      viewingStatus: data.get('viewingStatus'), productionStatus: data.get('productionStatus'), seasons };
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

function openDetail(id, { expanded, target, scroll = 0 } = {}) {
  const series = findSeries(id);
  if (!series) return;
  const progress = episodeCounts(series);
  const nextSeason = series.seasons.find(season => season.episodes.some(episode => !episode.watched));
  const openSeasons = expanded ?? [nextSeason?.number ?? series.seasons[0]?.number];

  const seasons = series.seasons.map(season => {
    const watched = season.episodes.filter(episode => episode.watched).length;
    const total = season.episodes.length;
    const episodes = season.episodes.map(episode => {
      const displayTitle = library.settings.spoilerProtection ? '' : episode.title;
      return `<li class="episode"><label>
        <input type="checkbox" data-episode="${episode.number}" ${episode.watched ? 'checked' : ''}>
        <span>Episode ${episode.number}${displayTitle ? ` <span class="episode-title">· ${escape(displayTitle)}</span>` : ''}</span>
      </label><button type="button" class="button small secondary" data-through="${episode.number}" aria-label="Watched up to here, season ${season.number} episode ${episode.number}">Watched up to here</button></li>`;
    }).join('');
    return `<details class="season" data-season="${season.number}" ${openSeasons.includes(season.number) ? 'open' : ''}>
      <summary><span>Season ${season.number}</span><small>${watched} / ${total} watched</small>${icon('chevron')}</summary>
      ${total ? `<div class="season-body"><button type="button" class="button secondary small" data-season-mark="${watched !== total}">${watched === total ? 'Unmark season' : 'Mark season watched'}</button>
        <ol class="episode-list">${episodes}</ol></div>` : '<p class="season-body">No episodes added for this season.</p>'}
      </details>`;
  }).join('');

  modal(series.title, `<div class="detail" data-series-id="${escape(id)}">
    <div class="detail-summary"><span class="pill ${series.viewingStatus}">${VIEWING[series.viewingStatus]}</span>
      <span>Production: ${PRODUCTION[series.productionStatus]}</span></div>
    <div class="detail-progress"><span>${progress.watched} of ${progress.total} episodes watched</span>
      <strong>${progress.percent}%</strong></div>
    <progress max="100" value="${progress.percent}" aria-label="Series viewing progress"></progress>
    <div class="actions detail-actions"><button type="button" class="button secondary small" data-edit>Edit Series</button>
      ${progress.total ? `<button type="button" class="button secondary small" data-series-mark="${progress.watched !== progress.total}">${progress.watched === progress.total ? 'Unmark all episodes' : 'Mark series watched'}</button>` : ''}
      ${undo ? '<button type="button" class="button secondary small" data-undo>Undo Last Change</button>' : ''}
      <button type="button" class="button small text-danger" data-delete>Remove Series</button></div>
    <p class="form-error" role="alert" hidden></p>
    <div class="season-list">${seasons || '<p class="field-help">Edit the series to add seasons and episodes.</p>'}</div>
    </div>`, target);
  dialog.scrollTop = scroll;

  const detail = dialogBody.querySelector('.detail');
  detail.querySelector('[data-edit]').onclick = () => openEditor(id);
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

function exportBackup() {
  if (unavailable) return;
  const contents = storageError ? storedRaw : JSON.stringify(library, null, 2);
  const blob = new Blob([contents], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const format = storageError ? 'recovery' : 'backup';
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
      closeDialog();
      render();
      return true;
    };
    const count = library.series.length;
    confirmChange({
      title: restoring ? 'Restore backup?' : 'Import collection?',
      message: restoring
        ? (storageError
          ? `Replace the unreadable saved data with ${incoming} series and the settings from this file?`
          : `Replace your current library of ${count} series and its settings with ${incoming} series and the settings from this file?`)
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
  if (control.matches('[data-export]')) exportBackup();
  if (control.matches('[data-close]')) closeDialog();
});

window.addEventListener('hashchange', () => {
  closeDialog();
  render({ focus: true });
  window.scrollTo(0, 0);
});

window.addEventListener('storage', event => {
  if (event.storageArea !== localStorage || (event.key !== STORAGE_KEY && event.key !== null)) return;
  if (dialog.open) return;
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
