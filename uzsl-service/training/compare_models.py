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


def class_metrics(y_true, y_pred, labels):
    lookup = {label: index for index, label in enumerate(labels)}
    confusion = np.zeros((len(labels), len(labels) + 1), dtype=np.int64)
    correct = 0
    for actual, predicted in zip(y_true, y_pred):
        actual_index = lookup[actual]
        predicted_index = lookup.get(predicted, len(labels))
        if predicted == actual:
            correct += 1
        confusion[actual_index, predicted_index] += 1
    per_class = {}
    supported_f1 = []
    for index, label in enumerate(labels):
        tp = int(confusion[index, index])
        support = int(confusion[index, :].sum())
        predicted_count = int(confusion[:, index].sum())
        if support == 0:
            item = {"precision": None, "recall": None, "f1": None, "support": 0}
        else:
            precision = tp / predicted_count if predicted_count else 0.0
            recall = tp / support
            f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
            item = {"precision": precision, "recall": recall, "f1": f1, "support": support}
            supported_f1.append(f1)
        per_class[label] = item
    return {
        "accuracy": correct / len(y_true) if y_true else None,
        "macroF1": float(np.mean(supported_f1)) if supported_f1 else None,
        "perClass": per_class,
        "confusionMatrix": {"labels": [*labels, "outside_scored_labels"], "rowsActualColumnsPredicted": confusion.tolist()},
    }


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
    raw_x, y_indices, _ = extract_examples(prepared.examples_for("test"), expanded_labels, MAX_LEN)
    if len(raw_x) == 0:
        raise SystemExit("The held-out test participant group contains no sign segments")
    preprocess = Preprocess(MAX_LEN).cpu().eval()
    with torch.inference_mode():
        features = torch.stack([preprocess(torch.from_numpy(sequence)) for sequence in raw_x])

    legacy_indices = predict(legacy_checkpoint, len(DEFAULT_SIGNS), features).argmax(dim=1).tolist()
    known_logits = predict(expanded_checkpoint, len(expanded_labels), features)
    expanded_indices = known_logits.argmax(dim=1).tolist()
    unknown_logits = None
    if prepared.unknown_labels:
        raw, _, _ = extract_examples(prepared.examples_for("test", unknown=True), prepared.unknown_labels)
        with torch.inference_mode():
            unknown_features = torch.stack([preprocess(torch.from_numpy(sequence)) for sequence in raw])
        unknown_logits = predict(expanded_checkpoint, len(expanded_labels), unknown_features)
    truth = [expanded_labels[index] for index in y_indices.tolist()]
    legacy_predictions = [DEFAULT_SIGNS[index] for index in legacy_indices]
    expanded_predictions = [expanded_labels[index] for index in expanded_indices]

    # Compare like-for-like on the legacy classes, then report the expanded model on all classes.
    shared = [(actual, old, new) for actual, old, new in zip(truth, legacy_predictions, expanded_predictions)
              if actual in DEFAULT_SIGNS]
    novel = [(a, b) for a, b in zip(truth, expanded_predictions) if a not in DEFAULT_SIGNS]
    return {
        "openSet": rejection_report(known_logits, unknown_logits),
        "newClassesOnly": class_metrics([x[0] for x in novel], [x[1] for x in novel],
                                        expanded_labels[len(DEFAULT_SIGNS):]) if novel else None,
        "seed": prepared.integrity["splits"]["seed"],
        "datasetSha256": prepared.integrity["contentHashes"]["datasetSha256"],
        "integrityManifestSha256": prepared.integrity["manifestSha256"],
        "legacyCheckpointSha256": digest(legacy_checkpoint),
        "expandedCheckpointSha256": digest(expanded_checkpoint),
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
    parser.add_argument("--seed", type=int, default=1729)
    add_evidence_arguments(parser)
    args = parser.parse_args()
    prepared = checked_inputs(args)
    report = compare(prepared, args.legacy_checkpoint, args.expanded_checkpoint)
    save_private(args.output, report)
    print(f"Wrote old/new checkpoint comparison: {args.output}")


if __name__ == "__main__":
    main()
