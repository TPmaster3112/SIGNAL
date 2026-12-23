"""Check lazy public routes in a local Pages build, including initial privacy boundaries."""
import argparse
import shutil
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROUTES = {
    "tracking-lab": "Проверка камеры", "settings": "SETTINGS", "quick-phrases": "TEZKOR IBORALAR",
    "practice": "Esda saqlang", "emergency": "EMERGENCY", "sign-languages": "Imo tillari",
    "uzsl-clip": "Проверка целого жеста", "my-signs": "Мои жесты", "": "GAPLAR", "talk": "MULOQOT", "learn": "Изучение", "uzsl-research": "Один жест",
    "uzsl-data": "Сбор последовательностей", "model-lab": "Model Lab",
    "collection-tasks": "topshiriqlari", "expansion": "Kengaytirish", "dictionary": "Lug‘at",
}


def check(args):
    origin = urlsplit(args.url)[:2]
    if args.report:
        args.report.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
        for width in (320, 375, 768, 1280):
            page = browser.new_page(viewport={"width": width, "height": 815})
            page.set_default_timeout(15000)
            errors, outbound = [], []
            page.add_init_script("""navigator.mediaDevices.getUserMedia=async () => {
                window.unexpectedCamera=true;
                throw new Error('No real camera in route smoke check');
            }""")
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("websocket", lambda ws: outbound.append(ws.url))
            page.on("request", lambda req: outbound.append(req.url) if req.method != "GET"
                    or urlsplit(req.url)[:2] != origin or urlsplit(req.url).path.endswith((".pth", ".wasm")) or "/api/health" in req.url else None)
            for name, heading in ROUTES.items():
                page.goto(args.url + "#/" + name, wait_until="domcontentloaded")
                target = page.locator("h1, h2").filter(has_text=heading).first
                target.wait_for()
                page.evaluate("document.fonts.ready")
                if name == "uzsl-data":
                    page.locator("summary").filter(has_text="План повторений").click()
                if width == 768 and name == "talk":
                    page.get_by_role("button", name="Menyuni ochish").click()
                    page.locator("#mobile-menu").wait_for()
                    page.get_by_role("button", name="Menyuni yopish").click()
                assert page.evaluate("Array.from(document.fonts).every(font => font.status !== 'error')")
                assert not page.evaluate("window.unexpectedCamera"), name
                overflow = page.evaluate("""Math.max(...['html', 'body', '#root', 'main'].map(sel => {
                  const el = document.querySelector(sel);
                  return el ? Math.max(Math.abs(el.scrollLeft), el.scrollWidth-el.clientWidth) : 0;
                }))""")
                print(width, name or "home", target.inner_text().splitlines()[0][:42], "overflow:", overflow)
                if args.report:
                    page.screenshot(path=str(args.report / f"route-{width}-{name or 'home'}.png"))
                assert not overflow and not errors and not outbound, (name, width, overflow, errors, outbound)
            page.close()
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:4173/SIGNAL/")
    parser.add_argument("--report", type=Path)
    check(parser.parse_args())
