"""Browser fixture to offline CLI to aggregate viewer. Never captures real hands or trains."""
import argparse
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from check_browser import TRACKER, MEDIA

SERVICE = Path(__file__).resolve().parents[1] / "uzsl-service"


def check(page, directory, url, python):
    failures, outbound = [], []
    page.set_default_timeout(12000)
    page.add_init_script(MEDIA)
    page.on("pageerror", lambda error: failures.append(str(error)))
    page.on("request", lambda req: outbound.append(req.method) if req.method != "GET" else None)
    page.on("websocket", lambda _: outbound.append("ws"))
    page.route("**/holistic.js", lambda route: route.fulfill(content_type="application/javascript", body=TRACKER))
    page.goto(url + "#/collection-tasks")
    button = lambda name: page.get_by_role("button", name=name, exact=True)

    def download(name, target):
        with page.expect_download() as event:
            button(name).click()
        event.value.save_as(directory / target)
        return directory / target

    draft = download("Скачать черновик для проверки", "draft.json")
    assert not json.loads(draft.read_text())["reviewedBy"]
    page.get_by_text("Провести лингвистическую проверку", exact=True).click()
    page.get_by_label("Код проверяющего").fill("test-only")
    for word in ("Rahmat", "Bugun"):
        page.get_by_label("Решение для " + word).select_option("approved")
        page.get_by_label("Описание жеста " + word).fill("Synthetic UI fixture only")
    assert button("Экспортировать проверенные классы").is_disabled()
    page.get_by_label(re.compile("Подтверждаю как специалист")).check()
    labels = download("Экспортировать проверенные классы", "classes.json")
    cls = json.loads(labels.read_text())["classes"]
    assert len(cls) == 52 and cls[-1]["evaluationOnly"] and cls[-2]["id"] == "rahmat"

    page.goto(url + "#/uzsl-data")
    page.get_by_role("heading", name="Сбор последовательностей UzSL").wait_for()
    upload = page.locator("main input[type=file]").first
    upload.set_input_files(draft)
    page.locator("main [role=status]").filter(has_text="reviewedBy").wait_for()
    upload.set_input_files(labels)
    page.get_by_text(re.compile("Словарь для сбора.*52")).wait_for()
    assert not page.evaluate("testTracks.length")
    page.get_by_label("Псевдонимный ID участника").fill("synthetic-test")
    page.get_by_label("Класс жеста").select_option("rahmat")
    start = button("Начать запись последовательности")
    assert start.is_disabled()
    consent = page.get_by_label(re.compile("Участник дал"))
    consent.check()
    start.click()
    page.get_by_text(re.compile(r"Запись активна.*\b[1-9]\d+ кадров")).wait_for()
    button("Завершить").click()
    button("Выключить камеру").click()
    page.wait_for_function("testTracks.length && testTracks.every(t => t.readyState === 'ended')")
    export = download("Проверить и экспортировать landmarks", "synthetic-test.json")
    info = json.loads(export.read_text())
    frames = info["utterances"][0]["frames"]
    assert all(len(f["landmarks"]) == 1662 and f["handCount"] == 2 for f in frames)
    assert all(b["timestampMs"] - a["timestampMs"] >= 100 for a, b in zip(frames, frames[1:]))
    assert len(info["utterances"][0]["segments"][0]["definitionSha256"]) == 64
    consent.uncheck()
    assert button("Проверить и экспортировать landmarks").is_disabled()
    button("Удалить запись").click()
    assert button("Проверить и экспортировать landmarks").is_disabled()
    print("Draft rejected. Explicit test selection, consent, fake camera, boundaries, export and deletion passed.")

    # Counts only. No authorization, consent evidence or training command is produced by this fixture.
    coverage = directory / "coverage.json"
    cmd = [python, "-m", "training.validate_dataset", export, labels, "--coverage", coverage]
    subprocess.run(cmd, check=True, cwd=SERVICE)
    report = json.loads(coverage.read_text())
    assert report["classes"]["rahmat"]["samples"] == 1
    assert report["classes"]["bugun"]["evaluationOnly"]
    assert "synthetic-test" not in coverage.read_text()
    export.write_text(json.dumps({**info, "synthetic": True}))
    rejected = subprocess.run(cmd[:-1] + [directory / "rejected.json"], cwd=SERVICE, capture_output=True)
    assert rejected.returncode and b"synthetic" in rejected.stderr

    page.goto(url + "#/model-lab")
    upload = page.get_by_label(re.compile("Сводка без координат"))
    upload.set_input_files(export)
    page.get_by_text(re.compile("Нужен сводный файл")).wait_for()
    upload.set_input_files(coverage)
    page.get_by_text("Примеров 1", exact=True).wait_for()
    page.get_by_label("Фильтр классов").fill("rahmat")
    row = page.get_by_role("row").filter(has_text="rahmat").inner_text()
    assert "примеров 14" in row and "участников 2" in row
    assert not outbound and not failures, (outbound, failures)
    print("Coverage CLI and Model Lab agree. No raw data accepted by summary viewer or sent over network.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:4173/SIGNAL/")
    parser.add_argument("--python", default=str(SERVICE / ".venv/bin/python"))
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True,
                                            args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        check(browser.new_page(), Path(temp), args.url, args.python)
        browser.close()
