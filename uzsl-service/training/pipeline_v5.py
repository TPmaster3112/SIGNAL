"""Standard-library V5 reproducible pipeline, resource estimate, and artifact manifest validators."""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any

SHA256_RE = re.compile(r"^[a-fA-F0-9]{64}$")
VALID_EXECUTION_MODES = ("dry_run", "offline_worker", "future_remote_worker")


def canonical_json_hash(obj: Any) -> str:
    serialized = json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(serialized.encode("utf-8")).hexdigest()


def validate_artifact_manifest_dict(
    artifact: Any, expected_class_count: int | None = None
) -> list[str]:
    errors: list[str] = []
    if not isinstance(artifact, dict):
        return ["Artifact manifest must be a JSON object"]
    if not str(artifact.get("artifactId", "")).strip() or not str(artifact.get("pathOrRef", "")).strip():
        errors.append("artifactId and pathOrRef are required")
    size_bytes = artifact.get("sizeBytes")
    if not isinstance(size_bytes, int) or size_bytes <= 0:
        errors.append("sizeBytes must be a positive integer")
    sha = str(artifact.get("sha256", ""))
    if not SHA256_RE.match(sha):
        errors.append("sha256 must be a 64-char hex digest")
    if expected_class_count is not None and artifact.get("kind") == "checkpoint":
        if artifact.get("classCount") != expected_class_count:
            errors.append(
                f"Checkpoint classCount ({artifact.get('classCount')}) != expected ({expected_class_count})"
            )
    if artifact.get("compatibilityStatus") == "invalid":
        errors.append("Artifact compatibilityStatus is invalid")
    return errors


def validate_experiment_record_dict(record: Any) -> list[str]:
    errors: list[str] = []
    if not isinstance(record, dict):
        return ["Experiment record must be a JSON object"]
    if record.get("schema") != "signal.uzsl.experiment-record" or record.get("schemaVersion") != 1:
        errors.append("Unsupported experiment record schema/version")
    mode = record.get("executionMode")
    if mode not in VALID_EXECUTION_MODES:
        errors.append(f"Invalid executionMode: {mode}")
    if mode == "dry_run" and record.get("didTrainRealWeights") is True:
        errors.append("dry_run experiment cannot claim didTrainRealWeights=True")
    for field in ("datasetSha256", "vocabularyManifestHash", "trainingConfigHash"):
        if not SHA256_RE.match(str(record.get(field, ""))):
            errors.append(f"{field} must be a 64-char hex SHA-256")
    return errors
