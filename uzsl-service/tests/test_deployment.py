"""Exercise the post-deploy checks without making network requests."""
import hashlib
import json
import os
import sys
from pathlib import Path
from unittest.mock import patch

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import check_deployment as check  # noqa: E402


def test_pages_verifies_build_and_both_graphs():
    files = {
        "": b"built",
        "models/baseline.graph": (check.DATA.parents[1] / "public/models/baseline.graph").read_bytes(),
        "research/uzsl.graph": (check.DATA.parents[1] / "public/research/uzsl.graph").read_bytes(),
    }
    index = hashlib.sha256(files[""]).hexdigest()

    def read(url, limit):
        assert url.startswith(check.PAGES) and url.endswith("?release=" + index)
        return files[url[len(check.PAGES):].split("?")[0]]

    with patch.object(check, "read", read):
        assert check.verify_pages(index) == "verified"
        for file in files:
            with patch.dict(files, {file: b"stale"}), pytest.raises(ValueError):
                check.verify_pages(index)


def test_render_checks_both_current_and_old_servers():
    health = {"language": "uzsl", "classes": 50, "ready": True, "sequenceFrames": 32,
              "cameraFramesLeaveBrowser": False}
    with patch.dict(os.environ, {"GITHUB_SHA": "a" * 40}), patch.object(check, "read") as get:
        def report(**changes):
            get.return_value = json.dumps({**health, **changes})
            return check.verify_health()
        assert report() == "legacy"
        get.assert_called_with(check.RENDER + "health", 512_000, origin=True)
        health.update(classIds=check.BASE["labels"], modelVersion="baseline-50")
        assert report() == "compatible"
        assert report(sourceRevision="b" * 40) == "different-revision"
        assert report(sourceRevision="a" * 40) == "current"
        assert report(modelVersion="expanded", classes=51,
                      classIds=health["classIds"] + ["test_only"]) == "compatible"
        for change in (dict(language="wrong"), dict(ready=False), dict(classes=51), dict(sequenceFrames=60),
                       dict(cameraFramesLeaveBrowser=True), dict(classIds=health["classIds"][::-1]),
                       dict(modelVersion="expanded", classes=51, classIds=health["classIds"] + ["bahor"])):
            with pytest.raises(ValueError):
                report(**change)
        get.return_value = json.dumps({"classes": 50, "ready": True, "modelVersion": "baseline-50"})
        assert check.verify_ready() == "ready"
        get.assert_called_with(check.RENDER + "ready", 4096, origin=True)
        get.return_value = json.dumps({"ready": False})
        with pytest.raises(ValueError):
            check.verify_ready()


def test_probe_does_not_retry_forbidden_responses_or_publish_response_details(capsys):
    with patch.object(check.time, "sleep") as wait:
        with patch.object(check, "read", side_effect=check.HTTPError("", 403, "secret", {}, None)):
            assert check.check("health", check.verify_health) == "http-403"
        wait.assert_not_called()
        with patch.object(check, "read", side_effect=TimeoutError("secret")):
            assert check.check("health", check.verify_health) == "failed"
        assert wait.call_count == 2
        assert "secret" not in capsys.readouterr().out


def test_websocket_smoke_checks_every_ack_prediction_and_reset():
    from check_inference import exchange

    class Fake:
        def __init__(self, invalid):
            self.invalid = invalid
            self.received = 0
            self.sent = 0

        def send(self, data):
            self.sent += 1
            packet = json.loads(data)
            assert packet["hasBothHands"] == (self.sent <= 32)
            assert len(packet["landmarks"]) == 1662

        def recv(self, timeout):
            self.received += 1
            i = self.received
            body = {"handsVisible": i < 39, "bufferSize": min(i, 32) if i < 39 else 0,
                    "prediction": None, "confidence": None}
            if i == 1:
                body["modelInfo"] = {"language": "uzsl", "classIds": check.BASE["labels"],
                                     "classes": 50, "sequenceFrames": 32}
            if i == 33:
                body.update(prediction="bahor", confidence=.5)
            if i == self.invalid:
                body.update(bufferSize=-1)
            return json.dumps(body)

    ok = Fake(0)
    exchange(ok, lambda _: None)
    assert ok.sent == 38 and ok.received == 39
    for bad in (1, 31, 32, 33, 38, 39):
        with pytest.raises(ValueError):
            exchange(Fake(bad), lambda _: None)
