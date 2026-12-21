"""Compare the legacy and expanded UzSL checkpoints on one signer-held-out test split."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import torch

from backend.config import CHANNELS, DEFAULT_SIGNS, MAX_LEN, MODEL_DIM
from backend.model import SignLanguageModel
from backend.preprocess import Preprocess
from .data import extract_examples, load_json, split_by_participant, validate_inputs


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
        logits = model(features, torch.ones(len(features), MAX_LEN, dtype=torch.bool))
        return logits.argmax(dim=1).tolist()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("expanded_manifest", type=Path)
    parser.add_argument("legacy_checkpoint", type=Path)
    parser.add_argument("expanded_checkpoint", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--seed", type=int, default=1729)
    args = parser.parse_args()

    dataset, manifest = load_json(args.dataset), load_json(args.expanded_manifest)
    errors = validate_inputs(dataset, manifest)
    if errors:
        raise SystemExit("Invalid comparison data:\n- " + "\n- ".join(errors))
    expanded_labels = [item["id"] for item in manifest["classes"]]
    if not set(DEFAULT_SIGNS).issubset(expanded_labels):
        raise SystemExit("Expanded manifest must retain every legacy checkpoint class ID")

    splits, participants = split_by_participant(dataset["utterances"], args.seed)
    raw_x, y_indices, _ = extract_examples(splits["test"], expanded_labels, MAX_LEN)
    if len(raw_x) == 0:
        raise SystemExit("The held-out test participant group contains no sign segments")
    preprocess = Preprocess(MAX_LEN).cpu().eval()
    with torch.inference_mode():
        features = torch.stack([preprocess(torch.from_numpy(sequence)) for sequence in raw_x])

    legacy_indices = predict(args.legacy_checkpoint, len(DEFAULT_SIGNS), features)
    expanded_indices = predict(args.expanded_checkpoint, len(expanded_labels), features)
    truth = [expanded_labels[index] for index in y_indices.tolist()]
    legacy_predictions = [DEFAULT_SIGNS[index] for index in legacy_indices]
    expanded_predictions = [expanded_labels[index] for index in expanded_indices]

    # Compare like-for-like on the legacy classes, then report the expanded model on all classes.
    shared = [(actual, old, new) for actual, old, new in zip(truth, legacy_predictions, expanded_predictions)
              if actual in DEFAULT_SIGNS]
    report = {
        "seed": args.seed,
        "datasetSha256": hashlib.sha256(args.dataset.read_bytes()).hexdigest(),
        "legacyCheckpointSha256": hashlib.sha256(args.legacy_checkpoint.read_bytes()).hexdigest(),
        "expandedCheckpointSha256": hashlib.sha256(args.expanded_checkpoint.read_bytes()).hexdigest(),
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
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote old/new checkpoint comparison: {args.output}")


if __name__ == "__main__":
    main()
