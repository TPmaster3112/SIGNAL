"""Check private library review and cancellation with artificial, disposable sign templates."""
import argparse
import json
import re
import shutil
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from check_personal_import import fixture


def sign(index, width=21, count=5):
    entry = fixture(f"Fixture {index}", width)["signs"][0]
    entry["id"] = f"test-{index}"
    entry["samples"] = [
        {**entry["samples"][0], "id": f"test-{index}-{j}", "signId": entry["id"], "timestamp": 100+j}
        for j in range(count)
    ]
    entry["sampleCount"] = count
    return entry


def check(page, url):
    errors, network, jobs = [], [], []
    page.set_default_timeout(30000)
    page.add_init_script("navigator.mediaDevices.getUserMedia=async()=>{window.opened=true;throw Error('test')}")
    # Observe the application asking the real browser to terminate its worker.
    # Chrome's DevTools close event can trail terminate() on slower systems.
    page.add_init_script("""window.testWorkerTerminations = 0;
      const terminate = Worker.prototype.terminate;
      Worker.prototype.terminate = function() {
        window.testWorkerTerminations++;
        return terminate.call(this);
      };""")
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("websocket", lambda _: network.append("ws"))
    page.on("request", lambda r: network.append(r.method) if r.method != "GET" or
            urlsplit(r.url)[:2] != urlsplit(url)[:2] else None)
    page.on("worker", lambda w: jobs.append(w.url))
    button = lambda label: page.get_by_role("button", name=label, exact=True)
    text = lambda label: page.get_by_text(label, exact=True)

    def add(items, total):
        page.goto(url+"#/settings")
        page.get_by_label("Import backup file", exact=True).set_input_files(
            dict(name="fixture.json", mimeType="application/json", buffer=json.dumps({"signs": items}).encode()))
        page.wait_for_function("""n => {
          const data = JSON.parse(localStorage.getItem('signal-signs-storage'));
          return data && data.state.signs.length === n;
        }""", arg=total)
        page.goto(url+"#/my-signs")
        button("Открыть жест Fixture 0").click()
        button("Проверка").click()

    page.goto(url+"#/my-signs")
    opener = button("Новый жест")
    opener.wait_for()
    opener.focus()
    opener.press("Enter")
    dialog = page.get_by_role("dialog")
    dialog.wait_for()
    page.keyboard.press("Escape")
    dialog.wait_for(state="hidden")
    page.wait_for_function("document.activeElement?.tagName === 'BUTTON' && document.activeElement.textContent.includes('Новый жест')")
    assert opener.evaluate("el => el === document.activeElement")
    print("Personal sign create dialog restores keyboard focus after cancel.")

    compare = button("Сравнить сохранённые примеры")
    add([sign(0), sign(1, 42)], 2)
    page.get_by_text(re.compile("Пока можно проверить сходство")).wait_for()
    compare.click()
    text("Нет двух жестов для сравнения с одинаковым числом рук.").wait_for()
    assert "100%" not in page.get_by_role("region", name="Проверка личного словаря").inner_text()
    add([sign(2)], 3)
    compare.click()
    text("Совпадения · 0 из 10 (0%)").wait_for()
    text("Спорных 10 · ошибок 0 · без ответа 0").wait_for()
    text("Без этого жеста выбрано «Fixture 2» · 5").wait_for()
    assert page.get_by_text("Проверьте примеры № 1, 2, 3, 4, 5", exact=True).count() == 2
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    button("К примерам жеста Fixture 2").click()
    page.get_by_role("heading", name="Fixture 2", exact=True).wait_for()
    page.get_by_label("Удалить пример 5", exact=True).wait_for()
    assert not page.workers
    print("Single- and paired-hand groups separated. Ties and competing signs are visible. Review link works.")

    # A large artificial library leaves time to exercise interruption before completion.
    add([sign(3, count=240)], 4)
    before = page.evaluate("localStorage.getItem('signal-signs-storage')")
    with page.expect_worker() as first:
        compare.click()
    before_cancel = page.evaluate("window.testWorkerTerminations")
    with first.value.expect_event("close", timeout=15000):
        button("Отменить проверку").click()
        page.wait_for_function("n => window.testWorkerTerminations > n", arg=before_cancel, timeout=5000)
    text("Проверка отменена. Данные не изменились.").wait_for()
    with page.expect_worker() as second:
        compare.click()
    button("Отменить проверку").wait_for()
    before_navigation = page.evaluate("window.testWorkerTerminations")
    with second.value.expect_event("close", timeout=15000):
        button("Открыть жест Fixture 1").click()
        page.wait_for_function("n => window.testWorkerTerminations > n", arg=before_navigation, timeout=5000)
    page.get_by_role("heading", name="Fixture 1", exact=True).wait_for()
    assert not page.get_by_role("progressbar", name="Ход сравнения").count()
    assert page.evaluate("localStorage.getItem('signal-signs-storage')") == before
    assert not page.evaluate("window.opened") and not network and not errors, (network, errors)
    assert len(jobs) >= 4 and all(urlsplit(job)[:2] == urlsplit(url)[:2] for job in jobs)
    assert not page.workers
    print("Review workers stopped after cancellation and navigation. No camera, network transfer or sign edits.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:4173/SIGNAL/")
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
        check(browser.new_page(viewport={"width": 375, "height": 812}), args.url)
        browser.close()
