"""Synthetic inputs only. Check the isolated clip wire format, not recognition quality."""
import asyncio
import json
from pathlib import Path

import numpy as np
import pytest
import torch
from fastapi.testclient import TestClient
from starlette.requests import Request

from backend import clip, main as api
from backend.config import DEFAULT_SIGNS
from backend.preprocess import Preprocess
from training.data import extract_examples

ORIGIN = "https://tpmaster3112.github.io"
KEY = "f" * 64
HEADERS = {"Origin": ORIGIN, "Content-Type": "application/octet-stream", "X-Signal-Model": KEY}


def example(count=12, one_hand=True):
    rng = np.random.default_rng(count)
    values = rng.random((count, 1662), dtype=np.float32)
    if one_hand:
        values[:, 1536:1599] = 0
    rows = np.zeros(count, dtype=clip.FRAME)
    rows["time"] = np.arange(count) * 100 + np.arange(count) // 5
    rows["values"] = values[:, clip.XY_COLUMNS]
    return values, rows


def test_layout_is_pinned_in_the_client_and_excludes_depth_and_pose():
    layout = Path(__file__).resolve().parents[2] / "src/data/uzslClipLayout.json"
    assert json.loads(layout.read_text()) == {
        "format": clip.FORMAT, "layoutSha256": clip.LAYOUT_SHA, "xOffsets": list(clip.X_OFFSETS),
    }
    assert clip.FRAME.itemsize == 948 and clip.MAX_BYTES == 28440
    assert all(x % 3 == 0 and (0 <= x < 1404 or 1536 <= x <= 1659) for x in clip.X_OFFSETS)


@pytest.mark.parametrize("count,one_hand", [(8, True), (9, False), (16, True), (29, False), (30, True)])
def test_reduced_clip_preserves_all_model_channels(count, one_hand):
    values, rows = example(count, one_hand)
    records = [{"frames": [{"timestampMs": int(t), "landmarks": row} for t, row in zip(rows["time"], values)],
                "participantId": "synthetic", "segments": [{"gloss": "test", "kind": "sign",
                                                            "startFrame": 0, "endFrame": count}]}]
    full, _, _ = extract_examples(records, ["test"])
    reduced = clip.decode_clip(rows.tobytes())
    transform = Preprocess().eval()
    np.testing.assert_array_equal(full[0][:, clip.XY_COLUMNS], reduced[:, clip.XY_COLUMNS])
    assert torch.equal(transform(torch.from_numpy(full[0])), transform(torch.from_numpy(reduced)))


@pytest.fixture
def client(monkeypatch):
    def fake_model(inputs, mask):
        assert inputs.shape == (1, 32, 708) and mask.shape == (1, 32)
        scores = torch.zeros((1, len(api.active_signs)))
        scores[0, -1], scores[0, 4], scores[0, 2] = 3, 2, 2
        return scores

    monkeypatch.setattr(api, "active_clip_key", KEY)
    monkeypatch.setattr(api, "model", fake_model)
    monkeypatch.setattr(api, "device", torch.device("cpu"))
    monkeypatch.setattr(api, "preprocess", Preprocess().eval())
    monkeypatch.setattr(api, "inference_semaphore", asyncio.Semaphore(1))
    monkeypatch.setattr(api, "active_connections", 0)
    # No lifespan: never fetch external weights or manufacture a serving release.
    with_no_startup = TestClient(api.app)
    yield with_no_startup
    with_no_startup.close()
    assert api.active_connections == 0


@pytest.mark.parametrize("expanded", [False, True])
def test_handshake_and_ranked_classes_no_private_echo(client, monkeypatch, expanded):
    if expanded:
        monkeypatch.setattr(api, "active_signs", DEFAULT_SIGNS + ["fixture"])
        monkeypatch.setattr(api, "active_model_version", "expanded")
    info = client.get("/api/clip", headers={"Origin": ORIGIN})
    assert info.status_code == 200 and info.headers["cache-control"] == "no-store"
    assert info.json()["classIds"] == api.active_signs
    assert info.json()["modelKey"] == KEY and info.json()["layoutSha256"] == clip.LAYOUT_SHA
    preflight = client.options("/api/clip", headers={
        "Origin": ORIGIN, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,x-signal-model",
    })
    assert preflight.status_code == 200 and preflight.headers["access-control-allow-origin"] == ORIGIN
    response = client.post("/api/clip", content=example()[1].tobytes(), headers=HEADERS)
    assert response.headers["access-control-allow-origin"] == ORIGIN
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {"modelKey": KEY, "indices": [len(api.active_signs) - 1, 2, 4]}


def test_unavailable_wrong_origin_mismatched_model_and_body_limits(client, monkeypatch):
    valid = example()[1].tobytes()
    for changes, status in [
        ({"Origin": "https://invalid.example"}, 403),
        ({"Content-Type": "application/json"}, 415),
        ({"Content-Encoding": "gzip"}, 415),
        ({"X-Signal-Model": "b" * 64}, 409),
    ]:
        response = client.post("/api/clip", headers={**HEADERS, **changes}, content=valid)
        assert response.status_code == status and response.headers["cache-control"] == "no-store"
    for body, status in [(valid[:-1], 422), (example(7)[1].tobytes(), 422), (example(31)[1].tobytes(), 413),
                         (iter([valid, valid, valid]), 413)]:
        assert client.post("/api/clip", headers=HEADERS, content=body).status_code == status
    with monkeypatch.context() as patch:
        patch.setattr(api, "active_connections", api.MAX_CONNECTIONS)
        assert client.post("/api/clip", headers=HEADERS, content=valid).status_code == 429
    monkeypatch.setattr(api, "model", None)
    assert client.get("/api/clip").status_code == 503
    assert client.post("/api/clip", headers=HEADERS, content=valid).status_code == 503


def test_server_rechecks_time_quality_and_nonfinite_data(client, monkeypatch):
    def send(rows, expected=422):
        result = client.post("/api/clip", headers=HEADERS, content=rows.tobytes())
        assert result.status_code == expected
        if expected != 200:
            assert set(result.json()) == {"error"}

    for value in [0, 99, 3001]:
        rows = example()[1]
        rows["time"][1 if value < 100 else -1] = value
        send(rows)
    for value in [np.nan, np.inf, -np.inf]:
        rows = example()[1]
        rows["values"][0, 0] = value
        send(rows)
    rows = example()[1]
    rows["values"][:, np.isin(clip.XY_COLUMNS, [51, 52])] = 0
    send(rows)
    rows = example()[1]
    rows["values"][:3, clip.XY_COLUMNS >= 1536] = 0
    send(rows, 200)
    rows["values"][3, clip.XY_COLUMNS >= 1536] = 0
    send(rows)
    rows = example(8)[1]
    rows["values"][0, clip.XY_COLUMNS >= 1536] = 0
    send(rows)
    monkeypatch.setattr(api, "model", lambda *_: torch.full((1, 50), torch.nan))
    send(example()[1], 503)


def test_disconnected_upload_releases_capacity(client):
    async def receive():
        return {"type": "http.disconnect"}

    request = Request({"type": "http", "headers": [(k.lower().encode(), v.encode()) for k, v in HEADERS.items()]}, receive)
    assert asyncio.run(api.infer_clip(request)).status_code == 400
