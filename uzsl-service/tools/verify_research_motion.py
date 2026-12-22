"""Check the browser's full raw-to-top-three path against an independent NumPy/Torch reference.

Adapted from Sayfullo Bo'rixonzoda (MIT, 2026). See public/licenses/uzsl-research-mit.txt.
Technical synthetic probes only. No identity, consent or model evaluation records are created.
"""
import argparse
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from training.evaluate_research import LABELS, local_model
from .export_research import verified_model

EYES = [33, 133, 159, 145, 362, 263, 386, 374, 70, 105, 107, 300, 334, 336]


def reference(raw):
    pose = raw[:, 1404:1536].reshape(-1, 33, 4)
    center = (pose[:, 11, :2] + pose[:, 12, :2]) / 2
    center[~pose.any(axis=(1, 2))] = .5
    span = np.linalg.norm(pose[:, 11, :2] - pose[:, 12, :2], axis=1)
    span[span <= .05] = 1

    def normalize(block):
        out = block.copy()
        out[~block.any(axis=(1, 2))] = np.nan
        out[:, :, :2] -= center[:, None, :]
        out[:, :, :3] /= span[:, None, None]
        return out.reshape(len(raw), -1)

    frames = np.concatenate((
        normalize(pose),
        normalize(raw[:, 1599:].reshape(-1, 21, 3)),
        normalize(raw[:, 1536:1599].reshape(-1, 21, 3)),
        normalize(raw[:, :1404].reshape(-1, 468, 3)[:, EYES, :]),
    ), axis=1)
    ticks = np.arange(len(frames))
    for column in frames.T:
        valid = np.isfinite(column)
        if valid.any():
            column[~valid] = np.interp(ticks[~valid], ticks[valid], column[valid])
        else:
            column.fill(0)
    values = torch.from_numpy(frames.T[None])
    sampled = F.interpolate(values, size=60, mode="linear", align_corners=True).transpose(1, 2)
    delta = torch.diff(sampled, dim=1, prepend=sampled[:, :1])
    return torch.cat((sampled, 3 * delta), dim=-1)


def probe(seed, length):
    raw = np.random.default_rng(seed).random((length, 1662), dtype=np.float32)
    raw[:, 1448:1450] = [.375, .5]
    raw[:, 1452:1454] = [.625, .5]
    if seed % 2 == 0:
        raw[:, 1536:1599] = 0
    else:
        raw[:3, 1599:] = 0
        raw[4:7, 1599:] = 0
        raw[-1:, 1599:] = 0
    if seed % 3 == 0:
        raw[::5, 1404:1536] = 0
        raw[:, :1404] = 0
    return raw


def verify(path):
    model, labels = verified_model(path.read_bytes())
    assert labels == LABELS
    lengths = (8, 9, 13, 24, 32, 55, 60, 90, 139, 300)
    with local_model(path) as predict, torch.inference_mode():
        for index, length in enumerate(lengths):
            raw = probe(index, length)
            scores = model(reference(raw))
            expected = scores.argsort(descending=True, stable=True)[0, :3].tolist()
            actual = predict([{"landmarks": frame.tolist()} for frame in raw])
            assert actual == expected, f"Prediction mismatch for synthetic probe {index}"
        raw[:, 1404:1536] = 0
        assert predict([{"landmarks": frame.tolist()} for frame in raw]) is None
        raw[:, 1404] = .5
        assert predict([{"landmarks": frame.tolist()} for frame in raw]) is None
    print(f"{len(lengths)} synthetic raw-to-top-three probes matched PyTorch. Missing pose and collapsed shoulders rejected.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoint", type=Path)
    verify(parser.parse_args().checkpoint)
