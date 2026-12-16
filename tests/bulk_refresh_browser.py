import json
import os
import time
from copy import deepcopy
from pathlib import Path
from playwright.sync_api import Error, expect, sync_playwright

URL = os.environ.get('TV_TRACKER_TEST_URL', 'http://localhost:8000/').rstrip('/') + '/'
ORIGIN = 'https://api.tvmaze.com'
POSTER = 'https://static.tvmaze.com/uploads/images/medium_portrait/81/202627.jpg'
THUMBNAIL = 'https://static.tvmaze.com/uploads/images/medium_landscape/100/100000.jpg'
IMAGE = Path(__file__).resolve().parents[1] / 'assets' / 'icon-192.png'
CORS = {'Access-Control-Allow-Origin': '*'}

def local(id, title, status='watching', seasons=(), **fields):
    return dict(id=f'local-{id}', title=title, viewingStatus=status, productionStatus='ended',
                seasons=list(seasons), **({'tvmazeId': id} if id else {}), **fields)

def season(number, episodes):
    return dict(number=number, episodes=episodes)

def ep(number, id, watched=False, text=''):
    return dict(number=number, title=text, watched=watched, tvmazeId=id)

def provider(id, episodes, **show):
    return dict(id=id, name=f'Provider {id}', status='Running', summary='Programme synopsis', image={'medium': POSTER},
                _embedded={'episodes': episodes}, **show)

def provider_ep(id, number, season=2026, **override):
    return dict(dict(id=id, season=season, number=number, name=f'Provider E{number}', summary='Episode description',
                     image={'medium': THUMBNAIL}), **override)

watched = [ep(number, 2000+number, True, 'Manually entered title' if number == 0 else '')
           for number in range(204)]
series_24 = local(24, 'Test series 24', 'completed', [season(2026, watched)],
                  completedSeasons=[2026], premiereYear=2001)
library = {'schemaVersion': 3, 'settings': {'spoilerProtection': True}, 'series': [
    series_24,
    local(40, 'Needs retry', 'watching', [season(2026, [ep(0, 4000, True)])],
          nextEpisode={'season': 2026, 'episode': 1}),
    local(41, 'Rate limited', 'up_to_date', [season(2026, [])]),
    local(0, 'Manual entry', 'abandoned', [], progressUnknown=True),
    local(42, 'Already complete', 'awaiting', [season(2026, [ep(0, 4200)])]),
]}
catalogues = {
    24: provider(24, [provider_ep(2000+n, n) for n in range(205)], premiered='2020-01-01'),
    40: provider(40, [provider_ep(4000, 0), provider_ep(4001, 1)]),
    41: provider(41, [provider_ep(4100, 0)]),
    42: provider(42, [provider_ep(4200, 0)]),
}

def restore(page, data):
    page.get_by_role('button', name='Restore Backup', exact=True).click()
    page.locator('#json-file').set_input_files({'name':'library.json','mimeType':'application/json',
                                                'buffer':json.dumps(data).encode()})
    page.locator('[data-confirm]').click()

def data(page):
    return page.evaluate('JSON.parse(localStorage.getItem("my-tv-tracker"))')

