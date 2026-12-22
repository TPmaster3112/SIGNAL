"""Optional Chromium check for a Pages-configured preview. No camera or live backend access.
Run with an isolated Playwright environment and a local Vite preview. Real, pinned weights
are fetched by the app from the upstream publishers or supplied with --weights.
"""
import argparse
import json
import re
import shutil
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
BASE_IDS = json.loads((ROOT / "src/data/uzslBaseline.json").read_text())["labels"]

# Deterministic placeholders test data transport only. No gesture, identity or accuracy evidence.
TRACKER = """
window.Holistic = class {
  setOptions() {}
  onResults(cb) {this.notify = cb;}
  async send({image}) {
    const hand = Array.from({length:21}, (_,i) => ({x:.2+i/60, y:.4+i/80, z:.1}));
    const pose = Array.from({length:33}, (_,i) => ({x:.25+i/70, y:.5, z:0, visibility:1}));
    pose[11].x = .4;
    pose[12].x = window.testCollapsedShoulders ? .4 : .6;
    const face = window.testFace ? Array.from({length:468}, () => ({x:.51, y:.3, z:0})) : undefined;
    this.notify({image, leftHandLandmarks:hand, rightHandLandmarks:window.testOneHand ? undefined : hand,
      poseLandmarks:pose, faceLandmarks:face});
  }
};
"""
MEDIA = """
const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
window.testTracks = [];
navigator.mediaDevices.getUserMedia = async (constraints) => {
  const stream = await acquire(constraints);
  window.testTracks.push(...stream.getTracks());
  return stream;
};
"""


def example_export():
    # This synthetic, in-memory example exercises inference only. It is never sent to training.
    frames = []
    for i in range(12):
        landmarks = [(n % 19 + i + 1) / 100 for n in range(1662)]
        landmarks[1448], landmarks[1452] = .4, .6
        frames.append(dict(timestampMs=i * 100, handCount=2, landmarks=landmarks))
    record = dict(id="synthetic-test", createdAt="2026-12-10T00:00:00Z", participantId="test-only",
                  sessionId="test-only", consentConfirmed=True, synthetic=True, language="uzsl",
                  source="SIGNAL browser landmark recorder", boundaryMethod="human-marked",
                  nominalSampleRateHz=10, frames=frames, segments=[
                      dict(startFrame=0, endFrame=len(frames), kind="sign", gloss="test_only")])
    data = dict(schema="signal.uzsl.landmarks", schemaVersion=1, synthetic=True,
                vectorSize=1662, exportedAt=record["createdAt"], utterances=[record])
    return dict(name="synthetic.json", mimeType="application/json", buffer=json.dumps(data).encode())


