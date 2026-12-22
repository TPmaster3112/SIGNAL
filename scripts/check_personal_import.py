"""Exercise private backups, collisions and legacy JSON with a disposable Chromium profile."""
import argparse
import json
import shutil
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


def fixture(name, width):
    # Deliberately shared identifiers. Coordinates are numeric placeholders only.
    frame = [[i / width, .1, .2] for i in range(width)]
    item = dict(id="example", signId="sign", timestamp=2, duration=1, landmarks=[frame] * 10)
    return dict(signs=[dict(id="sign", label=name, meaning="Example", category="general",
                            languageCode="personal", samples=[item], sampleCount=1, createdAt=1, updatedAt=2)])


def check(page, url, folder):
    errors, network = [], []
    page.set_default_timeout(12000)
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("websocket", lambda socket: network.append("ws"))
    page.on("request", lambda r: network.append(r.method) if r.method != "GET" or
            urlsplit(r.url)[:2] != urlsplit(url)[:2] else None)
    page.add_init_script("navigator.mediaDevices.getUserMedia=async () => {window.opened=true;throw Error('test')}")
    page.goto(url + "#/settings")
    button = lambda name: page.get_by_role("button", name=name, exact=True)

    def upload(label, body):
        page.get_by_label(label, exact=True).set_input_files(
            dict(name="fixture.json", mimeType="application/json", buffer=json.dumps(body).encode()))

    def download(name):
        with page.expect_download() as event:
            button(name).click()
        target = folder / "output.json"
        event.value.save_as(target)
        return json.loads(target.read_text())

    def expect_count(n):
        page.wait_for_function("""n => {
          const data = JSON.parse(localStorage.getItem('signal-signs-storage'));
          return data && data.state.signs.length === n && data.state.signs.every(s=>s.sampleCount===1);
        }""", arg=n)

    upload("Import backup file", fixture("Original", 21))
    expect_count(1)
    upload("Import backup file", fixture("Two hands", 42))
    expect_count(2)
    page.on("dialog", lambda d: d.accept("test") if d.type == "prompt" else d.accept())
    package = download("Imolarni Paket Qilib Yuklab Olish")
    assert package["metadata"]["license"] == "NOASSERTION" and "licenseUrl" not in package["metadata"]
    assert all(s["languageCode"] == "personal" for s in package["signs"])
    upload("Import community signs file", package)
    button("Qo'shish").click()
    expect_count(4)
    page.reload()
    button("Imolarni Paket Qilib Yuklab Olish").wait_for()
    expect_count(4)
    backup = download("Export All Data")
    rows = backup["signs"]
    assert len(rows) == len({s["id"] for s in rows}) == len({s["samples"][0]["id"] for s in rows}) == 4
    assert sorted(len(s["samples"][0]["landmarks"][0]) for s in rows) == [21, 21, 42, 42]
    for s in rows:
        assert len(s["samples"]) == 1 and s["samples"][0]["signId"] == s["id"]
        if s["id"] == "sign":
            assert s["label"] == "Original" and s["samples"][0]["id"] == "example"
    assert not page.evaluate("window.opened") and not network and not errors, (network, errors)
    print("Legacy backup, two-hand collision, consent notice, unlicensed export and reimport passed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:4173/SIGNAL/")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), headless=True,
                                            args=["--use-fake-device-for-media-stream"])
        check(browser.new_page(), args.url, Path(folder))
        browser.close()
