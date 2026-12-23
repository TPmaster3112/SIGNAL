"""Browser checks for separate baseline consent and aggregate viewer. Fixture data only."""
import argparse
import json
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

def check(url, report, width):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
        page = browser.new_page(viewport={"width":width,"height":850})
        errors, sends = [], []
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.on("request",lambda r:sends.append(r.url) if r.method!="GET" else None)
        page.add_init_script("navigator.mediaDevices.getUserMedia=async()=>{window.cameraUnexpected=true;throw Error('Camera not expected')}")
        page.goto(url+"#/model-lab",wait_until="domcontentloaded")
        panel=page.get_by_role("region",name="Независимая проверка 50 базовых жестов")
        selector=panel.locator('input[type="file"]')
        data=json.loads(report.read_text())
        selector.set_input_files({"name":"fixture-only.json","mimeType":"application/json","buffer":json.dumps(data).encode()})
        panel.get_by_text("Покрыто классов",exact=False).wait_for()
        assert panel.get_by_text("Попыток 2",exact=False).is_visible()
        assert panel.get_by_text("bahor",exact=False).first.is_visible()
        wrong={**data, "frames":[1]}
        selector.set_input_files({"name":"malformed.json","mimeType":"application/json","buffer":json.dumps(wrong).encode()})
        panel.get_by_role("alert").wait_for()
        assert not panel.get_by_text("Покрыто классов",exact=False).is_visible()
        panel.get_by_role("link",name="Записи только для проверки").click()
        purpose=page.get_by_role("combobox",name="Назначение записи")
        assert purpose.input_value()=="baseline-evaluation"
        consent=page.get_by_label("Участник дал явное согласие",exact=False)
        assert "основной модели на 50 жестов" in consent.locator("..").inner_text()
        assert not consent.is_checked()
        consent.check()
        assert purpose.is_disabled()
        consent.uncheck()
        purpose.select_option("research-evaluation")
        assert "внешней модели" in consent.locator("..").inner_text()
        assert not page.evaluate("window.cameraUnexpected === true")
        assert not errors and not sends,(errors,sends)
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        browser.close()
        print(f"PASS {width}: independent baseline aggregate import/reject, exact separate consent, no camera or POST")

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--url",default="http://127.0.0.1:4173/SIGNAL/")
    p.add_argument("--fixture-report",type=Path,required=True)
    a=p.parse_args()
    for width in (375,1280):check(a.url,a.fixture_report,width)
