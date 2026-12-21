"""Safe external dataset archive inspection, label mapping, and authorized import for SIGNAL."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any

import numpy as np

from backend.config import DEFAULT_SIGNS
from training.pipeline_v5 import canonical_json_hash
from training.registry_validators import validate_training_config_dict
from training.scalable_adapter import (
    PRODUCTION_FEATURE_DIM,
    PRODUCTION_RAW_LANDMARK_DIM,
    PRODUCTION_SEQUENCE_LENGTH,
    check_dataset_source_eligibility,
)

APOSTROPHE_RE = re.compile(r"[\u02bb\u02bc\u2018\u2019\u2032`']")


def normalize_uzsl_label(label: str) -> str:
    """Normalize Uzbek Latin sign labels for deterministic collision/mapping checks."""
    text = APOSTROPHE_RE.sub("'", label.strip().lower())
    text = re.sub(r"[\s\-]+", "_", text)
    text = re.sub(r"[^a-z0-9_']", "", text)
    return text.strip("_")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def classify_array_schema(shape: tuple[int, ...]) -> dict[str, Any]:
    """Classify an array shape against SIGNAL's (32, 708) / (T, 1662) and incompatible schemas."""
    if shape == (PRODUCTION_RAW_LANDMARK_DIM,) or (len(shape) == 2 and shape[1] == PRODUCTION_RAW_LANDMARK_DIM):
        seq_len = 1 if len(shape) == 1 else int(shape[0])
        return {
            "schemaKind": "raw_holistic_1662",
            "compatibleWithSignalDynamic": True,
            "sequenceLength": seq_len,
            "featureDimensions": PRODUCTION_RAW_LANDMARK_DIM,
            "reason": "Matches MediaPipe Holistic 1662-value raw landmark vector.",
        }
    if len(shape) == 2 and shape[1] == PRODUCTION_FEATURE_DIM:
        compatible = shape[0] == PRODUCTION_SEQUENCE_LENGTH
        return {
            "schemaKind": "holistic_features_708",
            "compatibleWithSignalDynamic": compatible,
            "sequenceLength": int(shape[0]),
            "featureDimensions": PRODUCTION_FEATURE_DIM,
            "reason": (
                "Matches SIGNAL 32x708 preprocessed feature contract."
                if compatible
                else f"Sequence length {shape[0]} != {PRODUCTION_SEQUENCE_LENGTH}."
            ),
        }
    if shape == (63,) or (len(shape) == 2 and shape[1] == 63):
        seq_len = 1 if len(shape) == 1 else int(shape[0])
        return {
            "schemaKind": "mediapipe_hands_63",
            "compatibleWithSignalDynamic": False,
            "sequenceLength": seq_len,
            "featureDimensions": 63,
            "reason": (
                "63-dim MediaPipe Hands schema (e.g. fingerspelling) is incompatible with "
                "SIGNAL's 1662-raw / 32x708 Holistic model; requires a separate experimental classifier."
            ),
        }
    return {
        "schemaKind": "unknown",
        "compatibleWithSignalDynamic": False,
        "sequenceLength": int(shape[0]) if len(shape) >= 1 else 0,
        "featureDimensions": int(shape[-1]) if len(shape) >= 1 else 0,
        "reason": f"Unsupported landmark array shape {shape}.",
    }


def inspect_external_archive(path: Path) -> dict[str, Any]:
    """Safely inspect a .npy, .npz, or .json file without allow_pickle or code execution."""
    if not path.exists() or not path.is_file():
        raise FileNotFoundError(f"Archive path not found: {path}")

    digest = sha256_file(path)
    suffix = path.suffix.lower()

    if suffix == ".npy":
        arr = np.load(path, allow_pickle=False)
        schema = classify_array_schema(tuple(int(d) for d in arr.shape))
        non_finite = int(np.size(arr) - np.isfinite(arr).sum()) if np.issubdtype(arr.dtype, np.number) else 0
        return {
            "path": str(path),
            "format": "npy",
            "sha256": digest,
            "shape": list(arr.shape),
            "dtype": str(arr.dtype),
            "nonFiniteValues": non_finite,
            "schema": schema,
        }

    if suffix == ".npz":
        entries: dict[str, Any] = {}
        with np.load(path, allow_pickle=False) as archive:
            for key in archive.files:
                arr = archive[key]
                entries[key] = {
                    "shape": list(arr.shape),
                    "dtype": str(arr.dtype),
                    "nonFiniteValues": (
                        int(np.size(arr) - np.isfinite(arr).sum())
                        if np.issubdtype(arr.dtype, np.number)
                        else 0
                    ),
                    "schema": classify_array_schema(tuple(int(d) for d in arr.shape)),
                }
        return {
            "path": str(path),
            "format": "npz",
            "sha256": digest,
            "entries": entries,
        }

    if suffix == ".json":
        data = json.loads(path.read_text(encoding="utf-8"))
        return {
            "path": str(path),
            "format": "json",
            "sha256": digest,
            "topLevelType": type(data).__name__,
            "keys": sorted(data.keys()) if isinstance(data, dict) else None,
            "itemCount": len(data) if isinstance(data, (list, dict)) else None,
        }

    raise ValueError(f"Unsupported external archive format '{suffix}'. Allowed: .npy, .npz, .json")


