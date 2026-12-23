"""Private offline intake for browser exports. A browser checkbox never grants training rights."""
from __future__ import annotations

import hashlib
import json
import os
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from backend.config import DEFAULT_SIGNS
from .data import load_json, partition, validate_classes, validate_inputs
from .dataset_integrity import (
    DEFAULT_SPLIT_POLICY, SPLIT_NAMES, build_dataset_integrity,
    build_identity_class_manifest, verify_dataset_integrity_manifest,
)
from .pipeline_v5 import canonical_json_hash
from .sign_inputs import sign_input_hashes
from .split_history import SplitHistory, add_history_argument, read_history, valid_review_code as _code

MIN_SAMPLES = 15
MAX_TAB_FRAMES = 600
MAX_EXPORT_BYTES = 24 * 1024 * 1024


def _require(valid, reason):
    if not valid:
        raise ValueError(reason)


def _check(errors):
    if errors:
        raise ValueError("; ".join(errors[:8]))


def save_private(path: Path, value):
    """Never silently replace prior evidence or make private records world-readable."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    body = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)
    with open(path, "x", encoding="utf-8", opener=lambda name, flags: os.open(name, flags, 0o600)) as stream:
        stream.write(body + "\n")


def identity_for(classes):
    _check(validate_classes(classes, full_prefix=True))
    entries = classes["classes"]
    held_out = False
    for index, entry in enumerate(entries):
        if "evaluationOnly" in entry:
            _require(type(entry["evaluationOnly"]) is bool, "evaluationOnly must be boolean")
        if entry.get("evaluationOnly"):
            _require(index >= len(DEFAULT_SIGNS), "Baseline labels cannot be held out")
            held_out = True
        elif held_out:
            raise ValueError("Evaluation-only labels must form a suffix after all model labels")
    identity = build_identity_class_manifest(
        [dict(row, classId=row["id"]) for row in entries[len(DEFAULT_SIGNS):]],
        manifest_version="review-" + canonical_json_hash(classes),
        reviewed_by=classes["reviewedBy"],
    )
    for row, original in zip(identity["classes"], entries):
        row.update(gloss=original["gloss"], reviewedBy=original["reviewedBy"])
    return identity


def read_exports(path: Path, classes, *, research_evaluation=False, baseline_evaluation=False, history=None):
    """One file per tab export. Enforce the per-tab limit before merging."""
    files = sorted(path.glob("*.json")) if path.is_dir() else [path]
    _require(files, "No JSON exports found")
    records = []
    for file in files:
        _require(file.is_file() and file.stat().st_size <= MAX_EXPORT_BYTES, "Expected a JSON export up to 24 MiB")
        export = load_json(file)
        _check(validate_inputs(export, classes, require_coverage=False, research_evaluation=research_evaluation, baseline_evaluation=baseline_evaluation))
        rows = export["utterances"]
        _require(sum(len(u["frames"]) for u in rows) <= MAX_TAB_FRAMES, "Export exceeds 600 frames per tab")
        records.extend(rows)
    _unique_samples(records)
    if not (research_evaluation or baseline_evaluation):
        sign_input_hashes(records, history=history)
    records.sort(key=lambda row: row["id"])
    return {"schema": "signal.uzsl.landmarks", "schemaVersion": 1,
            "vectorSize": 1662, "utterances": records}


def _unique_samples(rows):
    seen_ids, seen_signs = set(), set()
    for row in rows:
        _require(row["id"] not in seen_ids, "Duplicate utterance across exports")
        seen_ids.add(row["id"])
        for segment in row["segments"]:
            if segment["kind"] != "sign":
                continue
            frames = row["frames"][segment["startFrame"]:segment["endFrame"]]
            # Catch relabelled or retimed copies too, even across different people.
            vectors = np.asarray([frame["landmarks"] for frame in frames], dtype="<f4")
            vectors[vectors == 0] = 0
            digest = hashlib.sha256(vectors).digest()
            _require(digest not in seen_signs, "Duplicate sign coordinates across samples")
            seen_signs.add(digest)


def _history(seed, history):
    if history is None:
        return SplitHistory(seed)
    _require(type(seed) is int and history.seed == seed, "Seed differs from split history")
    return history


def coverage(dataset, classes, seed, *, history=None):
    history = _history(seed, history)
    people = sorted({u["participantId"] for u in dataset["utterances"]})
    split = history.split(people)
    counts = {row["id"]: Counter() for row in classes["classes"]}
    for u in dataset["utterances"]:
        for segment in u["segments"]:
            if segment["kind"] == "sign":
                counts[segment["gloss"]][u["participantId"]] += 1
    rows = {}
    for entry in classes["classes"]:
        label = entry["id"]
        by_person = counts[label]
        by_split = {name: sum(by_person[p] for p in group)
                    for name, group in split["participantsBySplit"].items()}
        rows[label] = {
            "evaluationOnly": entry.get("evaluationOnly", False),
            "samples": sum(by_person.values()), "participants": len(by_person),
            "samplesMissing": max(0, MIN_SAMPLES - sum(by_person.values())),
            "participantsMissing": max(0, 3 - len(by_person)),
            "bySplit": by_split,
            "missingSplits": [name for name in SPLIT_NAMES if not by_split[name]],
        }
    report = {"schema": "signal.uzsl.collection-coverage", "schemaVersion": 1,
              "participantCount": len(people), "classes": rows, "seed": seed,
              "coverageOnly": True, "splitErrors": split["errors"]}
    if history.versions:
        report["history"] = {"versions": len(history.versions),
                             "returningParticipants": len(history.assignments.keys() & set(people))}
    return report


def review_template(dataset, classes, seed=1729, *, history=None):
    # Never grant permissions, invent a reviewer or pre-fill a consent decision.
    people = sorted({item["participantId"] for item in dataset["utterances"]})
    history = _history(seed, history)
    return {
        "schema": "signal.uzsl.collection-review", "schemaVersion": 1,
        "status": "pending", "reviewedBy": "", "datasetId": "", "datasetVersion": "",
        "splitPlan": history.plan(history.split(people)),
        "classesSha256": canonical_json_hash(classes),
        "recordingsSha256": canonical_json_hash([canonical_json_hash(u) for u in dataset["utterances"]]),
        "sources": [{"sourceId": "signal-recorder", "sourceType": "signal_recorder",
                     "verified": False, "verificationRef": ""}],
        "permissions": [{"permissionId": "", "sourceId": "signal-recorder",
                         "basis": "explicit_permission", "status": "pending", "verified": False,
                         "mlTrainingPermitted": False}],
        "consents": [{"participantPseudonym": p, "consentRecordId": "", "status": "pending",
                      "verified": False, "scope": ""} for p in people],
    }


def check_review(review, template):
    _require(isinstance(review, dict) and review.get("schema") == template["schema"]
             and type(review.get("schemaVersion")) is int and review["schemaVersion"] == 1,
             "Expected a collection-review v1 sidecar")
    _require(review.get("synthetic", False) is False and review.get("status") == "approved_for_training",
             "Review must explicitly approve non-synthetic data for training")
    for key in ("datasetId", "datasetVersion", "reviewedBy"):
        _require(_code(review.get(key)), f"Missing or invalid {key}")
    _require(template["splitPlan"]["assignmentsSha256"] is not None
             and canonical_json_hash(review.get("splitPlan")) == canonical_json_hash(template["splitPlan"]),
             "Invalid or changed split plan. Check coverage, seed and previous integrity files, then review again")
    for key in ("classesSha256", "recordingsSha256"):
        _require(review.get(key) == template[key], f"Reviewed content changed: {key}")
    for field, id_field in (("sources", "sourceId"), ("permissions", "permissionId"), ("consents", "consentRecordId")):
        rows = review.get(field)
        _require(isinstance(rows, list) and len(rows) == len(template[field]), f"Missing or ambiguous {field}")
        ids = set()
        for row in rows:
            _require(isinstance(row, dict) and _code(row.get(id_field)), f"Invalid {id_field}")
            _require(row[id_field] not in ids, f"Duplicate {id_field}")
            ids.add(row[id_field])
            _require(row.get("verified") is True and not row.get("revokedAt")
                     and row.get("synthetic", False) is False, f"Unverified, revoked or synthetic {field}")
    source = review["sources"][0]
    _require(source.get("sourceType") == "signal_recorder" and _code(source.get("verificationRef")),
             "Expected a verified SIGNAL recorder source with a private evidence reference")
    permission = review["permissions"][0]
    _require(permission.get("sourceId") == source["sourceId"] and permission.get("status") == "active"
             and permission.get("mlTrainingPermitted") is True, "No active ML training permission")
    if permission.get("basis") == "verified_license":
        _require(permission.get("licenseVerified") is True and _code(permission.get("licenseId")),
                 "Unverified ML license")
    else:
        _require(permission.get("basis") == "explicit_permission", "Invalid permission basis")
    people = {row["participantPseudonym"] for row in template["consents"]}
    for record in review["consents"]:
        pid = record.get("participantPseudonym")
        _require(isinstance(pid, str) and pid in people, "Missing or duplicate participant consent")
        people.remove(pid)
        _require(record.get("scope") == "landmark_training" and record.get("status") == "granted",
                 "Each participant must explicitly grant landmark_training consent")


@dataclass
class AuthorizedInputs:
    classes: dict
    integrity: dict
    split: dict

    @property
    def model_classes(self):
        return {**self.classes, "classes": [row for row in self.classes["classes"] if not row.get("evaluationOnly")]}

    @property
    def unknown_labels(self):
        return [row["id"] for row in self.classes["classes"] if row.get("evaluationOnly")]

    def examples_for(self, split_name, *, unknown=False):
        if unknown and split_name != "test":
            raise ValueError("Withheld signs may only be evaluated on test participants")
        held_out = set(self.unknown_labels)
        for row in self.split[split_name]:
            segments = [s for s in row["segments"]
                        if s["kind"] == "sign" and (s["gloss"] in held_out) == unknown]
            if segments:
                yield {**row, "segments": segments}

    @property
    def participants(self):
        return self.integrity["splits"]["participantsBySplit"]


def authorize(dataset, classes, review, seed, *, history=None):
    """Rebuild every time using the current trusted, offline records and actual input data."""
    history = _history(seed, history)
    identity = identity_for(classes)
    _check(validate_inputs(dataset, classes, require_coverage=False))
    _unique_samples(dataset["utterances"])
    dataset_id = review.get("datasetId") if isinstance(review, dict) else None
    inputs = sign_input_hashes(dataset["utterances"], dataset_id=dataset_id if _code(dataset_id) else None,
                               history=history)
    template = review_template(dataset, classes, seed, history=history)
    check_review(review, template)
    history.require_next(review["datasetId"], review["datasetVersion"])
    report = coverage(dataset, classes, seed, history=history)
    _check(report["splitErrors"])
    incomplete = [label for label, row in report["classes"].items()
                  if row["samplesMissing"] or row["participantsMissing"] or row["missingSplits"]]
    _require(not incomplete, f"Insufficient per-class or held-out coverage for {len(incomplete)} classes: "
                             + ", ".join(incomplete[:8]))
    source = review["sources"][0]["sourceId"]
    permission = review["permissions"][0]["permissionId"]
    consents = {c["participantPseudonym"]: c["consentRecordId"] for c in review["consents"]}
    bound = []
    for row in dataset["utterances"]:
        refs = dict(sourceId=source, permissionId=permission, consentRecordId=consents[row["participantId"]])
        for key, value in refs.items():
            _require(row.get(key, value) == value, f"Conflicting recording {key}")
        bound.append({**row, **refs})
    result = build_dataset_integrity({
        "schema": "signal.uzsl.dataset-integrity-input", "schemaVersion": 1,
        "datasetId": review["datasetId"], "datasetVersion": review["datasetVersion"],
        "classManifest": identity, "dataset": {**dataset, "utterances": bound},
        "authorization": review, "splitPolicy": {**DEFAULT_SPLIT_POLICY, "seed": seed},
    }, prior_assignments=history.assignments)
    _check(result["errors"])
    manifest = result["manifest"]
    _require(manifest["trainingEligible"] is True and manifest["synthetic"] is False,
             "Integrity report is not eligible for training")
    # The canonical cross-language payload quantizes landmarks. Also bind exact input
    # values and every review field through the independent full-precision review digest.
    del manifest["manifestSha256"]
    manifest["contentHashes"].update(inputs)
    manifest["splitPlan"] = template["splitPlan"]
    manifest["reviewSha256"] = canonical_json_hash(review)
    manifest["manifestSha256"] = canonical_json_hash(manifest)
    _check(verify_dataset_integrity_manifest(manifest))
    history.extend(manifest)  # Reproduce the reviewed assignment before any use.
    return AuthorizedInputs(classes, manifest, partition(bound, manifest["splits"]["participantsBySplit"]))


def add_evidence_arguments(parser):
    add_history_argument(parser)
    parser.add_argument("--authorization", type=Path, required=True)
    parser.add_argument("--integrity-manifest", type=Path, required=True)


def match_manifest(prepared, expected):
    _require(canonical_json_hash(prepared.integrity) == canonical_json_hash(expected),
             "Integrity evidence differs from current recordings, review, class order or split")


def checked_inputs(args):
    try:
        classes = load_json(args.class_manifest)
        dataset = read_exports(args.dataset, classes)
        review = load_json(args.authorization)
        history = read_history(getattr(args, "previous_integrity", ()), args.seed)
        prepared = authorize(dataset, classes, review, args.seed, history=history)
        match_manifest(prepared, load_json(args.integrity_manifest))
        return prepared
    except (OSError, ValueError) as exc:
        raise SystemExit(f"Blocked before model execution: {exc}") from exc
