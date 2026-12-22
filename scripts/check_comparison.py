"""Verify arithmetic-only diagnostics in Chromium, without any recorded examples."""
import argparse
import json
import shutil
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

SERVICE = Path(__file__).resolve().parents[1] / "uzsl-service"
GENERATE = """
import json
from training.registry_validators import BASELINE_CHECKPOINT_SHA256
from training.comparison_summary import summarize
from training.test_comparison_summary import inputs
print(json.dumps(summarize(*inputs(), legacy_digest=BASELINE_CHECKPOINT_SHA256, candidate_digest="2"*64)))
"""


def check(page, url, generated, width):
    errors, outbound = [], []
    page.set_default_timeout(7500)
    page.set_viewport_size({"width": width, "height": 800})
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("websocket", lambda _: outbound.append("ws"))
    page.on("request", lambda r: outbound.append(r.method) if r.method != "GET" or
            urlsplit(r.url).netloc not in ("", urlsplit(url).netloc) else None)
    page.goto(url+"#/model-lab")
    page.get_by_role("button", name="Сравнение моделей").click()
    section = page.get_by_role("region", name="Сравнение на отложенных записях", exact=True)
    upload = section.get_by_label("Сводка · comparison-summary.json")

    def load(value):
        upload.set_input_files({"name": "fixture.json", "mimeType": "application/json",
                                "buffer": json.dumps(value).encode()})

    load({"testParticipants": ["private-test"], "summary": generated})
    section.get_by_role("alert").wait_for()
    load(generated)
    section.get_by_text("Участников в группе 2 · записей 51", exact=True).wait_for()
    assert section.get_by_text("Среднее по людям 50 % · минимум 0 %", exact=True).count() == 2
    section.get_by_role("button", name="Новые · 1").click()
    row = section.get_by_role("row").filter(has_text="new_label")
    assert "50" in row.inner_text() and "66,7" in row.inner_text()
    section.get_by_role("button", name="Контрольные · 2").click()
    section.get_by_label("Поиск в сравнении").fill("control b")
    row = section.get_by_role("row").filter(has_text="control_b").filter(has_text="Кандидат")
    assert "0 / 1" in row.inner_text()
    row.locator("summary").click()
    row.get_by_text("new_label · 1", exact=True).wait_for()
    assert section.get_by_role("row").filter(has_text="control_a").count() == 0
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    section.get_by_role("button", name="Закрыть сравнение").click()
    assert not section.get_by_text("new_label · 1", exact=True).count()
    load({**generated, "testParticipants": ["private-test"]})
    section.get_by_role("alert").wait_for()
    assert "private-test" not in section.inner_text()
    assert not errors and not outbound, (errors, outbound)
    print(f"{width}px: aggregate counts, class filters, rejection details and private file refusal passed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:4173/SIGNAL/")
    parser.add_argument("--python", default=str(SERVICE / ".venv/bin/python"))
    args = parser.parse_args()
    python = str(Path(args.python).absolute()) if Path(args.python).is_file() else args.python
    generated = json.loads(subprocess.check_output([python, "-c", GENERATE], cwd=SERVICE))
    assert "private-" not in str(generated)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
        for width in (375, 1280):
            page = browser.new_page()
            check(page, args.url, generated, width)
            page.close()
        browser.close()
