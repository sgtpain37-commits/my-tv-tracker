import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SCHEMA_VERSION, validateLibrary, validateCollection, mergeCollection,
  legacyBackup, seriesFromTvmaze,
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
