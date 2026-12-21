"""Cross-check published graph(s) against PyTorch with the project's JS ONNX Runtime."""
import argparse
import hashlib
import io
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import torch

from .browser_baseline import (ROOT, BASELINE_SHA256, GRAPH, WEIGHTS, SIZE, MAX_LEN,
                               SignLanguageModel, Preprocess, probes)


def check(mode, graph, weights, inputs):
    with tempfile.TemporaryDirectory() as scratch:
        path = Path(scratch) / "synthetic.bin"
        with path.open("wb") as output, torch.inference_mode():
            for features, logits in inputs:
                output.write(features.astype("<f4").tobytes())
                output.write(logits.numpy().astype("<f4").tobytes())
        subprocess.run(["node", Path(__file__).with_name("wasm_parity.cjs"), mode, graph,
                        weights, path], check=True)


def verify(research):
    raw = WEIGHTS.read_bytes()
    if len(raw) != SIZE or hashlib.sha256(raw).hexdigest() != BASELINE_SHA256:
        raise ValueError("Invalid baseline checkpoint")
    model = SignLanguageModel().eval()
    model.load_state_dict(torch.load(io.BytesIO(raw), weights_only=True, map_location="cpu"), strict=True)
    preprocess = Preprocess(MAX_LEN).eval()
    mask = torch.ones(1, MAX_LEN, dtype=torch.bool)
    check("baseline", GRAPH, WEIGHTS, ((x, model(preprocess(torch.from_numpy(x))[None], mask)) for x in probes()))
    if research:
        from .export_research import verified_model
        research_model, _ = verified_model(research.read_bytes())
        xs = (np.random.default_rng(seed).normal(size=(1, 60, 600)).astype(np.float32) for seed in range(5))
        check("research", ROOT / "public/research/uzsl.graph", research,
              ((x, research_model(torch.from_numpy(x))) for x in xs))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--research", type=Path)
    verify(parser.parse_args().research)
