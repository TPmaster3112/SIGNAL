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


def check(page, directory, url, python, report_dir=None):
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
    entry = page.get_by_label("Класс жеста")
    assert entry.input_value() == ""
    plan = page.locator("summary").filter(has_text="План повторений")
    plan.click()
    group = page.get_by_label("Группа жестов")
    goal = page.get_by_label("Повторений на класс")
    choose = button("Выбрать предложенный жест")
    group.select_option("control")
    choose.click()
    assert entry.input_value() == "bugun"
    group.select_option("added")
    goal.select_option("1")
    choose.click()
    assert entry.input_value() == "rahmat" and not page.evaluate("testTracks.length")
    start = button("Начать запись последовательности")
    timed = button("Один жест по таймеру")
    confirm = button("Подтвердить границы и сохранить")
    slider = page.get_by_role("slider", name="Кадр для просмотра")
    assert start.is_disabled() and timed.is_disabled()
    consent = page.get_by_label(re.compile("Участник дал"))
    consent.check()
    assert not page.evaluate("testTracks.length")
    assert start.is_disabled() and page.get_by_label("Назначение записи").is_disabled()
    # Hand count is valid but the point used for baseline centering is absent.
    button("Включить камеру").click()
    page.get_by_text(re.compile("Не виден ориентир лица")).wait_for()
    timed.click()
    page.get_by_role("dialog").get_by_text(re.compile("Не виден ориентир лица")).wait_for()
    assert confirm.is_disabled()
    button("Удалить попытку").click()
    assert button("Проверить и экспортировать landmarks").is_disabled()
    button("Включить камеру").click()
    start.click()
    button("Завершить").click()
    page.get_by_role("status").filter(has_text="Не виден ориентир лица").nth(1).wait_for()
    assert button("Проверить и экспортировать landmarks").is_disabled()
    page.evaluate("window.testFace = true")
    page.get_by_text("Ориентир лица виден.", exact=True).wait_for()
    button("Отменить").click()
    print("Missing face reference blocked timed and continuous collection.")

    timed.click()
    page.get_by_role("timer").wait_for()
    button("Отменить").click()
    assert not page.get_by_role("dialog").count()
    assert button("Проверить и экспортировать landmarks").is_disabled()
    page.wait_for_function("testTracks.every(t => t.readyState === 'ended')")
    button("Включить камеру").click()
    start.click()
    assert button("Завершить").is_disabled()
    page.get_by_text(re.compile(r"^Запись активна · [1-9]\d+ кадров · ")).wait_for()
    button("Завершить").click()
    button("Просмотреть").wait_for()
    button("Выключить камеру").click()
    page.wait_for_function("testTracks.length && testTracks.every(t => t.readyState === 'ended')")
    original = download("Проверить и экспортировать landmarks", "original.json")
    raw = json.loads(original.read_text())["utterances"][0]
    compare = page.get_by_label("Сверить скачанный JSON")
    release = button("Очистить сверенные черновики (1) и продолжить")
    assert not release.count() and not choose.count()
    compare.set_input_files(original)
    release.wait_for()
    assert button("Удалить запись").count() == 1
    button("Просмотреть").click()
    slider.press("ArrowRight")
    button("Начало здесь").click()
    slider.press("End")
    slider.press("ArrowLeft")
    button("Конец здесь").click()
    button("Сохранить границы").click()
    assert not release.count() and not compare.count()
    button("Просмотреть").click()
    assert slider.input_value() == "2"
    button("Вся запись").click()
    button("Закрыть без изменений").click()
    export = download("Проверить и экспортировать landmarks", "synthetic-test.json")
    info = json.loads(export.read_text())
    # A same-length change or previously downloaded boundaries must not authorize clearing.
    changed = export.read_bytes().replace(b'"rahmat"', b'"edited"', 1)
    assert changed != export.read_bytes() and len(changed) == export.stat().st_size
    compare.set_input_files(dict(name="replaced.json", mimeType="application/json", buffer=changed))
    page.get_by_text("Файл отличается от последней выгрузки", exact=False).wait_for()
    assert not release.count()
    compare.set_input_files(export)
    release.wait_for()
    compare.set_input_files(original)
    page.get_by_text("Файл отличается от последней выгрузки", exact=False).wait_for()
    assert not release.count()
    kept = info["utterances"][0]
    frames = kept["frames"]
    assert kept["id"] == raw["id"] and kept["purpose"] == raw["purpose"] == "collection"
    assert kept["segments"] == [{**raw["segments"][0], "startFrame": 0, "endFrame": len(raw["frames"])-2}]
    origin = raw["frames"][1]["timestampMs"]
    assert frames == [{**f, "timestampMs": f["timestampMs"] - origin} for f in raw["frames"][1:-1]]
    button("Просмотреть").click()
    button("Вся запись").click()
    button("Сохранить границы").click()
    restored = json.loads(download("Проверить и экспортировать landmarks", "restored.json").read_text())["utterances"][0]
    assert len(restored["frames"]) == len(raw["frames"]) and restored["segments"] == raw["segments"]
    assert all(len(f["landmarks"]) == 1662 and f["handCount"] == 2 for f in frames)
    assert all(b["timestampMs"] - a["timestampMs"] >= 100 for a, b in zip(frames, frames[1:]))
    assert len(info["utterances"][0]["segments"][0]["definitionSha256"]) == 64
    consent.uncheck()
    assert button("Проверить и экспортировать landmarks").is_disabled()
    button("Удалить запись").click()
    assert button("Проверить и экспортировать landmarks").is_disabled()
    assert choose.count() and not compare.count()
    print("Draft rejected. Explicit test selection, consent, fake camera, boundaries, export and deletion passed.")
    # A transition and a sign keep separate human boundaries. They cannot be
    # cropped as a single gesture. Revocation stops a new attempt immediately.
    kind = page.get_by_label("Первый сегмент")
    kind.select_option("transition")
    assert not timed.count()
    consent.check()
    button("Включить камеру").click()
    start.click()
    page.get_by_label("Следующий класс").select_option("rahmat")
    button("Отметить границу и следующий сегмент").click()
    # The controls may be well below a muted video. Playback must continue
    # with fresh camera frames rather than relying on visible-only autoplay.
    page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    page.wait_for_function("!document.querySelector('main video').paused")
    button("Завершить").click()
    button("Просмотреть").click()
    assert not button("Сохранить границы").count()
    page.keyboard.press("Escape")
    multi = json.loads(download("Проверить и экспортировать landmarks", "multi.json").read_text())["utterances"][0]
    first, second = multi["segments"]
    assert first["kind"] == "transition" and first["endFrame"] == second["startFrame"]
    assert second["kind"] == "sign" and second["endFrame"] == len(multi["frames"])
    assert second["definitionSha256"] == kept["segments"][0]["definitionSha256"]
    page.get_by_label("Класс жеста").select_option("rahmat")
    button("Включить камеру").click()
    timed.click()
    page.get_by_role("timer").wait_for()
    consent.uncheck()
    page.wait_for_function("testTracks.every(t => t.readyState === 'ended')")
    assert not page.get_by_role("timer").count() and button("Удалить запись").count() == 1
    assert not release.count() and not compare.count()
    consent.check()
    compare.set_input_files(directory / "multi.json")
    release.click()
    page.get_by_text("Партии, сверенные и убранные из памяти · 1", exact=True).wait_for()
    assert not button("Удалить запись").count() and not choose.count()
    assert entry.input_value() == "" and goal.input_value() == "1" and group.input_value() == "added"
    assert not compare.count() and button("Проверить и экспортировать landmarks").is_disabled()
    page.get_by_label("ID сессии").fill("synthetic-second")
    assert not consent.is_checked() and not choose.count()
    goal.select_option("2")
    choose.click()
    page.get_by_text("Повторений у этого участника · 1", exact=True).wait_for()
    assert entry.input_value() == "rahmat"
    page.get_by_label("Псевдонимный ID участника").fill("test-other")
    page.get_by_text("Повторений у этого участника · 0", exact=True).wait_for()
    assert not page.get_by_text("Партии, сверенные и убранные", exact=False).count()
    assert not page.evaluate("JSON.stringify(localStorage).includes('synthetic-test')")
    print("Plan rotation, byte match, stale export, release, same signer across sessions and signer reset passed.")
    print("Transitions, sign boundaries and cancellation without losing the existing draft passed.")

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
    # Check the blocked view using aggregate counts only.
    report.update(participantCount=4, history={"versions": 2, "returningParticipants": 3},
                  splitErrors=["Split history requires additional participants to fill empty groups"])
    coverage.write_text(json.dumps(report))
    upload.set_input_files(coverage)
    page.get_by_text("Прошлых версий 2 · вернулись 3", exact=True).wait_for()
    page.get_by_text(re.compile("Прежние группы закреплены")).wait_for()
    report["history"]["ids"] = []
    coverage.write_text(json.dumps(report))
    upload.set_input_files(coverage)
    page.get_by_text(re.compile("Нужен сводный файл")).wait_for()
    assert not page.get_by_text(re.compile("Прежние группы закреплены")).count()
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
    page.set_viewport_size({"width":375, "height":812})
    timed.click()
    keep_miss = button("Подтвердить границы для учёта пропуска")
    keep_miss.wait_for()
    assert not confirm.count()
    page.get_by_text("Для проверки модели оба плеча", exact=False).wait_for()
    button("Удалить попытку").click()
    assert button("Проверить и экспортировать landmarks").is_disabled()
    button("Включить камеру").click()
    timed.click()
    keep_miss.click()
    button("Просмотреть").wait_for()
    page.evaluate("window.testCollapsedShoulders = false")
    button("Включить камеру").click()
    page.get_by_text("Плечи отслеживаются.", exact=True).wait_for()
    timed.click()
    confirm.wait_for()
    dialog = page.get_by_role("dialog")
    assert dialog.evaluate("el => el.scrollWidth <= el.clientWidth")
    assert page.evaluate("testTracks.every(t => t.readyState === 'ended')")
    assert page.locator("button", has_text="Проверить и экспортировать landmarks").is_disabled()
    slider.press("ArrowRight")
    button("Конец здесь").click()
    assert confirm.is_disabled()
    button("Вся запись").click()
    slider.press("ArrowRight")
    button("Начало здесь").click()
    slider.press("End")
    slider.press("ArrowLeft")
    button("Конец здесь").click()
    total = int(slider.get_attribute("max"))
    assert 10 <= total <= 30
    if report_dir:
        report_dir.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(report_dir / "review-mobile.png"))
    button("Смотреть").click()
    button("Пауза").click()
    confirm.click()
    separate = download("Проверить и экспортировать landmarks", "synthetic-eval.json")
    compare.set_input_files(separate)
    release_two = button("Очистить сверенные черновики (2) и продолжить")
    release_two.wait_for()
    plan.click()
    release_two.scroll_into_view_if_needed()
    assert page.evaluate("""['#root','main'].every(sel => {
      const el = document.querySelector(sel);
      return !el.scrollLeft && el.scrollWidth <= el.clientWidth;
    })""")
    assert release_two.evaluate("button => button.getBoundingClientRect().left >= 0 && button.getBoundingClientRect().right <= innerWidth")
    if report_dir:
        page.screenshot(path=str(report_dir / "receipt-mobile.png"))
    miss, evaluated = json.loads(separate.read_text())["utterances"]
    assert miss["purpose"] == "research-evaluation" and miss["boundaryMethod"] == "human-marked"
    assert all(f["landmarks"][1448] == f["landmarks"][1452] for f in miss["frames"])
    assert all(f["landmarks"][1448] != f["landmarks"][1452] for f in evaluated["frames"])
    assert evaluated["purpose"] == "research-evaluation" and evaluated["boundaryMethod"] == "human-marked"
    assert evaluated["frames"][0]["timestampMs"] == 0 and len(evaluated["frames"]) == total - 2
    assert evaluated["segments"] == [{**kept["segments"][0], "endFrame": total - 2}]
    assert set(evaluated) == set(kept)
    print("Timed review, quality gates, discarded attempts, original recovery and mobile selection passed.")
    consent.uncheck()
    assert purpose.is_disabled() and not release_two.count()
    button("Удалить запись").first.click()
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
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    # The CLI runs under SERVICE, but relative paths belong to the caller.
    # Keep the venv symlink intact when converting to an absolute path.
    if Path(args.python).is_file():
        args.python = str(Path(args.python).absolute())
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True,
                                            args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        check(browser.new_page(), Path(temp), args.url, args.python, args.report)
        browser.close()