def check(args):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=shutil.which("chromium"), headless=True,
            args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        page = browser.new_page(viewport={"width": 1200, "height": 890})
        failures, requests, connections, packets = [], [], [], []
        page.on("pageerror", lambda error: failures.append(str(error)))
        page.on("request", lambda req: requests.append((req.method, req.url)))
        page.add_init_script(MEDIA)
        page.route("**/holistic.js", lambda route: route.fulfill(content_type="application/javascript", body=TRACKER))
        page.route("**/api/health", lambda route: route.fulfill(json={"ready": True}))
        if args.research:
            page.route("**/sign_model.pth", lambda route: route.fulfill(
                path=args.research, headers={"Access-Control-Allow-Origin": "*"}))
        if args.weights:
            page.route("**/best_model.pth", lambda route: route.fulfill(
                path=args.weights, headers={"Access-Control-Allow-Origin": "*"}))

        def model(ws):
            connections.append(ws.url)
            count = 0

            def frame(packet):
                nonlocal count
                count += 1
                packets.append(json.loads(packet))
                message = {"handsVisible": True, "bufferSize": min(count, 32),
                           "prediction": None, "confidence": None}
                # First session exercises the new protocol, second exercises legacy baseline.
                if len(connections) == 1 and count == 1:
                    message["modelInfo"] = {
                        "language": "uzsl", "sequenceFrames": 32, "classes": 51,
                        "modelVersion": "expanded", "classIds": BASE_IDS + ["test_only"],
                    }
                ws.send(json.dumps(message))

            ws.on_message(frame)

        page.route_web_socket(re.compile(".*"), model)
        page.goto(args.url + "#/talk", wait_until="domcontentloaded")
        button = lambda name: page.get_by_role("button", name=name, exact=True)
        start = button("Qurilmada tanish")
        start.wait_for()
        if args.report:
            page.screenshot(path=str(args.report / "talk.png"))
        assert not connections and not page.evaluate("window.testTracks.length")
        assert not [url for _,url in requests if url.endswith(".pth") or "/api/health" in url]
        start.click()
        page.get_by_text("Model qurilmada ishlayapti.", exact=False).wait_for()
        page.get_by_text("1 ta ishora", exact=True).wait_for()
        assert not connections and not [item for item in requests if item[0] == "POST"]
        print("Browser baseline produced a stable candidate without server traffic.")
        button("To‘xtatish").click()
        page.wait_for_function("testTracks.length && testTracks.every(t => t.readyState === 'ended')")
        button("Serverga yuborishga roziman").click()
        page.get_by_text("UzSL serveri tayyor", exact=True).wait_for()
        page.wait_for_function("testTracks.length >= 2 && testTracks.some(t => t.readyState === 'live')")
        page.wait_for_function("document.body.innerText.includes('2 ta qo‘l')")
        page.get_by_text("UzSL · 51 ta alohida ishora", exact=True).wait_for()
        page.get_by_text("Taniladigan 51 ishorani ko‘rish", exact=True).click()
        page.get_by_text("Test only", exact=True).wait_for()
        button("Uzatishni to‘xtatish").click()
        page.get_by_text("UzSL · 50 ta alohida ishora", exact=True).wait_for()
        assert not page.get_by_text("Test only", exact=True).count()
        page.wait_for_function("testTracks.every(t => t.readyState === 'ended')")
        sent = len(packets)
        assert len(connections) == 1 and connections[0].startswith('wss://') and sent > 0
        for row in packets:
            assert set(row) == {"landmarks", "hasBothHands"} and len(row["landmarks"]) == 1662
        print("Mock WebSocket received only landmarks after permission.")
        start.wait_for()
        page.set_viewport_size({"width":375, "height":812})
        if args.report:
            page.screenshot(path=str(args.report / "mobile-talk.png"))
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.locator("input[accept='.pth']").set_input_files(
            {"name":"wrong.pth", "mimeType":"application/octet-stream", "buffer":b"bad"})
        page.get_by_text("Неверный размер",exact=False).wait_for()
        assert len(connections) == 1 and len(packets) == sent
        assert page.evaluate("testTracks.every(t => t.readyState === 'ended')")
        button("To‘xtatish").click()
        button("Serverga yuborishga roziman").click()
        page.get_by_text("UzSL serveri tayyor", exact=True).wait_for()
        page.get_by_label("Imo tilini tanlang").select_option("all")
        page.get_by_label("Imo tilini tanlang").select_option("uzsl")
        start.wait_for()
        assert len(connections) == 2
        page.get_by_role("link", name=re.compile("Tajriba")).first.click()
        button("Загрузить модель").wait_for()
        assert len(connections) == 2 and not failures, failures
        print("Mobile controls, failure isolation, language switch and lazy research route passed.")
        if args.research:
            button("Начать серию · Rahmat").click()
            page.get_by_text("Серия · 0 из 21", exact=True).wait_for()
            button("Без самопроверки").click()
            page.get_by_text("Поиск по меткам и самопроверка", exact=True).click()
            search = page.get_by_label("Поиск по меткам", exact=True)
            search.fill("Раҳмат")
            button("Проверить слово Rahmat").click()
            selected = page.get_by_text("Проверяем · Rahmat", exact=True)
            selected.wait_for()
            if args.report:
                page.screenshot(path=str(args.report / "practice-mobile.png"), full_page=True)
            assert not [url for _, url in requests if url.endswith("sign_model.pth")]
            button("Загрузить модель").click()
            page.evaluate("window.testCollapsedShoulders = true")
            button("Включить камеру").click()
            page.get_by_text("Повернитесь к камере", exact=False).wait_for()
            assert button("Начать").is_disabled()
            button("По таймеру").click()
            page.get_by_text("Не удалось определить расстояние", exact=False).wait_for()
            page.get_by_text(re.compile("С плечами 0 из [1-9]")).wait_for()
            page.get_by_text(re.compile("Сравнений 0 .*Без результата 1")).wait_for()
            assert not page.locator("main button[aria-pressed]").count()
            assert page.evaluate("testTracks.every(t => t.readyState === 'ended')")
            page.evaluate("window.testCollapsedShoulders = false")
            button("Включить камеру").click()
            button("Начать").click()
            page.evaluate("window.dispatchEvent(new Event('pagehide'))")
            page.get_by_text("Камера выключена при уходе со страницы.", exact=True).wait_for()
            assert page.evaluate("testTracks.every(t => t.readyState === 'ended')")
            assert not page.locator("main button[aria-pressed]").count()
            button("Включить камеру").click()
            page.get_by_text("Руки и плечи отслеживаются.", exact=True).wait_for()
            selected.click()
            assert search.is_disabled() and button("Без самопроверки").is_disabled()
            selected.click()
            button("По таймеру").click()
            page.get_by_role("timer").wait_for()
            button("Выключить камеру").click()
            assert not page.locator("video").count()
            page.get_by_text(re.compile("Сравнений 0 .*Без результата 1")).wait_for()
            assert not page.get_by_text("Качество записи", exact=False).count()
            page.wait_for_function("testTracks.every(t => t.readyState === 'ended')")
            button("Включить камеру").click()
            button("По таймеру").click()
            page.get_by_text("Показывайте ·", exact=False).wait_for()
            page.locator("main button[aria-pressed]").first.wait_for()
            assert page.locator("main button[aria-pressed]").count() == 3
            assert not page.locator("video").count() and len(connections) == 2
            assert page.evaluate("testTracks.every(t => t.readyState === 'ended')")
            button("Ничего не подходит").click()
            page.get_by_text("Варианты отклонены.", exact=True).wait_for()
            score = page.get_by_text(re.compile("^Сравнений 1"))
            score.wait_for()
            before = score.inner_text()
            if args.report:
                page.screenshot(path=str(args.report / "practice-counts.png"), full_page=True)
            prior = len(requests)
            for _ in range(2):
                page.locator('main input[accept=".json"]').set_input_files(example_export())
                page.locator('main button[aria-pressed]').first.wait_for()
                assert score.inner_text() == before
                button("Ничего не подходит").click()
            assert not requests[prior:], requests[prior:]
            page.get_by_text("По словам и сброс счёта").click()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.get_by_text("Серия · 1 из 21", exact=True).wait_for()
            button("Далее · Ona").click()
            page.get_by_text("Проверяем · Ona", exact=True).wait_for()
            retry = page.get_by_role("button", name=re.compile("^Повторить Rahmat, первым было "))
            retry.click()
            selected.wait_for()
            button("Сбросить счёт").click()
            page.get_by_text("Серия · 0 из 21", exact=True).wait_for()
            assert not retry.count()
            assert not score.count()
            button("Без самопроверки").click()
            assert not selected.count() and len(connections) == 2 and not failures, failures
            print("Research timer, cancellation, local preselection, counters, file exclusion and cleanup passed.")
        page.evaluate("window.testOneHand=true")
        page.goto(args.url + "#/learn")
        page.get_by_role("button", name=re.compile("Bahor")).first.click()
        page.get_by_role("link", name="Проверить этот жест", exact=True).click()
        lesson = page.get_by_role("combobox", name="Слово для самопроверки")
        assert lesson.input_value() == "1"
        before = len(requests)
        button("Загрузить модель · 7,1 МБ").click()
        button("Включить камеру").click()
        page.get_by_text("Покажите лицо и руки в кадре.", exact=True).wait_for()
        assert lesson.is_disabled() and button("Проверить по таймеру").is_disabled()
        page.evaluate("window.testFace=true")
        button("Проверить по таймеру").click()
        page.get_by_role("timer").wait_for()
        button("Отменить").click()
        assert not page.locator("main ol li").count()
        for i in range(2):
            button("Включить камеру").click()
            button("Проверить по таймеру").click()
            if i:
                button("Завершить").click()
            choices = page.locator("main ol li")
            choices.nth(2).wait_for()
            assert choices.count() == 3 and lesson.is_enabled()
            assert page.evaluate("testTracks.every(t => t.readyState === 'ended')")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            if not i:
                initial = choices.all_inner_texts()
                page.get_by_text(re.compile("^Bahor · ")).wait_for()
                if args.report:
                    page.screenshot(path=str(args.report / "clip-mobile.png"), full_page=True)
                lesson.select_option("49")
                assert not choices.count()
            else:
                assert initial == choices.all_inner_texts()  # Identical constant synthetic geometry.
                button("Отклонить варианты").click()
                assert not choices.count()
        assert not failures and len(connections) == 2, failures
        assert not any(method != 'GET' or url.endswith("sign_model.pth") for method, url in requests[before:])
        print("One-hand clip, face prompt, cancellation, time sampling, target isolation and cleanup passed.")
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:4173/SIGNAL/")
    parser.add_argument("--weights", type=Path)
    parser.add_argument("--research", type=Path, help="Verified research sign_model.pth path")
    parser.add_argument("--report", type=Path)
    check(parser.parse_args())
