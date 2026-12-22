"""Synthetic clip timing and inference parity. Uses the same capture window as the app."""
import hashlib
import io
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import torch

from training.data import extract_examples
from .browser_baseline import (ROOT, BASELINE_SHA256, GRAPH, WEIGHTS, SIZE, MAX_LEN,
                               SignLanguageModel, Preprocess)
from .verify_wasm import check


def probes(model):
    preprocess = Preprocess(MAX_LEN).eval()
    mask = torch.ones(1, MAX_LEN, dtype=torch.bool)
    lengths = (8, 9, 17, 25, 31, 32, 45, 61, 300)
    with tempfile.TemporaryDirectory() as scratch:
        path = Path(scratch)
        samples = []
        for length in lengths:
            rng = np.random.default_rng(length)
            raw = rng.random((length, 1662), dtype=np.float32)
            if length % 2:
                raw[:, 1536:1599] = 0
            if length >= 16:
                raw[::5, 1536:] = 0
            ticks = np.cumsum(rng.integers(100, 241, length))
            frames = [{"timestampMs": int(t), "landmarks": vec} for t, vec in zip(ticks, raw)]
            samples.append({"frames": frames, "participantId": "synthetic",
                            "segments": [{"kind": "sign", "gloss": "probe", "startFrame": 0, "endFrame": length}]})
            np.column_stack((ticks, raw)).astype("<f4").tofile(path / f"{length}.bin")
        subprocess.run(["node", Path(__file__).with_name("clip_windows.cjs"), path, *map(str, lengths)],
                       cwd=ROOT, check=True)
        expected, _, _ = extract_examples(samples, ["probe"])
        actual = np.fromfile(path / "windows.bin", dtype="<f4").reshape(expected.shape)
        np.testing.assert_array_equal(actual, expected)
        print(f"{len(lengths)} irregular synthetic clips matched training.data.extract_examples exactly.", flush=True)
        for x, reference in zip(actual, expected):
            yield x, model(preprocess(torch.from_numpy(reference))[None], mask)


if __name__ == "__main__":
    raw = WEIGHTS.read_bytes()
    if len(raw) != SIZE or hashlib.sha256(raw).hexdigest() != BASELINE_SHA256:
        raise ValueError("Invalid baseline checkpoint")
    model = SignLanguageModel().eval()
    model.load_state_dict(torch.load(io.BytesIO(raw), weights_only=True, map_location="cpu"), strict=True)
    check("baseline", GRAPH, WEIGHTS, probes(model))
