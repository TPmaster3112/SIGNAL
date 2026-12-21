"""Standard-library validators for SIGNAL V4 dataset, training config, evaluation, and model registry artifacts."""

from __future__ import annotations

import re
from typing import Any

BASELINE_CHECKPOINT_SHA256 = (
    "af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065"
)
SHA256_RE = re.compile(r"^[a-fA-F0-9]{64}$")


def validate_training_config_dict(
    cfg: Any, baseline_ids: list[str]
) -> list[str]:
    errors: list[str] = []
    if not isinstance(cfg, dict):
        return ["Training config must be a JSON object"]
    if cfg.get("schema") != "signal.uzsl.training-config" or cfg.get("schemaVersion") != 1:
        errors.append("Unsupported training config schema/version")
    if cfg.get("sequenceLength") != 32 or cfg.get("featureDimensions") != 708 or cfg.get("rawVectorSize") != 1662:
        errors.append("Feature contract must be 1662 raw -> 32x708")

    splits = cfg.get("splits")
    if not isinstance(splits, dict) or splits.get("strategy") != "participant_separated":
        errors.append("splits.strategy must be participant_separated")
    elif splits.get("allowParticipantLeakage") is not False:
        errors.append("splits.allowParticipantLeakage must be false")
    else:
        total = (
            float(splits.get("trainRatio", 0))
            + float(splits.get("validationRatio", 0))
            + float(splits.get("testRatio", 0))
        )
        if abs(total - 1.0) > 0.001:
            errors.append(f"Split ratios must sum to 1.0 (got {total:.3f})")

    manifest = cfg.get("classManifest")
    if not isinstance(manifest, list) or len(manifest) < len(baseline_ids):
        errors.append("classManifest must preserve the 50 baseline classes")
    elif manifest[: len(baseline_ids)] != baseline_ids:
        errors.append("classManifest must preserve the exact 50 baseline class prefix")
    elif len(set(manifest)) != len(manifest):
        errors.append("classManifest contains duplicate class IDs")

    return errors


def validate_evaluation_report_dict(
    report: Any, expected_num_classes: int | None = None, require_held_out: bool = True
) -> list[str]:
    errors: list[str] = []
    if not isinstance(report, dict):
        return ["Evaluation report must be a JSON object"]
    if report.get("schema") != "signal.uzsl.evaluation-report" or report.get("schemaVersion") != 1:
        errors.append("Unsupported evaluation report schema/version")
    split_type = report.get("splitType")
    if split_type not in ("train", "validation", "held_out_test", "cross_participant"):
        errors.append("Invalid splitType")
    elif require_held_out and split_type not in ("held_out_test", "cross_participant"):
        errors.append(f"Split type '{split_type}' is not valid held-out test evidence")

    for metric in ("accuracy", "macroPrecision", "macroRecall", "macroF1", "unknownRejectionRate"):
        val = report.get(metric)
        if not isinstance(val, (int, float)) or not (0.0 <= float(val) <= 1.0):
            errors.append(f"{metric} must be in [0, 1]")

    matrix = report.get("confusionMatrix")
    if not isinstance(matrix, list) or not matrix:
        errors.append("confusionMatrix must be a non-empty square matrix")
    else:
        n = len(matrix)
        if expected_num_classes is not None and n != expected_num_classes:
            errors.append(f"confusionMatrix size {n} != expected {expected_num_classes}")
        for idx, row in enumerate(matrix):
            if not isinstance(row, list) or len(row) != n or not all(isinstance(v, int) and v >= 0 for v in row):
                errors.append(f"confusionMatrix row {idx} invalid")
                break

    return errors


def validate_model_registry_entry_dict(
    entry: Any, baseline_ids: list[str]
) -> list[str]:
    errors: list[str] = []
    if not isinstance(entry, dict):
        return ["Model registry entry must be a JSON object"]
    sha = str(entry.get("checkpointSha256", ""))
    if not SHA256_RE.match(sha):
        errors.append("checkpointSha256 must be a 64-char hex digest")
    if entry.get("isImmutableBaseline") is True and sha != BASELINE_CHECKPOINT_SHA256:
        errors.append("Immutable baseline SHA-256 mismatch")

    manifest = entry.get("classManifest")
    if not isinstance(manifest, list) or manifest[: len(baseline_ids)] != baseline_ids:
        errors.append("Model classManifest must preserve the exact 50 baseline prefix")

    if not entry.get("isImmutableBaseline") and entry.get("approvalStatus") in ("evaluated", "approved"):
        report = entry.get("evaluationReport")
        if not report:
            errors.append("Evaluated/approved non-baseline model requires evaluationReport")
        else:
            errors.extend(
                validate_evaluation_report_dict(
                    report,
                    expected_num_classes=entry.get("numClasses"),
                    require_held_out=True,
                )
            )
    return errors
