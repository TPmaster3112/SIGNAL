#!/usr/bin/env python3
"""Verify SIGNAL 50-class production baseline invariants without requiring PyTorch."""

from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

EXPECTED_CHECKPOINT_SHA256 = (
    "af1880b34f2fd06d31159c4aa3ed753031961f06a5523da7972c7576c8e49065"
)
EXPECTED_CLASS_COUNT = 50


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_baseline(repo_root: Path) -> list[str]:
    errors: list[str] = []

    # 1. Checkpoint SHA-256
    checkpoint_path = repo_root / "uzsl-service" / "model" / "best_model.pth"
    if not checkpoint_path.is_file():
        errors.append(f"Missing baseline checkpoint: {checkpoint_path}")
    else:
        actual_sha = sha256_file(checkpoint_path)
        if actual_sha != EXPECTED_CHECKPOINT_SHA256:
            errors.append(
                f"Checkpoint SHA-256 mismatch: expected {EXPECTED_CHECKPOINT_SHA256}, got {actual_sha}"
            )

    # 2. Backend DEFAULT_SIGNS
    config_path = repo_root / "uzsl-service" / "backend" / "config.py"
    config_text = config_path.read_text(encoding="utf-8")
    match = re.search(r"DEFAULT_SIGNS\s*=\s*(\[[\s\S]*?\n\])", config_text)
    if not match:
        errors.append("Could not parse DEFAULT_SIGNS in uzsl-service/backend/config.py")
        return errors
    backend_ids: list[str] = eval(match.group(1), {"__builtins__": {}})
    if len(backend_ids) != EXPECTED_CLASS_COUNT:
        errors.append(f"Expected {EXPECTED_CLASS_COUNT} backend classes, found {len(backend_ids)}")

    # 3. Baseline manifest v1
    manifest_path = repo_root / "uzsl-service" / "training" / "baseline_manifest.v1.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest_classes = manifest.get("classes", [])
    manifest_ids = [c.get("id") for c in manifest_classes]
    if manifest_ids != backend_ids:
        errors.append("baseline_manifest.v1.json class IDs/order do not match DEFAULT_SIGNS")
    for idx, entry in enumerate(manifest_classes):
        if entry.get("outputIndex") != idx:
            errors.append(f"baseline_manifest.v1.json outputIndex mismatch at index {idx}")
            break
    if manifest.get("baselineCheckpointSha256") != EXPECTED_CHECKPOINT_SHA256:
        errors.append("baseline_manifest.v1.json baselineCheckpointSha256 mismatch")

    # 4. Frontend uzslInference.ts UZSL_LABELS
    inference_path = repo_root / "src" / "services" / "uzslInference.ts"
    inference_text = inference_path.read_text(encoding="utf-8")
    labels_match = re.search(
        r"export const UZSL_LABELS[^=]*=\s*\{([\s\S]*?)\n\};",
        inference_text,
    )
    if not labels_match:
        errors.append("Could not parse UZSL_LABELS in src/services/uzslInference.ts")
    else:
        label_keys = re.findall(
            r"^\s*(?:'([^']+)'|\"([^\"]+)\"|([a-zA-Z0-9_]+))\s*:",
            labels_match.group(1),
            re.MULTILINE,
        )
        inference_ids = [a or b or c for a, b, c in label_keys]
        if set(inference_ids) != set(backend_ids) or len(inference_ids) != EXPECTED_CLASS_COUNT:
            errors.append("src/services/uzslInference.ts UZSL_LABELS do not match the 50 baseline IDs")

    # 5. Expanded lexicon never collides with baseline or claims trained
    lexicon_path = repo_root / "src" / "data" / "uzslExpandedLexicon.json"
    lexicon = json.loads(lexicon_path.read_text(encoding="utf-8"))
    backend_set = set(backend_ids)
    for item in lexicon:
        if item.get("id") in backend_set:
            errors.append(f"Expanded lexicon collides with baseline ID: {item.get('id')}")
        if item.get("recognitionStatus") == "trained":
            errors.append(f"Expanded lexicon entry marked trained: {item.get('id')}")

    # 6. Recognition architecture spec keeps runtime routing disabled
    arch_path = repo_root / "src" / "services" / "uzslRecognitionArchitecture.ts"
    arch_text = arch_path.read_text(encoding="utf-8")
    if "runtimeRoutingEnabled: false" not in arch_text or "disabled_in_production" not in arch_text:
        errors.append("Recognition architecture spec must keep runtimeRoutingEnabled=false")

    # 7. Backend WebSocket endpoint preserved
    main_path = repo_root / "uzsl-service" / "backend" / "main.py"
    main_text = main_path.read_text(encoding="utf-8")
    if "/ws/infer" not in main_text:
        errors.append("WebSocket /ws/infer endpoint missing in uzsl-service/backend/main.py")

    return errors


def main() -> int:
    repo_root = Path(__file__).resolve().parents[2]
    errors = verify_baseline(repo_root)
    if errors:
        print("PRODUCTION BASELINE VERIFICATION FAILED:")
        for err in errors:
            print(f" - {err}")
        return 1
    print(
        f"OK: 50 production classes verified (indices 0..49), "
        f"checkpoint SHA-256={EXPECTED_CHECKPOINT_SHA256}, "
        f"expansion candidates excluded from inference, runtime routing disabled."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