def map_source_labels_to_signal(
    source_labels: list[str],
    signal_vocab_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Map external source labels to canonical SIGNAL IDs and detect collisions/ambiguities."""
    vocab = signal_vocab_ids if signal_vocab_ids is not None else list(DEFAULT_SIGNS)
    normalized_to_signal: dict[str, list[str]] = {}
    for sig_id in vocab:
        norm = normalize_uzsl_label(sig_id)
        normalized_to_signal.setdefault(norm, []).append(sig_id)

    exact_matches: dict[str, str] = {}
    ambiguous_mappings: list[dict[str, Any]] = []
    class_collisions: list[dict[str, Any]] = []
    unmapped_labels: list[str] = []
    claimed_targets: dict[str, list[str]] = {}

    for raw_label in source_labels:
        norm = normalize_uzsl_label(raw_label)
        candidates = normalized_to_signal.get(norm, [])
        if len(candidates) == 1:
            target = candidates[0]
            exact_matches[raw_label] = target
            claimed_targets.setdefault(target, []).append(raw_label)
        elif len(candidates) > 1:
            ambiguous_mappings.append(
                {"sourceLabel": raw_label, "normalized": norm, "signalCandidates": candidates}
            )
        else:
            unmapped_labels.append(raw_label)

    for target, sources in claimed_targets.items():
        if len(sources) > 1:
            class_collisions.append({"signalId": target, "sourceLabels": sources})

    return {
        "exactMatches": exact_matches,
        "ambiguousMappings": ambiguous_mappings,
        "classCollisions": class_collisions,
        "unmappedLabels": unmapped_labels,
        "hasConflicts": bool(ambiguous_mappings or class_collisions),
    }


def import_authorized_dataset(
    source_metadata: dict[str, Any],
    samples: list[dict[str, Any]],
    signal_vocab_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Validate provenance/license and produce a deterministic dataset manifest for compatible samples."""
    eligible, blockers = check_dataset_source_eligibility(source_metadata)
    if not eligible:
        return {
            "imported": False,
            "blockers": blockers,
            "manifest": None,
        }

    if not samples:
        return {
            "imported": False,
            "blockers": ["No samples provided for import."],
            "manifest": None,
        }

    errors: list[str] = []
    class_counts: dict[str, int] = {}
    participants_by_split: dict[str, set[str]] = {}
    all_participants: set[str] = set()
    raw_labels = sorted({str(s.get("sourceLabel", "")) for s in samples if s.get("sourceLabel")})
    mapping = map_source_labels_to_signal(raw_labels, signal_vocab_ids=signal_vocab_ids)

    if mapping["hasConflicts"]:
        errors.append("Label mapping contains collisions or ambiguous mappings.")

    for idx, sample in enumerate(samples):
        pid = str(sample.get("participantId", "")).strip()
        if not pid:
            errors.append(f"Sample {idx} missing participantId.")
            continue
        all_participants.add(pid)
        split = str(sample.get("split", "unassigned")).strip()
        participants_by_split.setdefault(split, set()).add(pid)

        shape = tuple(int(x) for x in sample.get("shape", ()))
        schema = classify_array_schema(shape)
        if not schema["compatibleWithSignalDynamic"]:
            errors.append(f"Sample {idx} incompatible schema: {schema['reason']}")

        label = str(sample.get("sourceLabel", "")).strip()
        if not label:
            errors.append(f"Sample {idx} missing sourceLabel.")
        else:
            canonical = mapping["exactMatches"].get(label, f"candidate:{normalize_uzsl_label(label)}")
            class_counts[canonical] = class_counts.get(canonical, 0) + 1

    # Check participant leakage across assigned splits
    assigned_splits = [k for k in participants_by_split if k in ("train", "validation", "test")]
    for i, s1 in enumerate(assigned_splits):
        for s2 in assigned_splits[i + 1 :]:
            overlap = participants_by_split[s1] & participants_by_split[s2]
            if overlap:
                errors.append(f"Participant leakage between {s1} and {s2}: {sorted(overlap)}")

    if errors:
        return {"imported": False, "blockers": errors, "manifest": None}

    manifest_body = {
        "schema": "signal.uzsl.dataset-manifest",
        "schemaVersion": 1,
        "sourceId": source_metadata.get("sourceId", "unknown"),
        "license": source_metadata.get("license", "verified"),
        "sampleCount": len(samples),
        "participantCount": len(all_participants),
        "classCount": len(class_counts),
        "classCounts": dict(sorted(class_counts.items())),
        "labelMapping": mapping,
    }
    manifest_body["manifestSha256"] = canonical_json_hash(manifest_body)
    return {"imported": True, "blockers": [], "manifest": manifest_body}


def prepare_experimental_training_job(
    dataset_manifest: dict[str, Any] | None,
    training_config: dict[str, Any],
    external_worker_configured: bool = False,
) -> dict[str, Any]:
    """Gate experimental training job creation on real dataset manifest, config, and external worker."""
    blockers: list[str] = []
    if not dataset_manifest or dataset_manifest.get("sampleCount", 0) <= 0:
        blockers.append("No authorized imported dataset manifest with samples is available.")
    cfg_errors = validate_training_config_dict(training_config, list(DEFAULT_SIGNS))
    blockers.extend(cfg_errors)
    if not external_worker_configured:
        blockers.append("No external training worker is configured (local 4 GB laptop training is disabled).")

    if blockers:
        return {"ready": False, "status": "blocked", "blockers": blockers, "job": None}

    return {
        "ready": True,
        "status": "queued_external_worker",
        "blockers": [],
        "job": {
            "datasetSha256": dataset_manifest["manifestSha256"],
            "classCount": len(training_config["classManifest"]),
            "executionMode": "offline_worker",
        },
    }
