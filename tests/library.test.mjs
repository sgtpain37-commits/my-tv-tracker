import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCHEMA_VERSION, validateLibrary, validateCollection, mergeCollection,
  legacyBackup, seriesFromTvmaze, findTvmazeMatch, episodeCounts, nextToWatch, setWatched, VIEWING,
} from '../model.js';

const manual = {
  id: 'local-1', title: 'Manual programme', viewingStatus: 'watching',
  productionStatus: 'returning',
  seasons: [{ number: 1, episodes: [
    { number: 1, title: 'Local title', watched: true },
    { number: 2, title: 'Manually tracked', watched: true },
  ] }],
};
const v1 = { schemaVersion: 1, settings: { spoilerProtection: false }, series: [manual] };
const show = { id: 42, name: 'Canonical name', productionStatus: 'ended' };

test('V1 data migrates without mutation and the legacy backup round-trips', () => {
  const original = structuredClone(v1);
  const upgraded = validateLibrary(v1);
  assert.equal(upgraded.schemaVersion, SCHEMA_VERSION);
  assert.deepEqual(v1, original);
  assert.deepEqual(legacyBackup(upgraded), original);
  assert.deepEqual(validateCollection({ schemaVersion: 1, series: [manual] }), [manual]);
});

test('linking matches episodes by number and refresh preserves progress by provider identity', () => {
  const first = seriesFromTvmaze({ show, episodes: [
    { id: 100, season: 1, number: 1 },
    { id: 103, season: 1, number: 3 },
  ] }, manual).series;
  assert.equal(first.title, manual.title);
  assert.equal(first.viewingStatus, manual.viewingStatus);
  assert.equal(first.productionStatus, 'ended');
  assert.deepEqual(first.seasons[0].episodes, [
    { number: 1, title: 'Local title', watched: true, tvmazeId: 100 },
    manual.seasons[0].episodes[1],
    { number: 3, title: '', watched: false, tvmazeId: 103 },
  ]);

  const { series, skipped } = seriesFromTvmaze({ show, episodes: [
    { id: 100, season: 2, number: 2 }, // Previously known ID, new position.
    { id: 101, season: 1, number: 1 }, // Conflicts with the retained position.
    { id: 104, season: 2, number: 3 },
  ] }, first);
  assert.equal(skipped, 1);
  assert.deepEqual(series.seasons[0], first.seasons[0]); // Includes the now-missing episode.
  assert.deepEqual(series.seasons[1].episodes, [{ number: 3, title: '', watched: false, tvmazeId: 104 }]);
  const backup = legacyBackup({ ...v1, schemaVersion: 2, series: [series] });
  assert.deepEqual(backup.series[0].seasons[0].episodes.slice(0, 2), manual.seasons[0].episodes);
  assert.equal(Object.hasOwn(backup.series[0], 'tvmazeId'), false);
});

test('duplicate programme IDs reject the entire import and the original library survives', () => {
  const linked = seriesFromTvmaze({ show, episodes: [] }, manual).series;
  const library = { ...v1, schemaVersion: 2, series: [linked] };
  assert.throws(() => mergeCollection(library, [
    { ...manual, id: 'another-manual' },
    { ...linked, id: 'duplicate-tvmaze' },
  ]), /duplicate TVmaze ID/);
  assert.deepEqual(library.series, [linked]);
});

test('schema validation rejects orphaned, invalid and duplicate episode mappings', () => {
  const linked = seriesFromTvmaze({ show, episodes: [
    { id: 100, season: 1, number: 1 }, { id: 102, season: 1, number: 2 },
  ] }, manual).series;
  const library = { ...v1, schemaVersion: 2, series: [linked] };
  for (const corrupt of [
    series => { delete series.tvmazeId; },
    series => { series.tvmazeId = -5; },
    series => { series.seasons[0].episodes[1].tvmazeId = 100; },
  ]) {
    const invalid = structuredClone(library);
    corrupt(invalid.series[0]);
    assert.throws(() => validateLibrary(invalid), /TVmaze|linked programme/);
  }
  assert.equal(validateLibrary(library).series[0].tvmazeId, 42);
});

