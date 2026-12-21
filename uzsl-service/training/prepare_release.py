"""Prepare a human-reviewed, private serving package. Never sets deployment variables or deploys."""
import argparse
import os
from datetime import datetime, timezone
from pathlib import Path

from backend.config import CHANNELS, DEFAULT_SIGNS, MAX_LEN, MODEL_DIM
from backend.main import BASELINE_SHA256, MAX_CHECKPOINT_BYTES
from backend.release import verify_release

from .compare_models import compare
from .data import load_json
from .evidence import digest
from .intake import add_evidence_arguments, checked_inputs, save_private, _code
from .pipeline_v5 import canonical_json_hash

DECISIONS = (
    "rightsForServingConfirmed", "classReviewConfirmed", "perClassQualityAccepted",
    "legacyComparisonAccepted", "unknownSignRisksAccepted", "deviceTestsPassed",
)


def pending_release(report, bundle_sha):
    """Only a like-for-like comparison with held-out known AND unfamiliar signs is reviewable."""
    known = report["expandedModelAllClasses"]["perClass"]
    open_set = report["openSet"]
    if (report["legacyCheckpointSha256"] != BASELINE_SHA256 or not report["newClassesOnly"]
            or not report["testParticipants"] or set(known) != set(report["expandedClassOrder"])
            or any(row["support"] < 1 for row in known.values())
            or not open_set["unknownSamples"] or open_set["unknownRejectionRate"] is None
            or open_set["knownSamples"] != report["testSequences"]):
        raise ValueError("Missing held-out coverage for original, new or unknown signs")
    return {
        "schema": "signal.uzsl.release-review", "schemaVersion": 1,
        "artifactsSha256": bundle_sha, "comparisonSha256": canonical_json_hash(report),
        "checkpointSha256": report["expandedCheckpointSha256"],
        "labelsSha256": canonical_json_hash(report["expandedClassOrder"]),
        "integritySha256": report["integrityManifestSha256"],
        "legacyCheckpointSha256": BASELINE_SHA256,
        "status": "pending", "approvedBy": "", "approvedAt": "", "reviewRef": "",
        "checks": {key: False for key in DECISIONS},
    }


def check_approval(actual, template):
    if not isinstance(actual, dict) or set(actual) != set(template):
        raise ValueError("Expected one explicit release review")
    for key, value in template.items():
        if key not in ("status", "approvedBy", "reviewRef", "approvedAt", "checks"):
            if actual[key] != value or type(actual[key]) is not type(value):
                raise ValueError(f"Release review disagrees with current evidence: {key}")
    if (actual["status"] != "approved" or not _code(actual["approvedBy"]) or not _code(actual["reviewRef"])
            or not isinstance(actual["checks"], dict) or set(actual["checks"]) != set(DECISIONS)
            or not all(actual["checks"][key] is True for key in DECISIONS)):
        raise ValueError("Explicit offline review of quality, rights, device checks and risks is required")
    if not isinstance(actual["approvedAt"], str):
        raise ValueError("Expected an approval timestamp")
    instant = datetime.fromisoformat(actual["approvedAt"])
    if not instant.tzinfo or instant > datetime.now(timezone.utc):
        raise ValueError("Approval requires a timestamp with a timezone and cannot be in the future")


def package(folder, checkpoint, labels, approval, expected):
    """Exclude participant references, reviewer details, private logs and all training data."""
    check_approval(approval, expected)
    if canonical_json_hash(labels) != expected["labelsSha256"]:
        raise ValueError("Output class order differs from approved comparison")
    if digest(checkpoint) != expected["checkpointSha256"]:
        raise ValueError("Checkpoint changed after evaluation")
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    classes = folder / "classes.json"
    save_private(classes, {"schema": "signal.uzsl.serving-classes", "schemaVersion": 1,
                           "language": "uzsl", "labels": labels})
    with open(folder / "best_model.pth", "xb", opener=lambda p, flags: os.open(p, flags, 0o600)) as target:
        target.write(checkpoint.read_bytes())
    config = folder / "config.json"
    save_private(config, {
        "schema": "signal.uzsl.serving-release", "schemaVersion": 1, "approvalStatus": "approved",
        "modelVersion": "expanded", "baselineSha256": BASELINE_SHA256,
        "classesSha256": digest(classes), "checkpointSHA256": expected["checkpointSha256"],
        "approvalSha256": canonical_json_hash(approval), "comparisonSha256": expected["comparisonSha256"],
        "integritySha256": expected["integritySha256"], "labels": labels, "sequenceFrames": MAX_LEN,
        "rawVectorSize": 1662, "preprocessedChannels": CHANNELS, "modelDim": MODEL_DIM,
    })
    pin = digest(config)
    verify_release(folder, pin, BASELINE_SHA256, MAX_CHECKPOINT_BYTES)
    return pin


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("dataset", "class_manifest", "legacy_checkpoint", "expanded_checkpoint", "comparison"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--seed", type=int, default=1729)
    add_evidence_arguments(parser)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--review-template", type=Path)
    mode.add_argument("--approval", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if bool(args.output) != bool(args.approval):
        parser.error("Use --output only with --approval")
    try:
        prepared = checked_inputs(args)
        if not prepared.unknown_labels:
            raise ValueError("No evaluation-only signs to measure unknown rejection")
        report = compare(prepared, args.legacy_checkpoint, args.expanded_checkpoint)
        if canonical_json_hash(report) != canonical_json_hash(load_json(args.comparison)):
            raise ValueError("Fresh comparison differs from the reviewed file")
        expected = pending_release(report, digest(args.expanded_checkpoint.parent / "artifacts.json"))
        if args.review_template:
            save_private(args.review_template, expected)
            print("Pending review only. No release created.")
        else:
            pin = package(args.output, args.expanded_checkpoint, report["expandedClassOrder"],
                          load_json(args.approval), expected)
            print("Private package verified. No deployment performed.")
            print(f"SIGNAL_APPROVED_RELEASE_SHA256={pin}")
    except (OSError, ValueError, RuntimeError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
