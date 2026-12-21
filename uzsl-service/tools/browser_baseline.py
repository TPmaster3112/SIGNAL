"""Verify a local-only browser implementation against the actual PyTorch serving path.

Run from uzsl-service with python -m tools.browser_baseline [--export].
No recordings are used. Never include weights in frontend output.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path

import numpy as np
import onnx
import torch

from backend.config import CHANNELS, DEFAULT_SIGNS, MAX_LEN, MODEL_DIM, NUM_CLASSES
from backend.main import BASELINE_SHA256, WEIGHTS
from backend.model import SignLanguageModel
from backend.preprocess import POINT_LANDMARKS, Preprocess
from .external_graph import externalize, inspect_graph

ROOT = Path(__file__).resolve().parents[2]
SOURCE = "https://raw.githubusercontent.com/akkomron/uzslr-isolated-dynamic/23c8bdcac9fedde497626656d3656e8ff7477208/web_app/best_model.pth"
GRAPH = ROOT / "public/models/baseline.graph"
META = ROOT / "src/data/uzslBaseline.json"
SIZE = 7_074_663


class BrowserBaseline(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, frames):
        # Finite raw inputs only. Replace unsupported nanmean and slice assignments
        # with equivalent finite reductions/concats and use the backend's exact order.
        indices = []
        for point in POINT_LANDMARKS:
            if point < 468:
                offset = point * 3
            elif point < 501:
                offset = 1404 + (point - 468) * 4
            else:
                offset = 1536 + (point - 501) * 3
            indices.extend([offset, offset + 1])
        xy = frames.index_select(1, torch.tensor(indices)).reshape(MAX_LEN, -1, 2)
        # CPU PyTorch 2.5.1 nanmean uses four interleaved partial sums for this
        # strided 32-by-2 reduction. Match its rounding even for near-zero variance.
        points = xy[:, POINT_LANDMARKS.index(17)].reshape(8, 4, 2)
        partials = sum(points.unbind(dim=0))
        center = sum(partials.unbind(dim=0)) / MAX_LEN
        diff = xy - center
        deviation = diff - diff.mean(dim=(0, 1), keepdim=True)
        std = torch.sqrt((deviation * deviation).mean(dim=(0, 1), keepdim=True))
        normalized = (diff / torch.clamp(std, min=1e-6)).reshape(MAX_LEN, -1)
        dx = torch.cat([torch.zeros_like(normalized[:1]), normalized[1:] - normalized[:-1]])
        dx2 = torch.cat([normalized[2:] - normalized[:-2], torch.zeros_like(normalized[:2])])
        x = torch.cat([normalized, dx, dx2], dim=1).unsqueeze(0)
        return self.model(x, torch.ones(1, MAX_LEN, dtype=torch.bool))


def metadata(graph):
    return {"url": SOURCE, "bytes": SIZE, "sha256": BASELINE_SHA256,
            "graphSha256": hashlib.sha256(graph).hexdigest(), "labels": DEFAULT_SIGNS}


def export(model, raw):
    stream = io.BytesIO()
    torch.onnx.export(BrowserBaseline(model).eval(), torch.zeros(MAX_LEN, 1662),
                      stream, opset_version=17, input_names=["landmarks"], output_names=["logits"],
                      do_constant_folding=False)
    network = onnx.load_model_from_string(stream.getvalue())
    onnx.checker.check_model(network)
    return externalize(network, raw, WEIGHTS.name, 160_000)


def probes():
    yield np.zeros((MAX_LEN, 1662), np.float32)
    for seed in range(12):
        x = np.random.default_rng(seed).random((MAX_LEN, 1662), dtype=np.float32)
        if seed == 1:
            x[:10, :1404] = 0
        if seed == 2:
            x[:, 1599:] = 0
        if seed == 3:
            x[:] = x[:1]
        if seed == 4:
            x[:] = x * .0001 + .4
        yield x


def verify(write_graph=False):
    raw = WEIGHTS.read_bytes()
    if len(raw) != SIZE or hashlib.sha256(raw).hexdigest() != BASELINE_SHA256:
        raise ValueError("Invalid baseline checkpoint")
    model = SignLanguageModel(MAX_LEN, CHANNELS, NUM_CLASSES, MODEL_DIM).eval()
    model.load_state_dict(torch.load(io.BytesIO(raw), weights_only=True, map_location="cpu"), strict=True)
    graph = export(model, raw) if write_graph else GRAPH.read_bytes()
    if not write_graph:
        assert metadata(graph) == json.loads(META.read_text(encoding="utf-8"))
    runtime = inspect_graph(graph, raw, WEIGHTS.name, 160_000, optimize=False)
    errors = []
    preprocess = Preprocess(MAX_LEN).eval()
    mask = torch.ones(1, MAX_LEN, dtype=torch.bool)
    with torch.inference_mode():
        for index, frames in enumerate(probes()):
            expected = model(preprocess(torch.from_numpy(frames))[None], mask).numpy()
            out = runtime.run(None, {"landmarks": frames})[0]
            assert out.shape == expected.shape == (1, 50)
            assert out.argmax() == expected.argmax(), f"Different label on probe {index}"
            errors.append(float(abs(out - expected).max()))
            np.testing.assert_allclose(expected, out, atol=1e-4, rtol=1e-5)
    if write_graph:
        GRAPH.parent.mkdir(exist_ok=True, parents=True)
        GRAPH.write_bytes(graph)
        META.write_text(json.dumps(metadata(graph), indent=2, ensure_ascii=False)+"\n", encoding="utf-8")
    print(f"Graph {len(graph)} bytes. {len(errors)} synthetic checks, max logit difference {max(errors):.6g}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export", action="store_true")
    verify(parser.parse_args().export)