test('an exact TVmaze ID wins before any same-title legacy entries', () => {
  const linked = { ...manual, id: 'linked', title: 'A local rename', tvmazeId: 42 };
  const candidate = { ...manual, title: 'Shared Title (1999)' };
  const match = findTvmazeMatch({ series: [candidate, linked] }, {
    id: 42, name: 'Shared Title', premiered: '1999-01-01',
  });
  assert.equal(match.linked, linked);
  assert.deepEqual(match.candidates, []);
});

test('normalised titles distinguish different provider IDs and conflicting premiere years', () => {
  const unknown = { ...manual, id: 'unknown', title: 'Café’s—Stories' };
  const exact = { ...manual, id: 'exact', title: 'CAFÉS STORIES [1999]' };
  const old = { ...manual, id: 'old', title: 'Cafés Stories - 1980' };
  const linked = { ...exact, id: 'other-show', tvmazeId: 19 };
  const library = { series: [unknown, old, exact, linked] };
  const match = findTvmazeMatch(library, { id: 42, name: 'Cafés Stories', premiered: '1999-09-22' });
  assert.deepEqual(match.candidates.map(({ series, year }) => [series.id, year]), [
    ['exact', '1999'], ['unknown', ''],
  ]);
  assert.equal(match.linked, undefined);
  assert.equal(findTvmazeMatch({ series: [old, linked] }, {
    id: 42, name: 'Cafés Stories', premiered: '1999-09-22',
  }).candidates.length, 0);
  assert.equal(findTvmazeMatch({ series: [old] }, {
    id: 42, name: 'Cafés Stories', premiered: '',
  }).candidates[0].series, old);
  assert.deepEqual(findTvmazeMatch({ series: [{ ...manual, title: 'Space 1999' }] }, {
    id: 42, name: 'Space', premiered: '1999-09-22',
  }).candidates, []);
});

test('a confirmed legacy merge preserves watched positions and round-trips through backups', () => {
  const westWing = {
    ...manual, id: 'local-west-wing', title: 'The West Wing',
    seasons: [{ number: 1, episodes: Array.from({ length: 22 }, (_, index) => ({
      number: index + 1, title: index === 0 ? 'Local title' : '', watched: index < 3,
    })) }],
  };
  const restoredV1 = validateLibrary({ ...v1, series: [westWing] });
  const programme = { id: 523, name: 'The West Wing', premiered: '1999-09-22', productionStatus: 'ended' };
  const { candidates } = findTvmazeMatch(restoredV1, programme);
  assert.deepEqual(candidates, [{ series: westWing, year: '' }]);
  const episodes = [22, 22, 21, 23, 22, 22, 22].flatMap((length, index) =>
    Array.from({ length }, (_, number) => ({ id: (index + 1) * 100 + number, season: index + 1, number: number + 1 })));

  const { series, skipped } = seriesFromTvmaze({ show: programme, episodes }, candidates[0].series);
  const merged = { ...restoredV1, series: [series] };
  assert.equal(skipped, 0);
  assert.equal(merged.series.length, 1);
  assert.equal(series.id, westWing.id);
  assert.equal(series.seasons.length, 7);
  assert.equal(series.viewingStatus, 'watching');
  assert.equal(series.tvmazeId, 523);
  assert.deepEqual(episodeCounts(series), { watched: 3, total: 154, percent: 2 });
  assert.deepEqual(series.seasons[0].episodes.slice(0, 3), westWing.seasons[0].episodes.slice(0, 3)
    .map((episode, index) => ({ ...episode, tvmazeId: 100 + index })));
  assert.equal(restoredV1.series[0].seasons.length, 1);
  assert.deepEqual(merged.settings, v1.settings);

  const restarted = validateLibrary(JSON.parse(JSON.stringify(merged)));
  assert.deepEqual(restarted, merged);
  assert.equal(findTvmazeMatch(restarted, programme).linked.id, westWing.id);
  assert.throws(() => mergeCollection(restarted, [{ ...series, id: 'repeat-import' }]), /duplicate TVmaze ID/);
  const restoredLegacy = validateLibrary(JSON.parse(JSON.stringify(legacyBackup(merged))));
  assert.deepEqual(episodeCounts(restoredLegacy.series[0]), episodeCounts(series));
  assert.equal(restoredLegacy.series[0].viewingStatus, 'watching');
  assert.deepEqual(restoredLegacy.settings, merged.settings);
});

