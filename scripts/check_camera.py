"""Chromium camera lifecycle checks with simulated cameras, tracker and WebSocket."""
import argparse
import json
import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from check_browser import MEDIA, TRACKER

DEVICES = """
const acquireFake = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
window.starts = [];
window.sizes = [];
const delay = window.setTimeout;
window.setTimeout = (task, duration, ...args) =>
  delay(task, window.stallTracker && duration === 60000 ? 700 : duration, ...args);
navigator.mediaDevices.enumerateDevices = async () => ['A', 'B'].map(name =>
  ({ kind: 'videoinput', deviceId: 'test-camera-' + name, label: 'Test camera ' + name }));
navigator.mediaDevices.getUserMedia = async constraints => {
  window.starts.push(constraints.video.deviceId?.exact ?? 'default');
  window.sizes.push([constraints.video.width.ideal, constraints.video.height.ideal]);
  if (window.deny) throw new DOMException('test-only denial','NotAllowedError');
  return acquireFake({video:true, audio:false});
};
window.testFace = true;
"""


def check(page, url, report):
    errors, requests, sockets, packets = [], [], [], []
    local = urlsplit(url)[:2]
    page.set_default_timeout(13000)
    page.add_init_script(MEDIA + DEVICES)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: requests.append((r.method, r.url)) if r.method != "GET"
            or urlsplit(r.url)[:2] != local else None)
    tracker = TRACKER.replace("async send({image}) {", """
    async send({image}) {
      if (window.failTracker) throw new Error("test-only interruption");
      if (window.stallTracker) return new Promise(() => {});
    """)
    page.route("**/holistic.js", lambda r: r.fulfill(content_type="application/javascript", body=tracker))

    def server(socket):
        sockets.append(socket.url)

        def receive(message):
            packets.append(json.loads(message))
            socket.send(json.dumps({"handsVisible": True, "bufferSize": min(32, len(packets)),
                                    "prediction": None, "confidence": None}))
        socket.on_message(receive)

    page.route_web_socket(re.compile(".*"), server)
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    camera_on = button("Включить камеру")
    stopped = lambda: page.wait_for_function("testTracks.every(t => t.readyState === 'ended')")
    visible = page.get_by_text("Видно рук · 2", exact=False)
    page.goto(url + "#/settings")
    page.get_by_label("Камера для этой вкладки").select_option("test-camera-B")
    resolution = page.get_by_label("Разрешение для этой вкладки")
    resolution.select_option("compact")
    page.get_by_role("link", name="Открыть проверку камеры").click()
    camera_on.wait_for()
    assert not page.evaluate("starts.length") and not sockets and not requests
    assert page.get_by_label("Устройство для этой вкладки").input_value() == "test-camera-B"
    assert resolution.input_value() == "compact"
    assert not page.evaluate("JSON.stringify(localStorage).includes('test-camera-B')")
    page.evaluate("window.deny=true")
    camera_on.click()
    page.get_by_text("Камера недоступна.", exact=False).wait_for()
    camera_on.wait_for()
    assert not page.evaluate("testTracks.length")
    page.evaluate("window.deny=false")
    camera_on.click()
    visible.wait_for()
    page.get_by_text("Лицо видно · Плечи видны").wait_for()
    assert page.evaluate("starts") == ["test-camera-B"] * 2
    assert page.evaluate("sizes") == [[640, 360]] * 2
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    if report:
        report.mkdir(exist_ok=True, parents=True)
        page.screenshot(path=str(report / "tracking-active.png"))
    drawn = """() => {const el=document.querySelector('main canvas');
      return el.getContext('2d').getImageData(0,0,el.width,el.height).data.some(x=>x!==0)}"""
    page.wait_for_function(drawn)
    page.get_by_label("Соединения", exact=True).uncheck()
    page.get_by_label("Точки кисти", exact=True).uncheck()
    page.wait_for_function("() => !(" + drawn + ")()")
    page.get_by_label("Соединения", exact=True).check()
    page.wait_for_function(drawn)
    page.get_by_label("Устройство для этой вкладки").select_option("test-camera-A")
    page.wait_for_function("testTracks.length===2 && testTracks[0].readyState === 'ended'")
    visible.wait_for()
    resolution.select_option("standard")
    page.wait_for_function("testTracks.length===3 && testTracks[1].readyState === 'ended'")
    visible.wait_for()
    assert page.evaluate("sizes.slice(-2)") == [[640, 360], [1280, 720]]
    assert page.evaluate("starts.slice(-2)") == ["test-camera-A"] * 2
    page.get_by_text("Кадров за 3 секунды", exact=False).wait_for()
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    camera_on.wait_for()
    stopped()
    assert not page.locator("main video").count() and not page.get_by_text("Координаты кистей").count()
    camera_on.click()
    visible.wait_for()
    page.evaluate("window.failTracker=true")
    page.get_by_text("Не удалось отследить", exact=False).wait_for()
    stopped()
    assert not sockets and len(requests) == 1 and requests[0][1].endswith("holistic.js")
    page.evaluate("window.failTracker=false;window.stallTracker=true")
    camera_on.click()
    page.get_by_text("Не удалось отследить", exact=False).wait_for()
    stopped()
    page.evaluate("window.stallTracker=false")
    camera_on.click()
    visible.wait_for()
    button("Выключить камеру").click()
    stopped()
    resolution.select_option("compact")
    print("Denial, opt-in preview, resolution, cadence, overlay, pagehide, failed and stalled tracker recovery passed.")
    page.goto(url + "#/talk")
    begin = button("Serverga yuborishga roziman")
    begin.click()
    page.get_by_text("UzSL serveri tayyor", exact=True).wait_for()
    page.wait_for_function("document.body.innerText.includes('2 ta qo‘l')")
    button("Kamerani tanlash").click()
    page.get_by_role("button", name=re.compile("^Test camera B")).click()
    begin.wait_for()
    stopped()
    assert len(sockets) == 1 and packets
    assert page.evaluate("starts.at(-1)") == "test-camera-A"
    assert page.evaluate("sizes.at(-1)") == [640, 360]
    begin.click()
    page.wait_for_function("testTracks.at(-1).readyState==='live'")
    assert page.evaluate("starts.at(-1)") == "test-camera-B"
    page.evaluate("testTracks.at(-1).dispatchEvent(new Event('ended'))")
    begin.wait_for()
    stopped()
    assert len(sockets) == 2 and not errors, errors
    page.goto(url + "#/tracking-lab")
    camera_on.wait_for()
    page.reload()
    camera_on.wait_for()
    assert page.get_by_label("Устройство для этой вкладки").input_value() == ""
    assert resolution.input_value() == "standard"
    assert not page.evaluate("starts.length") and not errors
    print("Source changes and interruptions ended Talk. Reload forgot the device. No real camera or server used.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:4173/SIGNAL/")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True,
                                            args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        check(browser.new_page(viewport={"width": 375, "height": 812}), args.url, args.report)
        browser.close()
