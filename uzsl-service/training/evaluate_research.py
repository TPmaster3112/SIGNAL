"""Private evaluation of one pinned external model. No training, promotion or outbound requests."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import subprocess
from collections import Counter, defaultdict
from contextlib import contextmanager
from pathlib import Path

from .data import load_json, validate_inputs
from .intake import _check, _code, _require, _unique_samples, identity_for, read_exports, review_template, save_private
from .pipeline_v5 import canonical_json_hash

ROOT = Path(__file__).resolve().parents[2]
SPEC = load_json(ROOT / "src/data/uzslResearch.json")
LABELS = SPEC["labels"]
WORKER = ROOT / "uzsl-service/tools/research_inference.cjs"


def template(dataset, classes):
    """A lexical suggestion is never a decision about sign equivalence."""
    identity_for(classes)
    _check(validate_inputs(dataset, classes, require_coverage=False, research_evaluation=True))
    _unique_samples(dataset["utterances"])
    source = review_template(dataset, classes)
    observed = {s["gloss"] for row in dataset["utterances"] for s in row["segments"] if s["kind"] == "sign"}
    _require(observed, "No sign segments for evaluation")
    mappings = {}
    for entry in classes["classes"]:
        if entry["id"] not in observed:
            continue
        word = entry["gloss"].replace("_", " ").casefold()
        hints = [i for i, label in enumerate(LABELS) if label.casefold() == word]
        mappings[entry["id"]] = {
            "textHints": [{"outputIndex": i, "word": LABELS[i]} for i in hints],
            "status": "pending", "outputIndex": None, "word": "",
        }
    return {
        "schema": "signal.uzsl.research-evaluation-review", "schemaVersion": 1,
        "status": "pending", "reviewedBy": "", "evidenceRef": "", "sourceVerified": False,
        "independentCollectionConfirmed": False, "trainingPermitted": False,
        "classesSha256": source["classesSha256"], "recordingsSha256": source["recordingsSha256"],
        "checkpointSha256": SPEC["sha256"], "graphSha256": SPEC["graphSha256"],
        "outputLabelsSha256": canonical_json_hash(LABELS),
        "preprocessingSha256": hashlib.sha256((ROOT / "src/services/research/motion.ts").read_bytes()).hexdigest(),
        "workerSha256": hashlib.sha256(WORKER.read_bytes()).hexdigest(),
        "consents": source["consents"], "mappings": mappings,
    }


def validate_review(review, expected, labels=LABELS):
    _require(isinstance(review, dict) and set(review) == set(expected), "Expected a research evaluation review")
    _require(review.get("status") == "approved_for_evaluation" and review.get("sourceVerified") is True
             and review.get("independentCollectionConfirmed") is True and _code(review.get("reviewedBy"))
             and _code(review.get("evidenceRef")), "Independent collection and offline review required")
    for key, value in expected.items():
        if key in ("consents", "mappings", "reviewedBy", "status", "sourceVerified", "evidenceRef",
                   "independentCollectionConfirmed"):
            continue
        _require(type(review[key]) is type(value) and review[key] == value, f"Invalid evaluation binding: {key}")
    people = {item["participantPseudonym"] for item in expected["consents"]}
    records = set()
    _require(isinstance(review["consents"], list), "Consent list required")
    for item in review["consents"]:
        _require(isinstance(item, dict) and set(item) == set(expected["consents"][0])
                 and _code(item.get("consentRecordId")) and item["consentRecordId"] not in records
                 and item.get("verified") is True and item.get("status") == "granted"
                 and item.get("scope") == "landmark_evaluation"
                 and isinstance(item.get("participantPseudonym"), str)
                 and item["participantPseudonym"] in people, "Unverified, revoked or mismatched evaluation consent")
        records.add(item["consentRecordId"])
        people.remove(item["participantPseudonym"])
    _require(not people, "Missing evaluation consent")
    mapping = review.get("mappings")
    _require(isinstance(mapping, dict) and set(mapping) == set(expected["mappings"]),
             "Every recorded class needs an explicit mapping decision")
    output_ids = {}
    used = set()
    for code, item in mapping.items():
        row = expected["mappings"][code]
        _require(isinstance(item, dict) and set(item) == set(row) and item["textHints"] == row["textHints"],
                 "Malformed evaluation mapping")
        index = item["outputIndex"]
        if item["status"] == "outside_catalog":
            _require(index is None and item["word"] == "", "Out-of-catalog sign cannot have a model label")
        else:
            _require(item["status"] == "matched" and type(index) is int and 0 <= index < len(labels)
                     and item["word"] == labels[index] and index not in used,
                     "An explicit, unique index and its exact external label are required")
            used.add(index)
        output_ids[code] = index
    return output_ids


@contextmanager
def local_model(checkpoint):
    """Only frame arrays enter the child process. Never send expected labels or signer IDs."""
    _require(checkpoint.is_file() and checkpoint.stat().st_size == SPEC["bytes"], "Incorrect checkpoint size")
    # The worker checks both SHA-256 digests before constructing the same WASM runtime as the browser.
    with subprocess.Popen(["node", WORKER, checkpoint.resolve()], cwd=ROOT, text=True, encoding="utf-8",
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          env={**os.environ, "NODE_OPTIONS": ""}) as process:
        try:
            _require(process.stdout.readline().strip() == "ready", "Check model hashes, Node and npm dependencies")

            def predict(frames):
                payload = json.dumps([frame["landmarks"] for frame in frames], separators=(",", ":"), allow_nan=False)
                process.stdin.write(payload + "\n")
                process.stdin.flush()
                response = process.stdout.readline(256)
                _require(response.endswith("\n"), "Research inference did not complete")
                return json.loads(response)

            yield predict
            process.stdin.close()
            _require(process.wait(timeout=15) == 0, "Research worker failed")
        finally:
            if process.poll() is None:
                process.kill()


def observations(dataset, predict):
    for record in dataset["utterances"]:
        for sign in record["segments"]:
            if sign["kind"] != "sign":
                continue
            frames = record["frames"][sign["startFrame"]:sign["endFrame"]]
            yield record["participantId"], sign["gloss"], predict(frames)


def rate(numerator, denominator):
    return numerator / denominator if denominator else None


def summarize(mapping, observations, labels=LABELS):
    """Score at the annotated boundary. Quality failures and outside-catalog signs stay separate."""
    stats = {key: Counter() for key in mapping}
    first_choices = {key: Counter() for key in mapping}
    votes = Counter()
    per_person = defaultdict(Counter)
    people = set()
    by_class = defaultdict(set)
    totals = Counter()
    for participant, key, top in observations:
        people.add(participant)
        by_class[key].add(participant)
        row = stats[key]
        target = mapping[key]
        row["attempted"] += 1
        if top is None:
            row["unusable"] += 1
            totals["unusable"] += 1
            continue
        _require(isinstance(top, list) and len(top) == 3 and
                 all(type(i) is int and 0 <= i < len(labels) for i in top)
                 and len(set(top)) == 3, "Invalid model response")
        votes[top[0]] += 1
        first_choices[key][top[0]] += 1
        if target is None:
            totals["outsideScored"] += 1
            continue
        for counter in (row, totals, per_person[participant]):
            counter["scored"] += 1
            counter["first"] += int(top[0] == target)
            counter["topThree"] += int(target in top)
    scores = {}
    for key, row in stats.items():
        index = mapping[key]
        scored = row["attempted"] - row["unusable"]
        _require(row["attempted"], "Missing evaluation records")
        precision = rate(row["first"], votes[index]) if index is not None else None
        recall = rate(row["first"], row["scored"])
        f1 = rate(2 * row["first"], votes[index] + row["scored"]) if row["scored"] else None
        scores[key] = {
            "outputIndex": index, "word": labels[index] if index is not None else None,
            "participants": len(by_class[key]), "attempted": row["attempted"], "scored": scored,
            "unusable": row["unusable"], "hitsAtOne": row["first"] if index is not None else None,
            "hitsAtThree": row["topThree"] if index is not None else None,
            "precision": precision, "recall": recall, "f1": f1,
            "topThreeRate": rate(row["topThree"], row["scored"]),
            "firstChoices": [{"outputIndex": i, "word": labels[i], "count": n}
                             for i, n in first_choices[key].most_common()],
        }
    def balanced(key):
        return rate(math.fsum(x[key] / x["scored"] for x in per_person.values()), len(per_person))
    return {
        "participants": len(people), "participantsWithScoredKnownSigns": len(per_person),
        "knownScored": totals["scored"], "unusable": totals["unusable"],
        "hitsAtOne": totals["first"], "hitsAtThree": totals["topThree"],
        "topOneRate": rate(totals["first"], totals["scored"]),
        "topThreeRate": rate(totals["topThree"], totals["scored"]),
        "participantMeanTopOneRate": balanced("first"), "participantMeanTopThreeRate": balanced("topThree"),
        "outsideCatalogScored": totals["outsideScored"], "automaticUnknownRejection": False,
        "outsideCatalogWithSuggestions": totals["outsideScored"],
        "perClass": scores,
    }


def evaluate(dataset, classes, review, checkpoint):
    mapping = validate_review(review, template(dataset, classes))
    with local_model(checkpoint) as predict:
        stats = summarize(mapping, observations(dataset, predict))
    return aggregate_report(review, stats)


def aggregate_report(review, stats):
    return {
        "schema": "signal.uzsl.research-evaluation", "schemaVersion": 1,
        "reviewSha256": canonical_json_hash(review), "checkpointSha256": SPEC["sha256"],
        "graphSha256": SPEC["graphSha256"], "outputLabelsSha256": canonical_json_hash(LABELS),
        "preprocessingSha256": review["preprocessingSha256"], "workerSha256": review["workerSha256"],
        "trainingPermitted": False, "promotionPermitted": False,
        "scope": "isolated_research_signs", **stats,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("class_manifest", type=Path)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--review-template", type=Path)
    mode.add_argument("--authorization", type=Path)
    parser.add_argument("--checkpoint", type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    if bool(args.checkpoint) != bool(args.authorization) or bool(args.report) != bool(args.authorization):
        parser.error("Use --authorization with --checkpoint and --report together")
    try:
        classes = load_json(args.class_manifest)
        dataset = read_exports(args.dataset, classes, research_evaluation=True)
        if args.review_template:
            save_private(args.review_template, template(dataset, classes))
            print("Pending evaluation review only. No inference or training performed.")
            return
        _require(not args.report.exists(), "Evaluation report already exists")
        report = evaluate(dataset, classes, load_json(args.authorization), args.checkpoint)
        save_private(args.report, report)
        print("Private research evaluation saved. No training or promotion.")
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
