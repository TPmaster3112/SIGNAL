"""Private isolated-sign evaluation of the fixed 50-class browser baseline; no training or upload."""
from __future__ import annotations
import argparse
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import subprocess

import numpy as np

from backend.config import DEFAULT_SIGNS, MAX_LEN
from backend.sampling import resample_sign
from .data import load_json, validate_inputs
from .intake import _check, _require, _unique_samples, identity_for, read_exports, review_template, save_private
from .pipeline_v5 import canonical_json_hash
from .evaluate_research import validate_review, summarize, observations, rate

ROOT = Path(__file__).resolve().parents[2]
SPEC = load_json(ROOT / "src/data/uzslBaseline.json")
LAYOUT = load_json(ROOT / "src/data/uzslClipLayout.json")
LABELS = SPEC["labels"]
WORKER = ROOT / "uzsl-service/tools/baseline_inference.cjs"
COLUMNS = np.asarray([i for x in LAYOUT["xOffsets"] for i in (x,x+1)])
_require(LABELS == DEFAULT_SIGNS, "Pinned label order mismatch")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def unique_xy(data):
    """Reject exact XY copies, retimed copies and equal resampled inputs before inference."""
    seen = [set(), set()]
    for row in data["utterances"]:
        for segment in row["segments"]:
            if segment["kind"] != "sign":
                continue
            frames = row["frames"][segment["startFrame"]:segment["endFrame"]]
            xy = np.asarray([f["landmarks"] for f in frames], dtype=np.float32)[:, COLUMNS]
            times = np.asarray([f["timestampMs"] for f in frames], dtype=np.float64)
            for values, hashes in zip((xy, resample_sign(xy, times, MAX_LEN)), seen, strict=True):
                values = np.array(values, dtype="<f4", order="C", copy=True)
                _require(np.isfinite(values).all(), "Non-finite sampled XY input")
                values[values == 0] = 0
                key = hashlib.sha256(values).digest()
                _require(key not in hashes, "Duplicate raw or resampled XY input")
                hashes.add(key)


def template(data, classes):
    identity_for(classes)
    _check(validate_inputs(data, classes, require_coverage=False, baseline_evaluation=True))
    _unique_samples(data["utterances"])
    unique_xy(data)
    source = review_template(data, classes)
    observed = {s["gloss"] for x in data["utterances"] for s in x["segments"] if s["kind"] == "sign"}
    _require(observed, "No sign segments for evaluation")
    mappings = {}
    for item in classes["classes"]:
        key = item["id"]
        if key in observed:
            hints = [{"outputIndex": i, "word": label} for i,label in enumerate(LABELS) if label == key]
            mappings[key] = {"textHints": hints, "status": "pending", "outputIndex": None, "word": ""}
    # Bind all input-processing source, graph and model digests to the offline approval.
    geometry_sha = canonical_json_hash({name: digest(ROOT / name) for name in (
        "src/services/uzslClip.ts", "src/services/uzslLandmarkDataset.ts", "scripts/load_clip.cjs",
        "src/data/uzslClipLayout.json", "uzsl-service/backend/sampling.py")})
    return {"schema":"signal.uzsl.baseline-evaluation-review", "schemaVersion":1,
            "status":"pending", "reviewedBy":"", "evidenceRef":"", "sourceVerified":False,
            "independentCollectionConfirmed":False, "trainingPermitted":False,
            "classesSha256":source["classesSha256"], "recordingsSha256":source["recordingsSha256"],
            "checkpointSha256":SPEC["sha256"], "graphSha256":SPEC["graphSha256"],
            "outputLabelsSha256":canonical_json_hash(LABELS), "preprocessingSha256":geometry_sha,
            "workerSha256":digest(WORKER), "consents":source["consents"], "mappings":mappings}


def validate(review, expected):
    return validate_review(review, expected, labels=LABELS)


@contextmanager
def local_model(checkpoint):
    _require(checkpoint.is_file() and checkpoint.stat().st_size == SPEC["bytes"], "Incorrect checkpoint size")
    with subprocess.Popen(["node", WORKER, checkpoint.resolve()], cwd=ROOT, text=True, encoding="utf-8",
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          env={**os.environ, "NODE_OPTIONS":""}) as process:
        try:
            _require(process.stdout.readline().strip() == "ready", "Check pinned model hashes, Node and npm dependencies")
            def predict(frames):
                # Exact geometry only. No expected output label, pseudonym, consent or metadata.
                payload = json.dumps([{"timestampMs":f["timestampMs"],"landmarks":f["landmarks"]}
                                      for f in frames], separators=(",",":"), allow_nan=False)
                process.stdin.write(payload + "\n")
                process.stdin.flush()
                response = process.stdout.readline(256)
                _require(response.endswith("\n"), "Baseline inference did not complete")
                return json.loads(response)
            yield predict
            process.stdin.close()
            _require(process.wait(timeout=15) == 0, "Baseline worker failed")
        finally:
            if process.poll() is None:
                process.kill()


def score(mapping, rows):
    stats = summarize(mapping, rows, labels=LABELS)
    known = [x for x in stats["perClass"].values() if x["outputIndex"] is not None]
    attempted = sum(x["attempted"] for x in known)
    return {**stats, "knownAttempted": attempted, "knownUnusable": sum(x["unusable"] for x in known),
            "endToEndTopOneRate": rate(stats["hitsAtOne"], attempted),
            "endToEndTopThreeRate": rate(stats["hitsAtThree"], attempted),
            "coveredBaselineClasses":len(known), "baselineClassCount":len(LABELS)}


def evaluate(data, classes, review, checkpoint):
    mapping = validate(review, template(data, classes))
    with local_model(checkpoint) as predict:
        stats = score(mapping, observations(data, predict))
    return {"schema":"signal.uzsl.baseline-evaluation", "schemaVersion":1,
            "scope":"isolated_baseline_signs", "reviewSha256":canonical_json_hash(review),
            **{key:review[key] for key in ("checkpointSha256","graphSha256","outputLabelsSha256",
                                          "preprocessingSha256","workerSha256")},
            "trainingPermitted":False,"promotionPermitted":False, **stats}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("dataset", type=Path)
    p.add_argument("class_manifest", type=Path)
    mode = p.add_mutually_exclusive_group(required=True)
    mode.add_argument("--review-template", type=Path)
    mode.add_argument("--authorization", type=Path)
    p.add_argument("--checkpoint", type=Path)
    p.add_argument("--report", type=Path)
    args = p.parse_args()
    if bool(args.checkpoint) != bool(args.authorization) or bool(args.report) != bool(args.authorization):
        p.error("Use --authorization with --checkpoint and --report together")
    try:
        classes = load_json(args.class_manifest)
        data = read_exports(args.dataset, classes, baseline_evaluation=True)
        if args.review_template:
            save_private(args.review_template, template(data, classes))
            print("Pending baseline evaluation review only. No inference or training performed.")
            return
        _require(not args.report.exists(), "Evaluation report already exists")
        save_private(args.report, evaluate(data, classes, load_json(args.authorization), args.checkpoint))
        print("Private baseline evaluation saved. No training or promotion.")
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        p.error(str(exc))


if __name__ == "__main__":
    main()