test('schema 3 distinguishes unknown progress from zero and validates new fields', () => {
  assert.deepEqual(Object.values(VIEWING), ['Completed', 'Watching', 'Up to Date', 'Awaiting Viewing', 'Abandoned']);
  const unknown = { ...manual, viewingStatus: 'abandoned', progressUnknown: true };
  assert.deepEqual(episodeCounts(unknown), { total: 2, watched: null, percent: null });
  assert.equal(nextToWatch(unknown), undefined);
  const nextEpisode = { season: 4, episode: 6 };
  const latest = {
    schemaVersion: 3, settings: { spoilerProtection: false },
    series: [{ ...unknown, premiereYear: 1999, nextEpisode, completedSeasons: [1, 2] }],
  };
  assert.deepEqual(validateLibrary(JSON.parse(JSON.stringify(latest))), latest);
  assert.deepEqual(nextToWatch(latest.series[0]), nextEpisode);
  assert.throws(() => legacyBackup(latest), /cannot represent/);
  for (const changes of [
    { premiereYear: 1500 }, { progressUnknown: 'true' },
    { nextEpisode: { season: 0, episode: 4 } }, { nextEpisode: { season: 3 } },
    { completedSeasons: [2, 1] }, { completedSeasons: [1, 1] }, { completedSeasons: [0] },
  ]) {
    assert.throws(() => validateCollection({
      schemaVersion: 3, series: [{ ...latest.series[0], ...changes }],
    }));
  }
  assert.throws(() => validateCollection({ schemaVersion: 2, series: [{ ...manual, viewingStatus: 'up_to_date' }] }));
  assert.equal(validateCollection({ schemaVersion: 3, series: [{ ...manual, viewingStatus: 'up_to_date' }] })[0].viewingStatus, 'up_to_date');
});

test('The West Wing keeps its three episodes and next episode through import, migration, linking and refresh', () => {
  const programme = { id: 523, name: 'The West Wing', premiered: '1999-09-22', productionStatus: 'ended' };
  const episodes = [22, 22, 21, 23, 22, 22, 22].flatMap((length, index) =>
    Array.from({ length }, (_, number) => ({ id: (index + 1) * 100 + number, season: index + 1, number: number + 1 })));
  const source = {
    ...manual, title: programme.name, viewingStatus: 'watching', productionStatus: 'ended',
    seasons: [{ number: 1, episodes: Array.from({ length: 22 }, (_, index) => ({
      number: index + 1, title: '', watched: index < 3,
    })) }],
  };
  const bundle = { show: programme, episodes };
  const linked = seriesFromTvmaze(bundle, source).series;
  const old = { ...linked };
  delete old.premiereYear; // Schema 2 stores the provider IDs but has no premiere year field.
  const oldBackup = { schemaVersion: 2, settings: { spoilerProtection: false }, series: [old] };
  const original = structuredClone(oldBackup);

  const migrated = validateLibrary(oldBackup);
  assert.equal(migrated.schemaVersion, 3);
  assert.deepEqual(oldBackup, original);
  assert.deepEqual(migrated.series, original.series);
  assert.deepEqual(migrated.settings, original.settings);
  assert.deepEqual(nextToWatch(migrated.series[0]), { season: 1, episode: 4 });

  const explicit = { season: 1, episode: 4 };
  const imported = mergeCollection({ ...migrated, series: [] }, validateCollection({
    schemaVersion: 3, series: [{ ...source, premiereYear: 1999, nextEpisode: explicit }],
  }));
  const matched = findTvmazeMatch(imported, programme).candidates[0].series;
  const next = seriesFromTvmaze(bundle, matched).series;
  const refreshed = seriesFromTvmaze(bundle, next).series;
  assert.deepEqual(refreshed, next);
  assert.equal(refreshed.tvmazeId, 523);
  assert.equal(refreshed.seasons.length, 7);
  assert.equal(refreshed.viewingStatus, 'watching');
  assert.equal(refreshed.productionStatus, 'ended');
  assert.deepEqual(episodeCounts(refreshed), { total: 154, watched: 3, percent: 2 });
  assert.deepEqual(nextToWatch(refreshed), explicit);
  assert.throws(() => mergeCollection({ ...imported, series: [refreshed] }, [
    { ...refreshed, id: 'repeat' },
  ]), /duplicate TVmaze ID/);
});

