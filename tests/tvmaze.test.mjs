import test from 'node:test';
import assert from 'node:assert/strict';
import { seriesFromTvmaze } from '../model.js';

globalThis.document = { createElement: () => ({}) };
const { mergeProgrammeDetails, needsProgrammeDetails } = await import('../tvmaze.js');

const episode = {
  id: 101, season: 2026, number: 0, name: 'Episode Zero', image: 'saved-thumbnail', summary: 'Saved description',
  airdate: '', airstamp: null,
};
const programme = {
  show: { id: 1, name: 'Provider title', poster: 'saved-poster', summary: 'Saved synopsis', productionStatus: 'ended' },
  episodes: [episode], hasEpisodes: true, omitted: 0, nextEpisode: null, nextEpisodeId: null,
};

test('saved details survive omitted fields and an empty or incomplete refresh', () => {
  const fresh = {
    ...programme, show: { ...programme.show, poster: '', summary: '' },
    episodes: [{ ...episode, name: 'Updated title', image: '', summary: '' }],
  };
  const result = mergeProgrammeDetails(programme, fresh, { refresh: true });
  assert.equal(result.show.poster, 'saved-poster');
  assert.equal(result.show.summary, 'Saved synopsis');
  assert.deepEqual(result.episodes[0], { ...episode, name: 'Updated title' });
  assert.throws(() => mergeProgrammeDetails(programme, { ...fresh, episodes: [] }), /episode list/);
  assert.throws(() => mergeProgrammeDetails(programme, { ...fresh, hasEpisodes: false }), /episode list/);
  assert.throws(() => mergeProgrammeDetails(undefined, { ...fresh, hasEpisodes: false }, { refresh: true }), /episode list/);
  assert.deepEqual(programme.episodes, [episode]);
});

test('missing details detect empty cache, old normalization, and missing programme or episode artwork', () => {
  const series = { seasons: [{ episodes: [{ number: 0, tvmazeId: 101 }, { number: 1 }] }] };
  const cached = { catalogueVersion: 2, data: programme };
  assert.equal(needsProgrammeDetails(null, series), true);
  assert.equal(needsProgrammeDetails({ ...cached, catalogueVersion: 1 }, series), true);
  assert.equal(needsProgrammeDetails(cached, series), false);
  assert.equal(needsProgrammeDetails({ ...cached, data: { ...programme, show: { ...programme.show, poster: '' } } }, series), true);
  assert.equal(needsProgrammeDetails({ ...cached, data: { ...programme, episodes: [{ ...episode, image: '' }] } }, series), true);
  assert.equal(needsProgrammeDetails({ ...cached, data: { ...programme, episodes: [] } }, series), true);
});

test('stale cache metadata is available for display and never re-added to the library', () => {
  const latest = { ...programme, episodes: [{ ...episode, id: 102, number: 1 }] };
  const existing = {
    id: 'local', tvmazeId: 1, title: 'User title', productionStatus: 'cancelled', viewingStatus: 'completed',
    premiereYear: 2020, progressUnknown: true, nextEpisode: { season: 2026, episode: 0 },
    completedSeasons: [2026],
    seasons: [{ number: 2026, episodes: [
      { number: 0, title: 'Manual title', watched: true, tvmazeId: 103 },
    ] }],
  };
  const data = mergeProgrammeDetails(programme, latest);
  assert.deepEqual(data.episodes[1], { ...episode, cachedOnly: true });
  const result = seriesFromTvmaze(data, existing, { preserveProductionStatus: true });
  assert.equal(result.skipped, 0);
  assert.deepEqual(result.series, { ...existing, seasons: [{ number: 2026, episodes: [
    existing.seasons[0].episodes[0], { number: 1, title: '', watched: false, tvmazeId: 102 },
  ] }] });
});
