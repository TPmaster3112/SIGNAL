"""Check the committed weight-free graph against the pinned external PyTorch checkpoint."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
if __package__:
    from .external_graph import inspect_graph
else:
    from external_graph import inspect_graph
import torch

if __package__:
    from .export_research import ROOT, URL, DIGEST, SIZE, verified_model
else:
    from export_research import ROOT, URL, DIGEST, SIZE, verified_model


def verify(checkpoint):
    raw = checkpoint.read_bytes()
    model, names = verified_model(raw)
    spec = json.loads((ROOT / 'src/data/uzslResearch.json').read_text(encoding='utf-8'))
    graph = (ROOT / 'public/research/uzsl.graph').read_bytes()
    assert spec == dict(url=URL, sha256=DIGEST, bytes=SIZE, labels=names,
                        graphSha256=hashlib.sha256(graph).hexdigest())
    runtime = inspect_graph(graph, raw, "sign_model.pth")
    errors = []
    with torch.inference_mode():
        for seed in range(5):
            features = np.random.default_rng(seed).normal(size=(1, 60, 600)).astype(np.float32)
            expected = model(torch.from_numpy(features)).numpy()
            out = runtime.run(None, {"motion": features})[0]
            assert expected.shape == out.shape == (1, 1456)
            np.testing.assert_allclose(expected, out, rtol=1e-5, atol=1e-4)
            errors.append(float(abs(expected-out).max()))
    print(f"Checked all 1456 outputs, max absolute difference {max(errors):.6g} (synthetic parity only).")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoint", type=Path)
    verify(parser.parse_args().checkpoint)