test('completed records never silently mark episodes on import, link or refresh', () => {
  const source = {
    ...manual, viewingStatus: 'completed', completedSeasons: [1],
    seasons: [{ number: 1, episodes: [{ number: 1, title: '', watched: true }] }],
  };
  const show = { id: 1234, name: source.title, productionStatus: 'returning' };
  const imported = mergeCollection({ ...v1, series: [] }, validateCollection({
    schemaVersion: 3, series: [source],
  }));
  const linked = seriesFromTvmaze({
    show, episodes: [{ id: 11, season: 1, number: 1 }, { id: 12, season: 1, number: 2 }],
  }, imported.series[0]).series;
  const refreshed = seriesFromTvmaze({
    show, episodes: [{ id: 13, season: 2, number: 1 }],
  }, linked).series;
  assert.equal(refreshed.viewingStatus, 'completed');
  assert.deepEqual(refreshed.completedSeasons, [1]);
  assert.deepEqual(refreshed.seasons.map(season => season.episodes.map(episode => episode.watched)), [[true, false], [false]]);
  assert.equal(nextToWatch(refreshed), undefined);
  setWatched(refreshed, { season: 1 }, false);
  assert.equal(refreshed.completedSeasons, undefined);
  assert.equal(refreshed.viewingStatus, 'completed');
});

test('updating watched flags can advance a recorded next episode and resolve unknown progress explicitly', () => {
  const series = structuredClone(manual);
  series.progressUnknown = true;
  series.seasons[0].episodes[1].watched = false;
  series.seasons[0].episodes.push({ number: 3, title: '', watched: false });
  series.nextEpisode = { season: 1, episode: 2 };
  setWatched(series, { season: 1, episode: 2 }, true);
  assert.deepEqual(nextToWatch(series), { season: 1, episode: 3 });
  assert.equal(episodeCounts(series).watched, null);
  setWatched(series, { all: true }, true);
  assert.equal(series.nextEpisode, undefined);
  assert.equal(series.progressUnknown, undefined);
  assert.equal(episodeCounts(series).watched, 3);
});

test('collection import rejects potential legacy duplicates and permits distinct years or provider IDs', () => {
  const original = { ...manual, title: 'Show (2001)', premiereYear: 2001 };
  const library = { schemaVersion: 3, settings: v1.settings, series: [original] };
  const similar = { ...manual, id: 'other', title: 'SHOW' };
  assert.throws(() => mergeCollection(library, [similar]), /Possible duplicate title/);
  assert.throws(() => mergeCollection(library, [{ ...similar, premiereYear: 2001 }]), /Possible duplicate title/);
  assert.equal(mergeCollection(library, [{ ...similar, premiereYear: 2011 }]).series.length, 2);
  assert.equal(findTvmazeMatch(library, { id: 13, name: 'Show', premiered: '2011-02-03' }).candidates.length, 0);
  assert.equal(findTvmazeMatch(library, { id: 13, name: 'Show', premiered: '2001-02-03' }).candidates[0].series, original);
  const linked = { ...library, series: [{ ...original, tvmazeId: 12 }] };
  assert.equal(mergeCollection(linked, [{ ...similar, premiereYear: 2001, tvmazeId: 13 }]).series.length, 2);
  assert.throws(() => mergeCollection({ ...library, series: [] }, [original, similar]), /Possible duplicate title/);
  assert.deepEqual(library.series, [original]);
});

