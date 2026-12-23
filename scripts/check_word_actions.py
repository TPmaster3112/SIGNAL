"""Check dictionary targets and personal UzSL with artificial motions in isolated Chromium."""
import argparse
import json
import re
import shutil
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from check_browser import MEDIA
from check_personal import TRACKER
from check_personal_review import sign


def templates():
    # Same movement in both languages. Only mode selection may distinguish them.
    frame = [[.25 + (i % 5) * .025, .5 + (i // 5) * .025, (i % 3) * .005] for i in range(21)]
    rows = [sign(0), sign(1)]
    for row, code in zip(rows, ("uzsl", "asl")):
        row["languageCode"] = code
        for sample in row["samples"]:
            sample["landmarks"] = [frame] * 10
    return {"signs": rows}


def check(page, url, width, report):
    errors, network = [], []
    page.set_default_timeout(12000)
    page.add_init_script(MEDIA + "\nwindow.oneHand=true;")
    page.route("**/holistic.js", lambda r: r.fulfill(content_type="application/javascript", body=TRACKER))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("websocket", lambda ws: network.append("ws"))
    page.on("request", lambda r: network.append(r.url) if r.method != "GET" or
            (urlsplit(r.url)[:2] != urlsplit(url)[:2] and not r.url.endswith("/holistic.js")) or
            r.url.endswith((".pth", ".wasm", ".graph", ".onnx")) or "/uzbek-dictionary-" in r.url else None)
    dialog = page.get_by_role("dialog")
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    text = lambda name: page.get_by_text(name, exact=True)
    go = lambda route: page.goto(url + "#/" + route)
    local = dialog.locator('a[href="#/my-signs?language=uzsl"]')
    trial = dialog.locator('a[href*="/uzsl-research"]')
    clip = dialog.locator('a[href*="/uzsl-clip"]')

    def layout(label):
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), label
        assert dialog.evaluate("el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().left>=0"), label
        if report:
            page.screenshot(path=str(report/f"{label}-{width}.png"))

    def word(key):
        go("dictionary?word=" + key)
        dialog.get_by_text("ID: " + key, exact=True).wait_for()
        assert local.count() == 1

    def expect_count(n):
        page.wait_for_function("""n => {
          const data = JSON.parse(localStorage.getItem('signal-signs-storage'));
          return (data?.state?.signs?.length ?? 0) === n;
        }""", arg=n)

    # Open a result using only the keyboard. Closing must restore the opener,
    # not document.body (which restarts keyboard navigation at the page header).
    go("dictionary")
    card = page.get_by_role("button", name=re.compile(r"\bBahor\b"))
    card.wait_for()
    card.focus()
    card.press("Enter")
    dialog.get_by_text("ID: bahor", exact=True).wait_for()
    assert dialog.evaluate("el => el.contains(document.activeElement)")
    page.keyboard.press("Escape")
    dialog.wait_for(state="hidden")
    page.wait_for_function("document.activeElement?.tagName === 'BUTTON' && document.activeElement.textContent.includes('Bahor')")
    assert card.evaluate("el => el === document.activeElement")
    print(width, "Dictionary keyboard opener focus restored.")

    word("bahor")
    assert clip.get_attribute("href") == "#/uzsl-clip?target=bahor"
    clip.click()
    assert page.get_by_label("Слово для самопроверки").input_value() == "1"
    word("rahmat")
    assert not clip.count() and trial.get_attribute("href") == "#/uzsl-research?target=432"
    layout("word")
    trial.click()
    text("Проверяем · Rahmat").wait_for()
    go("dictionary?word=missing")
    page.get_by_role("heading", name="UzSL Lug‘at").wait_for()
    assert not dialog.count()
    text("Bu so‘z lug‘atda topilmadi.").wait_for()
    go("dictionary?word=uzdict_00001")
    button("So‘zni ko‘rish uchun arxivni yuklash").wait_for()
    assert not dialog.count()
    word("aka")
    assert not clip.count() and not trial.count()
    page.keyboard.press("Escape")
    dialog.wait_for(state="hidden")
    assert "word=" not in page.url
    search = page.get_by_label("Lug‘atdan so‘z qidirish", exact=True)
    page.wait_for_function("document.activeElement?.getAttribute('type') === 'search'")
    assert search.evaluate("el => el === document.activeElement")
    go("uzsl-research?target=-1")
    text("Поиск по меткам и самопроверка").wait_for()
    word("rahmat")
    local.click()
    assert page.locator("#sign-label").input_value() == "Rahmat"
    assert page.locator("#sign-meaning").input_value() == "Раҳмат"
    assert page.locator("#sign-language").input_value() == "uzsl"
    layout("draft")
    button("Отмена").click()
    page.reload()
    button("Новый жест").wait_for()
    assert not dialog.count()
    expect_count(0)
    word("rahmat")
    local.click()
    button("Создать").click()
    text("Примеров · 0 из 5").wait_for()
    expect_count(1)
    word("rahmat")
    local.click()
    layout("duplicate")
    dialog.get_by_role("button", name=re.compile("^Открыть сохранённый жест Rahmat")).click()
    text("Примеров · 0 из 5").wait_for()
    expect_count(1)
    assert not page.evaluate("testTracks.length")
    print(width, "Dictionary, model separation, valid trial, draft, cancel, reload and duplicate passed.")
    go("talk")
    mode = page.get_by_label("Imo tilini tanlang")
    mode.select_option("uzsl-personal")
    button("Imolarni o‘rgatish ↗").click()
    button("Новый жест").click()
    assert page.locator("#sign-language").input_value() == "uzsl"
    button("Отмена").click()
    go("settings")
    page.get_by_label("Import backup file", exact=True).set_input_files(
        dict(name="fixture.json", mimeType="application/json", buffer=json.dumps(templates()).encode()))
    expect_count(3)
    go("my-signs")
    button("Открыть жест Fixture 0").click()
    button("Проверка").click()
    assert button("Сравнить сохранённые примеры").is_disabled()
    page.evaluate("localStorage.setItem('signal-pretrained-model','uzbek-alphabet')")
    button("Открыть мои жесты UzSL в разговоре").click()
    assert mode.input_value() == "uzsl-personal"
    assert not page.get_by_label("Tayyor modelni tanlang").count()
    assert not page.evaluate("testTracks.length")
    button("Kamerani yoqish").click()
    text("Solishtirish uchun faqat bitta imo bor. Natijani tekshiring.").wait_for()
    page.locator("section[aria-labelledby=recognition-heading]").get_by_text("Fixture 0", exact=True).wait_for()
    mode.select_option("all")
    page.wait_for_function("testTracks.length && testTracks.every(t=>t.readyState==='ended')")
    button("Kamerani yoqish").click()
    text("⚠ Noaniq moslik").wait_for()
    mode.select_option("uzsl")
    page.wait_for_function("testTracks.every(t=>t.readyState==='ended')")
    assert not page.locator("#recognition-heading").count()
    assert not errors and not network, (errors, network)
    print(width, "UzSL only, cross-language tie, switching modes, camera cleanup and traffic checks passed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:4173/SIGNAL/")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    if args.report:
        args.report.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True,
                                            args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        for width in (375, 1280):
            page = browser.new_page(viewport={"width": width, "height": 812})
            check(page, args.url, width, args.report)
            page.close()
        browser.close()
