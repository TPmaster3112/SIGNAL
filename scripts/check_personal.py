"""Local end-to-end exercise of personal examples with an isolated browser and artificial landmarks.

No participant, actual gesture or UzSL model is involved. Never use real browser storage here.
"""
import argparse
import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from check_browser import MEDIA

TRACKER = """
window.Holistic = class {
  setOptions() {}
  onResults(cb) {this.notify = cb;}
  async send({image}) {
    const hand = (x, direction) => Array.from({length:21}, (_,i) => ({
      x:x+(i%5)*.025, y:.5+direction*Math.floor(i/5)*.025, z:(i%3)*.005
    }));
    this.notify({image, leftHandLandmarks:hand(.25, 1),
      rightHandLandmarks:window.oneHand ? undefined : hand(.65, window.variant ? -1 : 1)});
  }
};
"""


def check(page, url, report):
    origin = urlsplit(url)[:2]
    errors, network = [], []
    page.add_init_script(MEDIA)
    page.set_default_timeout(15000)
    page.route("**/holistic.js", lambda r: r.fulfill(content_type="application/javascript", body=TRACKER))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("websocket", lambda ws: network.append("ws"))
    page.on("request", lambda r: network.append(r.method) if r.method != "GET" or
            (urlsplit(r.url)[:2] != origin and not r.url.endswith("/holistic.js")) or
            r.url.endswith((".pth", ".wasm", ".graph")) else None)
    page.goto(url + "#/my-signs")
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    text = lambda name: page.get_by_text(name, exact=True)
    stopped = lambda: page.wait_for_function("testTracks.every(t => t.readyState === 'ended')")

    def layout(label):
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), label
        if report:
            page.screenshot(path=str(report / (label + ".png")), full_page=True)

    def create(name):
        button("Новый жест").click()
        page.locator("#sign-label").fill(name)
        page.locator("#sign-meaning").fill("Synthetic fixture")
        button("Создать").click()
        text("Примеров · 0 из 5").wait_for()
        page.get_by_label("Две руки", exact=True).check()
        stopped()

    def capture(test=False):
        button("Включить камеру").click()
        text("Можно начинать").wait_for()
        button("Проверить по таймеру" if test else "Записать по таймеру").click()
        page.get_by_role("timer").wait_for()
        button("Завершить").click()
        stopped()

    create("Fixture A")
    layout("personal-empty")
    assert not page.evaluate("testTracks.length")
    page.evaluate("window.oneHand=true")
    button("Включить камеру").click()
    text("Покажите обе руки").wait_for()
    assert button("Записать по таймеру").is_disabled()
    page.evaluate("window.oneHand=false")
    button("Записать по таймеру").click()
    page.get_by_role("timer").wait_for()
    layout("personal-timer")
    button("Отменить").click()
    stopped()
    text("Примеров · 0 из 5").wait_for()
    for name in ("Fixture A", "Fixture B"):
        if name == "Fixture B":
            create(name)
            page.evaluate("window.variant=true")
        for i in range(5):
            capture()
            page.get_by_text(re.compile(rf"^Примеров · {i+1} ")).wait_for()
            assert page.get_by_label("Одна рука", exact=True).is_disabled()
        if name == "Fixture A":
            button("Проверка").click()
            page.get_by_text(re.compile("Пока можно проверить сходство")).wait_for()
            capture(test=True)
            text("Движение похоже на единственный подходящий жест — Fixture A.").wait_for()
            assert button("Сравнить сохранённые примеры").is_disabled()
            button("Запись").click()
            assert button("Удалить пример 5").count() and not button("Удалить пример 6").count()
        print(name, "five paired examples recorded locally.")
    page.reload()
    button("Открыть жест Fixture B").click()
    assert page.get_by_label("Две руки", exact=True).is_checked()
    assert not page.evaluate("testTracks.length")
    assert not page.evaluate("localStorage.getItem('signal-signs-storage').includes('landmarks')")
    button("Проверка").click()
    page.evaluate("window.variant=true")
    capture(test=True)
    text("Жест совпал — Fixture B.").wait_for()
    button("Сравнить сохранённые примеры").click()
    page.get_by_text(re.compile("^Совпадения · 10 из 10")).wait_for()
    layout("personal-scored")
    print("Reload, fresh test, paired separation and leave-one-out passed.")
    button("Открыть личный словарь в разговоре").click()
    button("Kamerani yoqish").wait_for()
    stopped()
    assert page.get_by_label("Imo tilini tanlang").input_value() == "all"
    button("Kamerani yoqish").click()
    page.locator("section[aria-labelledby=recognition-heading]").get_by_text("Fixture B", exact=True).wait_for()
    layout("personal-talk")
    page.get_by_label("Imo tilini tanlang").select_option("uzsl")
    stopped()
    assert not page.locator("#recognition-heading").count()
    assert not network and not errors, (network, errors)
    print("Local Talk isolated from the UzSL model and network. Camera closed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:4173/SIGNAL/")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    if args.report:
        args.report.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True,
                                            args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        check(browser.new_page(viewport={"width":375, "height":812}), args.url, args.report)
        browser.close()
