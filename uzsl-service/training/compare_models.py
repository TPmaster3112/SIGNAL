"""Compare the legacy and expanded UzSL checkpoints on one signer-held-out test split."""

import argparse
from pathlib import Path

import numpy as np
import torch

from backend.config import CHANNELS, DEFAULT_SIGNS, MAX_LEN, MODEL_DIM
from backend.model import SignLanguageModel
from backend.preprocess import Preprocess
from .data import extract_examples
from .intake import add_evidence_arguments, checked_inputs, save_private
from .evidence import digest, infer_batched, rejection_report, verify_candidate, verify_reference
from .comparison_summary import summarize
from .metrics import class_metrics


def predict(checkpoint, class_count, features):
    model = SignLanguageModel(MAX_LEN, CHANNELS, class_count, MODEL_DIM).cpu().eval()
    model.load_state_dict(torch.load(checkpoint, map_location="cpu", weights_only=True), strict=True)
    with torch.inference_mode():
        logits = infer_batched(model, features)
        return logits


def compare(prepared, legacy_checkpoint: Path, expanded_checkpoint: Path):
    expanded_labels = [item["id"] for item in prepared.model_classes["classes"]]
    verify_reference(legacy_checkpoint, DEFAULT_SIGNS)
    verify_candidate(expanded_checkpoint, prepared)
    participants = prepared.participants
    raw_x, y_indices, people = extract_examples(prepared.examples_for("test"), expanded_labels, MAX_LEN)
    if len(raw_x) == 0:
        raise ValueError("The held-out test participant group contains no sign segments")
    truth = [expanded_labels[index] for index in y_indices.tolist()]
    controls = []
    if prepared.unknown_labels:
        raw, indices, signers = extract_examples(prepared.examples_for("test", unknown=True), prepared.unknown_labels)
        if not len(raw):
            raise ValueError("Missing examples for held-out controls")
        controls = [prepared.unknown_labels[index] for index in indices.tolist()]
        raw_x = np.concatenate([raw_x, raw])
        people.extend(signers)
    if not set(people).issubset(participants["test"]):
        raise ValueError("Non-test participant in comparison")

    preprocess = Preprocess(MAX_LEN).cpu().eval()
    with torch.inference_mode():
        features = torch.stack([preprocess(torch.from_numpy(sequence)) for sequence in raw_x])
    if not torch.isfinite(features).all():
        raise ValueError("Non-finite comparison features")
    legacy = predict(legacy_checkpoint, len(DEFAULT_SIGNS), features)
    candidate = predict(expanded_checkpoint, len(expanded_labels), features)
    summary = summarize(expanded_labels, prepared.unknown_labels, truth + controls, people, legacy, candidate,
                        legacy_digest=digest(legacy_checkpoint), candidate_digest=digest(expanded_checkpoint))
    known_logits = candidate[:len(truth)]
    unknown_logits = candidate[len(truth):] if controls else None
    legacy_indices = legacy[:len(truth)].argmax(dim=1).tolist()
    expanded_indices = known_logits.argmax(dim=1).tolist()
    legacy_predictions = [DEFAULT_SIGNS[index] for index in legacy_indices]
    expanded_predictions = [expanded_labels[index] for index in expanded_indices]

    # Compare like-for-like on the legacy classes, then report the expanded model on all classes.
    shared = [(actual, old, new) for actual, old, new in zip(truth, legacy_predictions, expanded_predictions, strict=True)
              if actual in DEFAULT_SIGNS]
    novel = [(a, b) for a, b in zip(truth, expanded_predictions, strict=True) if a not in DEFAULT_SIGNS]
    return {
        "openSet": rejection_report(known_logits, unknown_logits),
        "summary": summary,
        "newClassesOnly": class_metrics([x[0] for x in novel], [x[1] for x in novel],
                                        expanded_labels[len(DEFAULT_SIGNS):]) if novel else None,
        "seed": prepared.integrity["splits"]["seed"],
        "datasetSha256": prepared.integrity["contentHashes"]["datasetSha256"],
        "integrityManifestSha256": prepared.integrity["manifestSha256"],
        "legacyCheckpointSha256": summary["legacyCheckpointSha256"],
        "expandedCheckpointSha256": summary["expandedCheckpointSha256"],
        "testParticipants": participants["test"],
        "testSequences": len(truth),
        "legacyClassOrder": DEFAULT_SIGNS,
        "expandedClassOrder": expanded_labels,
        "commonLegacyClasses": {
            "legacyModel": class_metrics([x[0] for x in shared], [x[1] for x in shared], DEFAULT_SIGNS),
            "expandedModel": class_metrics([x[0] for x in shared], [x[2] for x in shared], DEFAULT_SIGNS),
            "testSequences": len(shared),
        },
        "expandedModelAllClasses": class_metrics(truth, expanded_predictions, expanded_labels),
        "note": "Same participant-held-out examples and preprocessing. Legacy-vs-expanded comparison is on shared legacy classes; new-class performance is reported separately.",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("class_manifest", type=Path)
    parser.add_argument("legacy_checkpoint", type=Path)
    parser.add_argument("expanded_checkpoint", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--summary", type=Path, help="Also save only aggregate counts and rates for Model Lab")
    parser.add_argument("--seed", type=int, default=1729)
    add_evidence_arguments(parser)
    args = parser.parse_args()
    if args.summary and args.summary.resolve() == args.output.resolve():
        parser.error("Use a separate file for the aggregate summary")
    try:
        prepared = checked_inputs(args)
        report = compare(prepared, args.legacy_checkpoint, args.expanded_checkpoint)
        save_private(args.output, report)
        if args.summary:
            save_private(args.summary, report["summary"])
    except (OSError, ValueError, RuntimeError) as exc:
        parser.error(str(exc))
    print(f"Wrote old/new checkpoint comparison: {args.output}")


if __name__ == "__main__":
    main()
