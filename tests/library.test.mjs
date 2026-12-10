import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCHEMA_VERSION, validateLibrary, validateCollection, mergeCollection,
  legacyBackup, seriesFromTvmaze, findTvmazeMatch, episodeCounts,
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