test('catalogue numbering round-trips through schema 1, 2, and 3 imports', () => {
  const series = structuredClone(manual);
  series.seasons = [1993, 2008, 2026, 9999].map(number => ({
    number, episodes: [0, 1, 9999].map(number => ({ number, title: '', watched: number === 0 })),
  }));
  for (const schemaVersion of [1, 2, 3]) {
    const data = { schemaVersion, series: [structuredClone(series)] };
    if (schemaVersion > 1) {
      data.series[0].tvmazeId = 8126;
      data.series[0].seasons[0].episodes[0].tvmazeId = 42;
    }
    if (schemaVersion === 3) Object.assign(data.series[0], {
      nextEpisode: { season: 2026, episode: 0 }, completedSeasons: [1993, 2008], progressUnknown: true,
    });
    const input = JSON.parse(JSON.stringify({ ...data, settings: v1.settings }));
    assert.deepEqual(validateLibrary(input), { ...input, schemaVersion: 3 });
    assert.deepEqual(validateCollection(data), data.series);
  }
  assert.throws(() => legacyBackup({ ...v1, series: [series] }), /V1.0 cannot read these numbers/);
});

test('validation rejects duplicate zero, negative episodes, invalid seasons and out-of-order years', () => {
  const check = (seasons, progress = {}) => validateCollection({
    schemaVersion: 3, series: [{ ...manual, seasons, ...progress }],
  });
  const season = (number, ...numbers) => ({
    number, episodes: numbers.map(number => ({ number, title: '', watched: false })),
  });
  assert.throws(() => check([season(30, 0, 0)]), /unique numbers in ascending order/);
  assert.throws(() => check([season(30, 1, 0)]), /unique numbers in ascending order/);
  assert.throws(() => check([season(30, -1)]), /integer between 0 and 9999/);
  assert.throws(() => check([season(30, 10000)]), /integer between 0 and 9999/);
  for (const number of [-1, 0, 1.5, 10000]) {
    assert.throws(() => check([season(number, 0)]), /integer between 1 and 9999/);
    assert.throws(() => check([], { nextEpisode: { season: number, episode: 0 } }), /integer between 1 and 9999/);
    assert.throws(() => check([], { completedSeasons: [number] }), /integer between 1 and 9999/);
  }
  assert.throws(() => check([season(2008), season(1993)]), /unique numbers in ascending order/);
  assert.throws(() => check([], { nextEpisode: { season: 2026, episode: -1 } }), /integer between 0 and 9999/);
});

test('TVmaze catalogue merges preserve year and zero identities, sorting and next-up navigation', () => {
  const existing = { ...manual, nextEpisode: { season: 2008, episode: 0 }, completedSeasons: [1993],
    seasons: [{ number: 2008, episodes: [{ number: 0, title: 'Local title', watched: false }] }] };
  const result = seriesFromTvmaze({ show, episodes: [
    { id: 200, season: 2026, number: 1 },
    { id: 201, season: 2008, number: 1 },
    { id: 202, season: 1993, number: 1 },
    { id: 203, season: 2008, number: 0 },
    { id: 204, season: 2008, number: 0 },
  ] }, existing);
  const { series } = result;
  assert.equal(result.skipped, 1);
  assert.deepEqual(series.seasons.map(season => season.number), [1993, 2008, 2026]);
  assert.deepEqual(series.seasons[1].episodes.map(episode => episode.number), [0, 1]);
  assert.deepEqual(series.seasons[1].episodes[0], {
    number: 0, title: 'Local title', tvmazeId: 203, watched: false,
  });
  assert.deepEqual(series.completedSeasons, [1993]);
  assert.deepEqual(nextToWatch(series), { season: 2008, episode: 0 });
  setWatched(series, { season: 2008, through: 0 }, true);
  assert.deepEqual(nextToWatch(series), { season: 2008, episode: 1 });
  assert.equal(series.seasons[0].episodes[0].watched, true);
  assert.deepEqual(series.seasons[1].episodes.map(episode => episode.watched), [true, false]);
  const refreshed = seriesFromTvmaze({ show, episodes: [{ id: 203, season: 2008, number: 5 }] }, series);
  assert.deepEqual(refreshed.series, series);
});
