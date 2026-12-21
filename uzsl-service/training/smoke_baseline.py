"""Explicit local smoke check with the pinned weights. No signer data or quality metrics."""
import os
from unittest.mock import patch

import numpy as np
import torch
from fastapi.testclient import TestClient

from backend import main
from training.verify_production_baseline import verify_baseline


def run():
    errors = verify_baseline(main.ROOT.parent)
    if errors:
        raise RuntimeError("; ".join(errors))
    assert main.WEIGHTS.stat().st_size == 7_074_663
    with patch.dict(os.environ, SIGNAL_MODEL_DIR=""), TestClient(main.app) as client:
        health = client.get("/api/health").json()
        assert health["ready"] and health["classes"] == 50 and health["sequenceFrames"] == 32
        assert client.get("/api/ready").status_code == 200
        vectors = np.random.default_rng(1729).random((32, 1662)).round(6)
        with torch.inference_mode():
            features = main.preprocess(torch.tensor(vectors, dtype=torch.float32, device=main.device))
            assert features.shape == (32, 708)
            mask = torch.ones(1, 32, dtype=torch.bool, device=main.device)
            logits = main.model(features[None], mask)
            assert logits.shape == (1, 50) and torch.isfinite(logits).all()
        with client.websocket_connect("/ws/infer") as socket:
            for index, frame in enumerate(vectors):
                socket.send_json({"landmarks": frame.tolist(), "hasBothHands": True})
                assert socket.receive_json()["bufferSize"] == index + 1
            result = socket.receive_json()
            assert result["prediction"] == main.DEFAULT_SIGNS[logits.argmax().item()]
            assert 0 <= result["confidence"] <= 1
            for _ in range(6):
                socket.send_json({"landmarks": [0] * 1662, "hasBothHands": False})
                result = socket.receive_json()
            assert result["bufferSize"] == 0 and not result["handsVisible"]
    print("Baseline HTTP + WebSocket smoke passed with synthetic input (no accuracy measurement).")


if __name__ == "__main__":
    run()
