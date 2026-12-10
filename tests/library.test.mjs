import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCHEMA_VERSION, validateLibrary, validateCollection, mergeCollection,
  legacyBackup, seriesFromTvmaze, transferTvmazeLink, episodeCounts,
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

test('moving a duplicate TVmaze link preserves both viewing histories and their statuses', () => {
  const target = {
    ...manual,
    seasons: [{ number: 1, episodes: Array.from({ length: 22 }, (_, index) => ({
      number: index + 1, title: index === 0 ? 'Manual title' : '', watched: index < 3,
    })) }],
  };
  const numbered = [22, 22, 21, 23, 22, 22, 22].flatMap((length, index) =>
    Array.from({ length }, (_, episode) => ({
      id: (index + 1) * 100 + episode, season: index + 1, number: episode + 1,
    })));
  const regular = { show, episodes: numbered };
  const donor = seriesFromTvmaze(regular).series;
  donor.viewingStatus = 'abandoned';
  donor.seasons[1].episodes[3].watched = true;
  donor.seasons[1].episodes[3].title = 'Title kept on the earlier entry';
  const library = { ...v1, schemaVersion: 2, series: [target, donor] };
  const original = structuredClone(library);
  const bundle = { ...regular, episodes: [...numbered, ...[901, 902, 903].map(id => ({
    id, season: 3, number: null, special: true,
  }))] };

  const { next, series, skipped } = transferTvmazeLink(library, bundle, target.id, donor.id);
  assert.equal(skipped, 0);
  assert.equal(series.id, target.id);
  assert.equal(series.tvmazeId, show.id);
  assert.equal(series.viewingStatus, 'watching');
  assert.equal(series.seasons[0].episodes[0].title, 'Manual title');
  assert.deepEqual(episodeCounts(series), { total: 157, watched: 3, percent: 2 });
  const originalDonor = legacyBackup({ ...library, series: [donor] }).series[0];
  assert.deepEqual(next.series[1], originalDonor);
  assert.equal(next.series[1].viewingStatus, 'abandoned');
  assert.equal(next.series[1].seasons[1].episodes[3].watched, true);
  assert.deepEqual(next.settings, original.settings);
  assert.deepEqual(library, original); // The original snapshot remains available for Undo.
  assert.deepEqual(validateLibrary(JSON.parse(JSON.stringify(next))), next);
  assert.throws(() => transferTvmazeLink(next, bundle, target.id, donor.id), /link changed/);
  assert.throws(() => transferTvmazeLink(library, bundle, target.id, 'stale-id'), /link changed/);
});

test('numbered episodes keep their positions when unnumbered specials and season data arrive', () => {
  const existing = {
    ...manual,
    seasons: [{ number: 1, episodes: [{ number: 9000, title: 'Existing high number', watched: true }] }],
  };
  const bundle = {
    show,
    seasons: [{ number: 1 }, { number: 2 }],
    episodes: [
      { id: 201, season: 1, number: null, special: true },
      { id: 100, season: 1, number: 1 },
      { id: 101, season: 1, number: 9001 },
    ],
  };
  const { series } = seriesFromTvmaze(bundle, existing);
  const episodes = series.seasons[0].episodes;
  assert.deepEqual(episodes.map(({ number, tvmazeId }) => [number, tvmazeId]), [
    [1, 100], [9000, undefined], [9001, 101], [9002, 201],
  ]);
  assert.equal(episodes[1].title, 'Existing high number');
  assert.equal(episodes[1].watched, true);
  assert.deepEqual(series.seasons[1], { number: 2, episodes: [] });

  episodes[3].watched = true;
  const updated = seriesFromTvmaze({ ...bundle, episodes: bundle.episodes.toReversed() }, series).series;
  assert.deepEqual(updated, series);
  assert.doesNotThrow(() => validateLibrary(legacyBackup({ ...v1, series: [updated] })));
});
