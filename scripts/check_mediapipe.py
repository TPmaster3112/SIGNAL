"""Run the pinned Holistic graph in Chromium against a fake video without a signer.

Requires network access to jsDelivr and a local Vite preview. Exercises delivery,
recovery, repeated startup and cleanup. This is not a model accuracy test.
"""
import argparse
import re
import shutil
from time import monotonic
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from check_browser import MEDIA


def check(page, url):
    errors, unexpected, resources = [], [], []
    origin = urlsplit(url)[:2]
    cdn = 'https://cdn.jsdelivr.net/npm/@mediapipe/holistic@0.5.1635989137/'

    def record(request):
        if request.method != 'GET':
            unexpected.append(request.method)
        elif request.url.startswith(cdn):
            resources.append(request.url[len(cdn):])
        elif urlsplit(request.url)[:2] != origin:
            unexpected.append(urlsplit(request.url).netloc)

    page.add_init_script(MEDIA)
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.on('request', record)
    page.on('websocket', lambda ws: unexpected.append('WebSocket'))
    page.set_default_timeout(16000)
    page.goto(url + '#/tracking-lab')
    start = page.get_by_role('button', name='Включить камеру', exact=True)
    stop = page.get_by_role('button', name='Выключить камеру', exact=True)
    start.wait_for()
    assert not page.evaluate('testTracks.length') and not resources
    # One empty response emulates a proxy returning an incomplete script.
    page.route(cdn + 'holistic.js', lambda r: r.fulfill(content_type='application/javascript', body=''), times=1)
    start.click()
    page.get_by_text('Не удалось отследить', exact=False).wait_for()
    page.wait_for_function("testTracks.length === 1 && testTracks[0].readyState === 'ended'")

    def verify(size, count):
        began = monotonic()
        page.wait_for_function("""n => testTracks.length === n &&
            testTracks.slice(0,-1).every(t => t.readyState === 'ended') &&
            testTracks.at(-1).readyState === 'live'""", arg=count)
        page.get_by_text('Покажите руки', exact=True).wait_for(timeout=75000)
        status = page.get_by_text(re.compile(r'Видно рук · 0 · \d+ кадров/с · ' + size))
        status.wait_for()
        timing = page.get_by_text('Кадров за 3 секунды', exact=False)
        timing.wait_for()
        print(status.inner_text(), timing.inner_text().split('.')[0],
              'elapsed to diagnostic', round(monotonic() - began, 1))
        assert not page.get_by_text('Координаты кистей', exact=True).count()

    start.click()
    verify('1280×720', 2)
    page.get_by_label('Разрешение для этой вкладки').select_option('compact')
    verify('640×360', 3)
    stop.click()
    page.wait_for_function("testTracks.every(t => t.readyState === 'ended')")
    start.click()
    verify('640×360', 4)
    stop.click()
    page.wait_for_function("testTracks.every(t => t.readyState === 'ended')")
    assert not page.locator('main video').count()
    for suffix in ('.wasm', '.data', '.tflite', '.binarypb'):
        assert any(resource.endswith(suffix) for resource in resources), resources
    assert not errors and not unexpected, (errors, unexpected)
    print('WebAssembly requests:', sum(resource.endswith('.wasm') for resource in resources))
    print('Real Holistic delivered frames after retry, resize and restart. No uploads or sockets. No signer.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default='http://127.0.0.1:4173/SIGNAL/')
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which('chromium'), headless=True, args=[
            '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader'])
        check(browser.new_page(), args.url)
        browser.close()