def result(page, pattern):
    expect(page.locator('[data-maintenance-results]')).to_have_text(pattern, timeout=25000)

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get('TV_TRACKER_TEST_CHROMIUM'), args=['--no-sandbox'])
    context = browser.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block', accept_downloads=True)
    page = context.new_page()
    calls = []
    posters = []
    mode = {'network_error': True, 'rate': True, 'empty': False, 'partial': False}
    def route_api(route):
        show_id = int(route.request.url.split('/shows/')[1].split('?')[0])
        calls.append((show_id, time.monotonic()))
        if show_id == 40 and mode['network_error']:
            route.abort('internetdisconnected')
        elif show_id == 41 and mode['rate']:
            mode['rate'] = False
            route.fulfill(status=429, headers={**CORS, 'Retry-After':'3', 'Access-Control-Expose-Headers':'Retry-After'})
        elif show_id == 24 and mode['empty']:
            route.fulfill(json={**catalogues[24], '_embedded':{'episodes':[]}}, headers=CORS)
        elif show_id == 24 and mode['partial']:
            partial = deepcopy(catalogues[24])
            partial['image'] = None
            partial['_embedded']['episodes'] = [provider_ep(2000, 0, summary=None, image=None)]
            route.fulfill(json=partial, headers=CORS)
        else:
            route.fulfill(json=catalogues[show_id], headers=CORS)
    context.route(ORIGIN + '/shows/**', route_api)
    def image(route):
        if route.request.url == POSTER:
            posters.append(route.request.url)
        route.fulfill(path=IMAGE, content_type='image/png', headers=CORS)
    context.route('https://static.tvmaze.com/**', image)
    page.goto(URL+'#settings')
    restore(page, library)
    expect(page.get_by_text('4 of 4 linked programmes require refresh.')).to_be_visible()
    page.evaluate('async () => (await import("./tvmaze.js")).loadProgramme(42)')
    page.reload()
    expect(page.get_by_text('3 of 4 linked programmes require refresh.')).to_be_visible()
    calls.clear()
    page.get_by_role('button', name='Refresh Missing Details').click()
    expect(page.get_by_role('button', name='Refresh Entire Library')).to_be_disabled()
    result(page, '2 successful · 1 skipped · 1 failed')
    expect(page.get_by_text('4 / 4 completed')).to_be_visible()
    expect(page.get_by_text('1 of 4 linked programmes require refresh.')).to_be_visible()
    assert [id for id,_ in calls] == [24, 40, 41, 41]
    assert calls[-1][1] - calls[-2][1] >= 2.95
    assert all(b[1]-a[1] >= .50 for a,b in zip(calls,calls[1:]))
    assert posters
    after = data(page)
    assert after['settings'] == library['settings'] and after['series'][3] == library['series'][3]
    assert after['series'][0] == {**series_24, 'seasons': [
        season(2026, [*watched, ep(204, 2204)]),
    ]}
    assert sum(e['watched'] for e in after['series'][0]['seasons'][0]['episodes']) == 204

    mode['network_error'] = False
    page.get_by_role('button', name='Retry Failed Refreshes').click()
    result(page, '1 successful · 0 skipped · 0 failed')
    expect(page.get_by_text('0 of 4 linked programmes require refresh.')).to_be_visible()
    assert [id for id,_ in calls][-1] == 40 and data(page)['series'][1]['nextEpisode'] == {'season':2026,'episode':1}
    page.get_by_role('button', name='Refresh Entire Library').click()
    result(page, '4 successful · 0 skipped · 0 failed')
    assert [id for id,_ in calls][-4:] == [24,40,41,42]

    with page.expect_download() as saved:
        page.get_by_role('button', name='Download Backup', exact=True).click()
    exported = json.loads(Path(saved.value.path()).read_bytes())
    assert exported == data(page) and exported['schemaVersion'] == 3
    restore(page, exported)
    assert data(page) == exported
    page.goto(URL+'#library')
    page.get_by_role('button', name='Test series 24').click()
    dialog = page.get_by_role('dialog')
    expect(dialog.get_by_text('204 of 205 episodes marked watched')).to_be_visible()
    mode['empty'] = True
    dialog.get_by_role('button', name='Refresh from TVmaze').click()
    expect(dialog.locator('[data-sync-state]')).to_contain_text('Showing saved information.')
    assert data(page) == exported
    mode.update(empty=False, partial=True)
    dialog.get_by_role('button', name='Refresh from TVmaze').click()
    expect(dialog.locator('[data-sync-state]')).to_contain_text('Viewing progress kept.')
    refreshed = page.evaluate('async () => (await import("./tvmaze.js")).readProgramme(24)')
    assert refreshed['data']['show']['poster'] == POSTER
    assert refreshed['data']['episodes'][0]['summary'] == 'Episode description'
    assert refreshed['data']['episodes'][0]['image'] == THUMBNAIL
    assert sum(e.get('cachedOnly', False) for e in refreshed['data']['episodes']) == 204
    assert data(page) == exported
    print('PASS: missing count, skipped, paced sequential runs, Retry-After, network failure/retry, refresh all, explicit schema 3 export/restore, 204 watched, E0, year-numbered seasons, metadata/artwork preservation.',flush=True)
    context.close()

    context = browser.new_context(viewport={'width':320, 'height':780}, is_mobile=True, has_touch=True, service_workers='block')
    page = context.new_page()
    page.goto(URL+'#settings')
    restore(page, library)
    offline = context.new_page()
    offline.goto(URL+'#settings')
    expect(offline.get_by_role('button', name='Refresh Entire Library')).to_be_enabled()
    context.set_offline(True)
    expect(page.get_by_role('button', name='Refresh Entire Library')).to_be_disabled()
    expect(page.get_by_text('Connect to the internet to refresh linked programmes.')).to_be_visible()
    context.set_offline(False)
    context.route('https://static.tvmaze.com/**', image)
    pending = {}
    def hold(route):
        number = int(route.request.url.split('/shows/')[1].split('?')[0])
        if number == 24:
            route.fulfill(json=catalogues[24], headers=CORS)
        else:
            pending[number] = route
    context.route(ORIGIN+'/shows/**', hold)
    page.get_by_role('button', name='Refresh Entire Library').click()
    expect(page.get_by_text('Refreshing Needs retry…')).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
    offline.get_by_role('button', name='Refresh Entire Library').click()
    expect(offline.get_by_text('A library refresh is already running in another tab.')).to_be_visible()
    page.locator('[data-maintenance-action="cancel"]').click()
    expect(page.get_by_text('Refresh cancelled. 3 programmes left to check.')).to_be_visible()
    expect(page.get_by_text('1 / 4 completed')).to_be_visible()
    assert list(pending) == [40]
    try:
        pending[40].abort()
    except Error:
        # Chromium may already have disposed the cancelled request.
        pass
    assert data(page)['series'][0]['seasons'][0]['episodes'][-1] == ep(204, 2204)
    assert data(page)['series'][1] == library['series'][1]
    print('PASS: 320 px mobile, offline disable/reconnect, in-flight cancel, cross-tab bulk exclusion, and completed update retained.',flush=True)
    context.close()
    browser.close()
