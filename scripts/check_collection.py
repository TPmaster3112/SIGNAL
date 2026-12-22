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
    assert not page.evaluate("testTracks.length")
    assert start.is_disabled() and page.get_by_label("Назначение записи").is_disabled()
    button("Включить камеру").click()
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

    page.goto(url + "#/uzsl-research")
    page.get_by_role("link", name=re.compile("Собрать отдельные записи")).click()
    page.get_by_role("heading", name="Сбор последовательностей UzSL").wait_for()
    purpose = page.get_by_label("Назначение записи")
    assert purpose.input_value() == "research-evaluation"
    page.locator("main input[type=file]").first.set_input_files(labels)
    page.get_by_text(re.compile("Словарь для сбора.*52")).wait_for()
    page.get_by_label("Псевдонимный ID участника").fill("synthetic-eval")
    page.get_by_label("Класс жеста").select_option("rahmat")
    consent.check()
    assert page.evaluate("testTracks.every(t => t.readyState === 'ended')")
    page.evaluate("window.testCollapsedShoulders = true")
    button("Включить камеру").click()
    page.get_by_text("Покажите оба плеча.", exact=False).wait_for()
    page.evaluate("window.testCollapsedShoulders = false")
    page.get_by_text("Плечи отслеживаются.", exact=True).wait_for()
    start.click()
    page.get_by_text(re.compile(r"Запись активна.*\b[1-9]\d+ кадров")).wait_for()
    button("Завершить").click()
    button("Выключить камеру").click()
    separate = download("Проверить и экспортировать landmarks", "synthetic-eval.json")
    assert json.loads(separate.read_text())["utterances"][0]["purpose"] == "research-evaluation"
    consent.uncheck()
    assert purpose.is_disabled()
    button("Удалить запись").click()
    assert purpose.is_enabled()
    blocked = subprocess.run([python, "-m", "training.validate_dataset", separate, labels,
                              "--coverage", directory / "blocked.json"], cwd=SERVICE, capture_output=True)
    assert blocked.returncode and b"purpose" in blocked.stderr and not (directory / "blocked.json").exists()
    pending = directory / "pending.json"
    subprocess.run([python, "-m", "training.evaluate_research", separate, labels,
                    "--review-template", pending], cwd=SERVICE, check=True)
    review = json.loads(pending.read_text())
    assert review["mappings"]["rahmat"]["textHints"] == [{"word":"Rahmat", "outputIndex":432}]
    assert review["status"] == "pending" and review["trainingPermitted"] is False
    assert not outbound and not failures, (outbound, failures)
    print("Evaluation-only recording reached pending review and was blocked from the training intake.")

    # Arithmetic fixture only. No approved review, real recordings or model results.
    generated = subprocess.check_output([python, "-c", """
import json
from training.evaluate_research import aggregate_report, summarize
stats = summarize({"fixture_only":432, "control":None}, [
    ("test-only", "fixture_only", [432, 0, 1]), ("test-only", "control", [0, 1, 2])])
print(json.dumps(aggregate_report({"workerSha256":"1"*64, "preprocessingSha256":"2"*64}, stats)))
"""], cwd=SERVICE)
    page.goto(url + "#/model-lab")
    viewer = page.get_by_label(re.compile("Результаты · research-report"))
    viewer.set_input_files(separate)
    page.get_by_text(re.compile("Нужна согласованная сводка")).wait_for()
    viewer.set_input_files(dict(name="fixture.json", mimeType="application/json", buffer=generated))
    page.get_by_text("Проверено в каталоге 1", exact=True).wait_for()
    page.get_by_label("Фильтр результатов эксперимента").fill("Раҳмат")
    assert "fixture_only" in page.get_by_role("row").filter(has_text="fixture_only").inner_text()
    button("Закрыть результаты").click()
    assert not outbound and not failures
    print("Python aggregate fixture opened locally, raw export rejected.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:4173/SIGNAL/")
    parser.add_argument("--python", default=str(SERVICE / ".venv/bin/python"))
    args = parser.parse_args()
    # The CLI runs under SERVICE, but relative paths belong to the caller.
    # Keep the venv symlink intact when converting to an absolute path.
    if Path(args.python).is_file():
        args.python = str(Path(args.python).absolute())
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True,
                                            args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        check(browser.new_page(), Path(temp), args.url, args.python)
        browser.close()
