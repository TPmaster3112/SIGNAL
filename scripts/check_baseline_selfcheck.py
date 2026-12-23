"""Real pinned weights and synthetic camera frames, to verify the user-flow only."""
import argparse
import json
import shutil
import re
from pathlib import Path
from playwright.sync_api import sync_playwright
from check_browser import TRACKER, MEDIA, BASE_IDS

def verify(url, weights, width):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=shutil.which("chromium"), headless=True,
            args=["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"])
        page = browser.new_page(viewport={"width":width,"height":850}, accept_downloads=True)
        page.set_default_timeout(30000)
        errors, requests = [], []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda r: requests.append((r.method,r.url)))
        page.add_init_script(MEDIA)
        page.add_init_script("window.testFace=true;window.testOneHand=true")
        page.route("**/holistic.js", lambda r:r.fulfill(content_type="application/javascript",body=TRACKER))
        page.route("**/best_model.pth", lambda r:r.fulfill(path=weights,headers={"Access-Control-Allow-Origin":"*"}))
        page.goto(url+"#/uzsl-clip?target=bahor",wait_until="domcontentloaded")
        button=lambda name:page.get_by_role("button",name=name,exact=True)
        target=page.get_by_role("combobox",name="Слово для самопроверки")
        button("Загрузить модель · 7,1 МБ").click()
        button("Включить камеру").wait_for(timeout=60000)
        button("Начать серию самопроверки").click(timeout=6000)
        assert button("Скачать отчёт самопроверки").is_disabled()
        def start():
            button("Включить камеру").click()
            button("Проверить по таймеру").click()
            assert target.is_disabled()
        start()
        page.get_by_role("timer").wait_for()
        button("Отменить").click()
        page.get_by_text("Попытки: 0",exact=True).wait_for()
        start()
        page.get_by_text("Попытки: 1",exact=True).wait_for()
        choice = page.get_by_role("button", name=re.compile("^Добавить .+ в фразу$")).first
        word = choice.get_attribute("aria-label").removeprefix("Добавить ").removesuffix(" в фразу")
        choice.click()
        phrase = page.get_by_role("textbox", name="Текст фразы")
        assert phrase.input_value() == word
        phrase.fill("Salom")
        button("Очистить фразу").click()
        assert phrase.input_value() == ""
        target.select_option("49")
        start()
        page.get_by_text("Попытки: 2",exact=True).wait_for()
        target.select_option("-1")
        start()
        page.locator("main ol li").nth(2).wait_for()
        assert page.get_by_text("Попытки: 2",exact=True).is_visible()
        with page.expect_download() as download:
            button("Скачать отчёт самопроверки").click()
        value=json.loads(Path(download.value.path()).read_text())
        assert value["schema"]=="signal.uzsl.baseline-self-check.v1"
        assert value["independentEvaluation"] is False and value["scope"]=="self-reported-local-only"
        assert value["totals"]["attempts"]==2
        assert [x["classId"] for x in value["classes"]]==[BASE_IDS[1],BASE_IDS[49]]
        assert all(x["attempts"]==1 and sum(v["count"] for v in x["firstAnswers"])==1 for x in value["classes"])
        assert set(value)=={"schema","scope","independentEvaluation","modelSha256","graphSha256","totals","classes"}
        assert all(set(x)=={"classId","attempts","top1","top3","firstAnswers"} for x in value["classes"])
        assert page.evaluate("testTracks.every(t=>t.readyState==='ended')")
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert not errors, errors
        assert all(m=="GET" for m,_ in requests),requests
        button("Очистить серию").click()
        page.get_by_text("Попытки: 0",exact=True).wait_for()
        assert button("Скачать отчёт самопроверки").is_disabled()
        page.goto(url+"#/model-lab",wait_until="domcontentloaded")
        panel=page.get_by_role("region",name="Самопроверки базовой модели")
        selector=panel.get_by_label("Импорт отчётов самопроверки")
        selector.set_input_files({"name":"selfcheck.json","mimeType":"application/json","buffer":json.dumps(value).encode()})
        panel.get_by_text("Отчётов: 1 · попыток: 2",exact=False).wait_for()
        selector.set_input_files({"name":"copy.json","mimeType":"application/json","buffer":json.dumps(value).encode()})
        panel.get_by_text("Повтор отчёта:",exact=False).wait_for()
        assert panel.get_by_text("Отчётов: 1 · попыток: 2",exact=False).is_visible()
        panel.get_by_role("button",name="Очистить импорт").click()
        panel.get_by_text("Отчётов: 0 · попыток: 0",exact=False).wait_for()
        assert not errors, errors
        assert all(m=="GET" for m,_ in requests), requests
        browser.close()
        print(f"PASS {width}: 2 selected attempts, cancel/untargeted excluded, aggregate export/reset, confirmed phrase edit/clear, no POST or retained tracks; synthetic camera only.")
if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--url",default="http://127.0.0.1:5175/SIGNAL/")
    p.add_argument("--weights",type=Path,required=True)
    p.add_argument("--width",type=int,default=375)
    a=p.parse_args()
    verify(a.url,a.weights,a.width)
