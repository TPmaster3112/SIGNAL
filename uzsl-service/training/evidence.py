"""Evidence binding for independent training, comparison and offline open-set diagnostics."""
from __future__ import annotations

import hashlib
from pathlib import Path

import torch

from backend.config import DEFAULT_SIGNS, MAX_LEN
from .data import load_json
from .intake import save_private
from .pipeline_v5 import validate_artifact_manifest_dict
from .registry_validators import BASELINE_CHECKPOINT_SHA256


def digest(path: Path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def bundle_index(folder, count):
    entries = []
    for name, kind in (
        ("best_model.pth", "checkpoint"), ("config.json", "config_snapshot"),
        ("classes.json", "config_snapshot"), ("integrity.json", "dataset_manifest"),
        ("metrics.json", "evaluation_report"), ("confusion_matrix.csv", "evaluation_report"),
        ("training_history.json", "training_log"), ("backend_compatibility.json", "evaluation_report"),
    ):
        path = folder / name
        entry = {"artifactId": name, "kind": kind, "pathOrRef": name, "format": path.suffix[1:],
                 "sizeBytes": path.stat().st_size, "sha256": digest(path)}
        if kind == "checkpoint":
            entry.update(classCount=count, compatibilityStatus="verified")
        errors = validate_artifact_manifest_dict(entry, count)
        if errors:
            raise ValueError("; ".join(errors))
        entries.append(entry)
    return {"schema": "signal.uzsl.offline-bundle", "schemaVersion": 1, "artifacts": entries,
            "autoDeploy": False, "productionReplaced": False, "approvalStatus": "experimental"}


def seal_bundle(folder, count):
    save_private(folder / "artifacts.json", bundle_index(folder, count))


def verify_candidate(path, prepared):
    """Never evaluate a checkpoint on a newly shuffled or relabelled test set."""
    folder = path.parent
    labels = [item["id"] for item in prepared.model_classes["classes"]]
    config = load_json(folder / "config.json")
    if (path.name != "best_model.pth" or not isinstance(config, dict)
            or config.get("checkpointSHA256") != digest(path)
            or config.get("labels") != labels
            or config.get("participantSplit") != prepared.participants
            or config.get("integrityManifestSha256") != prepared.integrity["manifestSha256"]
            or load_json(folder / "classes.json") != prepared.model_classes
            or load_json(folder / "integrity.json") != prepared.integrity
            or load_json(folder / "artifacts.json") != bundle_index(folder, len(labels))):
        raise ValueError("Checkpoint, labels, reviewed training evidence or split does not match this run")


def verify_reference(path, labels):
    if list(labels) != DEFAULT_SIGNS or digest(path) != BASELINE_CHECKPOINT_SHA256:
        raise ValueError("Expected the hash-pinned 50-class baseline")


def infer_batched(model, inputs, batch_size=32):
    with torch.inference_mode():
        outputs = [model(block, torch.ones(len(block), MAX_LEN, dtype=torch.bool))
                   for block in inputs.split(batch_size)]
        logits = torch.cat(outputs)
        if not torch.isfinite(logits).all():
            raise ValueError("Model produced non-finite logits")
        return logits


CONFIDENCE_THRESHOLD = .75
MARGIN_THRESHOLD = .15


def rejected(logits):
    """Fixed diagnostic thresholds. Never fitted on the test split or applied in serving."""
    if (not isinstance(logits, torch.Tensor) or not logits.is_floating_point()
            or logits.ndim != 2 or logits.shape[1] < 2 or not len(logits)
            or not torch.isfinite(logits).all()):
        raise ValueError("Invalid open-set evaluation logits")
    best = logits.softmax(dim=1).topk(2, dim=1).values
    return (best[:, 0] < CONFIDENCE_THRESHOLD) | (best[:, 0] - best[:, 1] < MARGIN_THRESHOLD)


def rejection_report(known_logits, unknown_logits=None):
    known = rejected(known_logits)
    unknown = None if unknown_logits is None else rejected(unknown_logits)
    if unknown is not None and known_logits.shape[1] != unknown_logits.shape[1]:
        raise ValueError("Different known and unknown output dimensions")
    return {
        "calibrated": False, "productionConnected": False,
        "confidenceThreshold": CONFIDENCE_THRESHOLD, "marginThreshold": MARGIN_THRESHOLD,
        "knownSamples": len(known), "knownRejectionRate": int(known.sum()) / len(known),
        "unknownSamples": len(unknown) if unknown is not None else 0,
        "unknownRejectionRate": int(unknown.sum()) / len(unknown) if unknown is not None else None,
    }
