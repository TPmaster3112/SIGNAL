"""Compare fixed and duration-adaptive sampling on a participant-held-out test set."""

import argparse
from pathlib import Path

import numpy as np
import torch

from backend.config import CHANNELS, MAX_LEN, MODEL_DIM
from backend.model import SignLanguageModel
from backend.preprocess import Preprocess
from .intake import add_evidence_arguments, checked_inputs, save_private
from .evidence import digest, verify_candidate, verify_reference
from .registry_validators import BASELINE_CHECKPOINT_SHA256
from .train import metrics_for


def resample(sequence, timestamps, length):
    positions = np.linspace(timestamps[0], timestamps[-1], length)
    right = np.searchsorted(timestamps, positions, side="left").clip(0, len(timestamps) - 1)
    left = np.maximum(right - 1, 0)
    denominator = timestamps[right] - timestamps[left]
    weight = np.divide(positions - timestamps[left], denominator,
                       out=np.zeros_like(positions), where=denominator > 0)[:, None]
    return sequence[left] * (1 - weight) + sequence[right] * weight


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("class_manifest", type=Path)
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--seed", type=int, default=1729)
    add_evidence_arguments(parser)
    args = parser.parse_args()
    prepared = checked_inputs(args)
    labels = [item["id"] for item in prepared.model_classes["classes"]]
    if digest(args.checkpoint) == BASELINE_CHECKPOINT_SHA256:
        verify_reference(args.checkpoint, labels)
    else:
        verify_candidate(args.checkpoint, prepared)
    participant_split = prepared.participants
    test_records = prepared.examples_for("test")
    examples = []
    for utterance in test_records:
        source_frames = np.asarray([frame["landmarks"] for frame in utterance["frames"]], dtype=np.float32)
        timestamps = np.asarray([frame["timestampMs"] for frame in utterance["frames"]], dtype=np.float32)
        for segment in utterance["segments"]:
            start, end = segment["startFrame"], segment["endFrame"]
            frames = source_frames[start:end]
            duration_ms = float(timestamps[end - 1] - timestamps[start])
            if segment["kind"] != "sign":
                continue
            adaptive_len = min(48, max(16, int(round(duration_ms / 100)) + 1))
            examples.append((frames, timestamps[start:end], labels.index(segment["gloss"]), adaptive_len))
    if not examples:
        raise SystemExit("The participant-held-out test split has no labelled segments")

    model = SignLanguageModel(MAX_LEN, CHANNELS, len(labels), MODEL_DIM).cpu().eval()
    model.load_state_dict(torch.load(args.checkpoint, map_location="cpu", weights_only=True), strict=True)
    preprocess = Preprocess(MAX_LEN).cpu().eval()
    all_metrics = {}
    for name, length_for in (
        ("resample_32", lambda _frames, _adaptive: 32),
        ("resample_16", lambda _frames, _adaptive: 16),
        ("duration_adaptive_16_to_48", lambda _frames, adaptive: adaptive),
    ):
        y_true, y_pred = [], []
        for frames, timestamps, label_index, adaptive_len in examples:
            length = length_for(frames, adaptive_len)
            raw = torch.from_numpy(resample(frames, timestamps, length).astype(np.float32))
            features = preprocess(raw).unsqueeze(0)
            mask = torch.ones(1, length, dtype=torch.bool)
            with torch.inference_mode():
                prediction = int(model(features, mask).argmax(dim=1).item())
            y_true.append(label_index)
            y_pred.append(prediction)
        result = metrics_for(y_true, y_pred, len(labels))
        all_metrics[name] = {
            "accuracy": result["accuracy"],
            "perClass": {label: result["perClass"][index] for index, label in enumerate(labels)},
            "confusionMatrix": result["confusion"].tolist(),
        }
    report = {
        "checkpointSha256": digest(args.checkpoint), "integrityManifestSha256": prepared.integrity["manifestSha256"], "classOrder": labels,
        "sequenceLengthStrategies": all_metrics,
        "testParticipants": participant_split["test"],
        "testSequences": len(examples),
        "adaptiveLengthRule": "clip(round(segment duration in 100 ms samples) + 1, 16, 48)",
        "note": "Experimental comparison only; promote a strategy only after adequate participant-held-out data and review.",
    }
    save_private(args.output, report)
    print(f"Wrote length comparison: {args.output}")


if __name__ == "__main__":
    main()
