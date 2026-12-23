"""Real browser checks of the local Pages build; no real recordings or external services."""
import argparse
import shutil
from playwright.sync_api import sync_playwright

def run(url, width):
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
        context = browser.new_context(viewport={"width":width,"height":850})
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(url, wait_until="load")
        page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=15000)
        page.get_by_role("link", name="Internetsiz matnli muloqot").click()
        page.get_by_role("heading", name="Matn orqali muloqot").wait_for()
        page.get_by_role("button",name="Gapira olmayman", exact=True).click()
        edit = page.get_by_role("textbox",name="Matningiz")
        assert edit.input_value()=="Gapira olmayman"
        page.get_by_role("button",name="Katta qilib ko‘rsatish").click()
        assert page.get_by_role("dialog").is_visible()
        assert page.locator("#large").inner_text()=="Gapira olmayman"
        page.get_by_role("button",name="Yopish").click()
        edit.fill("Salom")
        context.set_offline(True)
        page.reload(wait_until="domcontentloaded")
        page.get_by_role("heading",name="Matn orqali muloqot").wait_for()
        assert edit.input_value()==""
        page.goto(url+"#/talk",wait_until="domcontentloaded")
        page.get_by_role("heading",name="Matn orqali muloqot").wait_for()
        edit.fill("Rahmat")
        page.get_by_role("button",name="Katta qilib ko‘rsatish").click()
        assert page.locator("#large").inner_text()=="Rahmat"
        page.get_by_role("button",name="Yopish").click()
        page.get_by_role("button",name="Tozalash").click()
        assert edit.input_value()==""
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        context.set_offline(False)
        page.get_by_role("link",name="Internet bo‘lsa, ilovaga qaytish").click()
        page.get_by_role("heading",level=1).filter(has_text="GAPLAR").wait_for()
        assert not errors,errors
        browser.close()
        print(f"PASS {width}: offline fallback, prepared and edited phrase, large display, clear, online recovery")

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--url",default="http://127.0.0.1:4173/SIGNAL/")
    args=parser.parse_args()
    for width in (320,375,1280):
        run(args.url,width)
