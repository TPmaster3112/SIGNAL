"""Compare a local FastAPI service and browser graph using only synthetic geometry.

Start the pinned baseline API on 127.0.0.1:8091 and the Pages preview on port 4173.
Every model or API request is intercepted. External requests and real cameras are disallowed.
"""
import argparse
import shutil
import struct
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from check_browser import MEDIA, TRACKER, ROOT

API = "http://127.0.0.1:8091/api/clip"


def check(page, args):
    errors, calls, posts, held = [], [], [], []
    condition = "normal"
    origin = "http://127.0.0.1:4173"
    headers = {"Access-Control-Allow-Origin": origin, "Cache-Control": "no-store"}
    page.set_default_timeout(16000)
    page.add_init_script(MEDIA + "\nwindow.testFace=true;window.testOneHand=true")
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("websocket", lambda _: errors.append("Unexpected WebSocket"))

    def route(record):
        request = record.request
        parts = urlsplit(request.url)
        if parts.path == "/api/clip":
            calls.append(request.method)
            assert not parts.query and not request.headers.get("referer") and not request.headers.get("cookie")
            if request.method == "GET":
                response = record.fetch(url=API, headers={**request.headers, "Origin": origin}, max_redirects=0)
                assert response.status == 200
                info = response.json()
                if condition == "wrong-layout":
                    info["layoutSha256"] = "0" * 64
                if condition == "simulated-extra":
                    info.update(classes=51, classIds=info["classIds"]+["fixture_only"], modelVersion="expanded")
                record.fulfill(response=response, json=info)
                return
            assert request.method == "POST" and request.headers["content-type"] == "application/octet-stream"
            assert len(request.headers["x-signal-model"]) == 64
            body = request.post_data_buffer
            assert body and 8*948 <= len(body) <= 30*948 and len(body) % 948 == 0
            for row in struct.iter_unpack("<I236f", body):
                assert row[0] <= 3000 and all(-2 <= x <= 2 for x in row[1:])
            posts.append(len(body))
            assert not page.evaluate("testTracks.some(t => t.readyState === 'live')")
            if condition == "changed":
                record.fulfill(status=409, json={"error":"model_changed"}, headers=headers)
            elif condition == "simulated-extra":
                record.fulfill(json={"modelKey":request.headers["x-signal-model"], "indices":[50,1,0]}, headers=headers)
            elif condition == "waiting":
                held.append(record)
            else:
                response = record.fetch(url=API, headers={**request.headers, "Origin": origin}, max_redirects=0)
                assert response.status == 200, response.status
                record.fulfill(response=response)
            return
        if parts.path.endswith("/holistic.js"):
            tracker = TRACKER.replace("const hand =", "if (window.pauseOutput) return; const hand =")
            record.fulfill(content_type="application/javascript", body=tracker)
        elif parts.path.endswith("/best_model.pth"):
            record.fulfill(path=args.weights, headers=headers)
        elif request.url.startswith(origin + "/") and request.method == "GET":
            record.continue_()
        else:
            errors.append("Unexpected " + request.method + " " + parts.path)
            record.abort()

    page.route("**/*", route)
    page.goto(origin + "/SIGNAL/#/uzsl-clip?target=bahor")
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    lesson = page.get_by_role("combobox", name="Слово для самопроверки")
    choices = page.locator("main ol li")
    submit = button("Отправить этот жест")
    close = button("Завершить серверную проверку")

    def connect():
        panel = page.locator("details").filter(has_text="Запросить список жестов сервера")
        if not panel.evaluate("e => e.open"):
            panel.locator("summary").click()
        button("Запросить список жестов сервера").click()

    def capture(remote=True):
        previous = len(posts)
        button("Включить камеру").click()
        button("Проверить по таймеру").click()
        button("Завершить").click()
        if remote:
            submit.wait_for()
            assert lesson.is_disabled()
        else:
            choices.nth(2).wait_for()
        page.wait_for_function("testTracks.length && testTracks.every(t => t.readyState === 'ended')")
        assert len(posts) == previous
        assert page.evaluate("['#root','main'].every(s=>{const e=document.querySelector(s);return e.scrollWidth<=e.clientWidth})")

    assert lesson.input_value() == "1" and not calls
    button("Загрузить модель · 7,1 МБ").click()
    capture(False)
    local = choices.all_inner_texts()
    assert len(local) == 3 and not calls
    button("Сменить способ проверки").click()
    condition = "wrong-layout"
    connect()
    page.get_by_role("alert").wait_for()
    assert calls == ["GET"] and not button("Включить камеру").count()
    condition = "normal"
    connect()
    page.get_by_text("Классов на сервере · 50", exact=True).wait_for()
    button("Включить камеру").click()
    button("Проверить по таймеру").click()
    page.evaluate("window.pauseOutput=true")
    page.get_by_text("Нужно хотя бы 8 кадров", exact=False).wait_for()
    page.wait_for_function("testTracks.every(t => t.readyState === 'ended')")
    assert not submit.count() and not posts and not choices.count()
    page.evaluate("window.pauseOutput=false")
    print("No frames after countdown produced recovery guidance without a send or stale suggestions.")
    capture()
    button("Удалить без отправки").click()
    assert not posts and not choices.count()
    capture()
    page.evaluate("window.dispatchEvent(new Event('pagehide'))")
    button("Загрузить модель · 7,1 МБ").wait_for()
    assert not posts and not submit.count()
    print("No upload during local inference, malformed handshake, discard or page hide.")
    connect()
    capture()
    if args.report:
        page.screenshot(path=str(args.report / "clip-confirm.png"), full_page=True)
    submit.click()
    choices.nth(2).wait_for()
    assert choices.all_inner_texts() == local and len(posts) == 1
    assert lesson.is_enabled()
    print("Real local PyTorch and WebAssembly returned the same three ordered IDs for one hand.")
    page.evaluate("window.testOneHand=false")
    condition = "changed"
    capture()
    submit.click()
    page.get_by_text("Модель на сервере изменилась.", exact=False).wait_for()
    assert len(posts) == 2 and not choices.count() and not submit.count()
    condition = "simulated-extra"
    connect()
    page.get_by_text("Классов на сервере · 51", exact=True).wait_for()
    lesson.select_option("50")
    capture()
    submit.click()
    page.get_by_text("Fixture only · место 1", exact=False).wait_for()
    close.click()
    assert lesson.input_value() == "-1" and not choices.count()
    assert lesson.locator("option").count() == 51
    print("Stale model rejected. Synthetic extra class is available only inside its own server session.")
    condition = "waiting"
    connect()
    capture()
    with page.expect_request(lambda r: r.method == "POST"):
        submit.click()
    button("Отменить запрос").click()
    button("Загрузить модель · 7,1 МБ").wait_for()
    assert len(held) == 1 and len(posts) == 4
    held[0].fulfill(json={"modelKey":"f"*64,"indices":[1,2,3]}, headers=headers)
    assert not choices.count() and not submit.count() and not errors, errors
    assert page.evaluate("testTracks.every(t=>t.readyState==='ended')")
    print("Cancellation, no retries, no late results, no unexpected traffic. Synthetic clips only.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--weights", type=Path, default=ROOT / "uzsl-service/model/best_model.pth")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    if args.report:
        args.report.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True,
                                            args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        check(browser.new_page(viewport={"width":375, "height":812}), args)
        browser.close()
