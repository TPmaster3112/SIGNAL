"""Train a versioned UzSL classifier from reviewed, participant-grouped landmarks."""

import argparse
import csv
import json
import random
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import torch
from torch.utils.data import DataLoader, TensorDataset

from backend.config import CHANNELS, DEFAULT_SIGNS, MAX_LEN, MODEL_DIM
from backend.model import SignLanguageModel
from backend.preprocess import Preprocess
from .data import extract_examples
from .intake import add_evidence_arguments, checked_inputs, save_private
from .evidence import digest, infer_batched, rejection_report, seal_bundle


def metrics_for(y_true, y_pred, class_count):
    confusion = np.zeros((class_count, class_count), dtype=np.int64)
    for actual, predicted in zip(y_true, y_pred):
        confusion[int(actual), int(predicted)] += 1
    per_class = []
    for index in range(class_count):
        true_positive = int(confusion[index, index])
        predicted_count = int(confusion[:, index].sum())
        support = int(confusion[index, :].sum())
        precision = true_positive / predicted_count if predicted_count else None
        recall = true_positive / support if support else None
        f1 = 2 * precision * recall / (precision + recall) if precision is not None and recall is not None and precision + recall else None
        per_class.append({"precision": precision, "recall": recall, "f1": f1, "support": support})
    accuracy = float(np.mean(np.asarray(y_true) == np.asarray(y_pred))) if len(y_true) else None
    supported_f1 = [item["f1"] if item["f1"] is not None else 0.0
                    for item in per_class if item["support"] > 0]
    macro_f1 = float(np.mean(supported_f1)) if supported_f1 else None
    return {"accuracy": accuracy, "macroF1": macro_f1, "perClass": per_class, "confusion": confusion}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("class_manifest", type=Path)
    parser.add_argument("output_root", type=Path)
    parser.add_argument("--epochs", type=int, default=80)
    parser.add_argument("--batch-size", type=int, default=8)
    parser.add_argument("--learning-rate", type=float, default=0.0005)
    parser.add_argument("--patience", type=int, default=12)
    parser.add_argument("--seed", type=int, default=1729)
    add_evidence_arguments(parser)
    args = parser.parse_args()
    if args.epochs < 1 or args.batch_size < 1 or args.patience < 1 or not np.isfinite(args.learning_rate) or args.learning_rate <= 0:
        parser.error("epochs, batch-size, and patience must be positive; learning-rate must be positive")

    prepared = checked_inputs(args)
    manifest = prepared.model_classes

    seed = args.seed
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    torch.use_deterministic_algorithms(True)
    torch.set_num_threads(max(1, min(4, torch.get_num_threads())))

    labels = [item["id"] for item in manifest["classes"]]
    participants = prepared.participants
    examples = {name: extract_examples(prepared.examples_for(name), labels, MAX_LEN)
                for name in ("train", "validation", "test")}
    train_x_raw, train_y, _ = examples["train"]
    validation_x_raw, validation_y, _ = examples["validation"]
    test_x_raw, test_y, _ = examples["test"]
    if len(validation_x_raw) == 0 or len(test_x_raw) == 0:
        raise SystemExit("Validation and test participant groups must each contain at least one reviewed sign segment")
    missing_train = sorted(set(range(len(labels))) - set(train_y.tolist()))
    if missing_train:
        missing = [labels[index] for index in missing_train]
        raise SystemExit(f"Training partition has no examples for reviewed classes: {missing}")

    preprocess = Preprocess(MAX_LEN).cpu().eval()
    def features(raw):
        with torch.no_grad():
            return torch.stack([preprocess(torch.from_numpy(sequence)) for sequence in raw])

    train_x = features(train_x_raw)
    validation_x = features(validation_x_raw)
    test_x = features(test_x_raw)
    if not all(torch.isfinite(batch).all() for batch in (train_x, validation_x, test_x)):
        raise ValueError("Non-finite features after preprocessing")
    train_set = TensorDataset(train_x, torch.from_numpy(train_y))
    generator = torch.Generator().manual_seed(seed)
    loader = DataLoader(train_set, batch_size=args.batch_size, shuffle=True, generator=generator, num_workers=0)
    model = SignLanguageModel(MAX_LEN, CHANNELS, len(labels), MODEL_DIM).cpu()
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.learning_rate)
    criterion = torch.nn.CrossEntropyLoss()
    best_validation_accuracy = -1.0
    best_state = None
    epochs_without_improvement = 0
    history = []

    for epoch in range(args.epochs):
        model.train()
        total_loss = 0.0
        for inputs, targets in loader:
            mask = torch.ones(inputs.shape[0], MAX_LEN, dtype=torch.bool)
            optimizer.zero_grad(set_to_none=True)
            logits = model(inputs, mask)
            loss = criterion(logits, targets)
            if not torch.isfinite(loss):
                raise ValueError("Non-finite training loss")
            loss.backward()
            optimizer.step()
            total_loss += float(loss.item()) * len(targets)

        model.eval()
        with torch.inference_mode():
            validation_logits = infer_batched(model, validation_x)
            validation_predictions = validation_logits.argmax(dim=1).numpy()
        result = metrics_for(validation_y, validation_predictions, len(labels))
        epoch_result = {"epoch": epoch + 1, "trainLoss": total_loss / len(train_set), "validationAccuracy": result["accuracy"]}
        history.append(epoch_result)
        score = result["accuracy"] if result["accuracy"] is not None else -1
        if score > best_validation_accuracy:
            best_validation_accuracy = score
            best_state = {key: value.detach().clone() for key, value in model.state_dict().items()}
            epochs_without_improvement = 0
        else:
            epochs_without_improvement += 1
        if epochs_without_improvement >= args.patience:
            break

    model.load_state_dict(best_state)
    model.eval()
    with torch.inference_mode():
        test_logits = infer_batched(model, test_x)
        test_predictions = test_logits.argmax(dim=1).numpy()
        test_probabilities = torch.softmax(test_logits, dim=1)
    test_metrics = metrics_for(test_y, test_predictions, len(labels))
    unknown_logits = None
    if prepared.unknown_labels:
        unknown_x, _, _ = extract_examples(prepared.examples_for("test", unknown=True), prepared.unknown_labels)
        unknown_logits = infer_batched(model, features(unknown_x))
    open_set = rejection_report(test_logits, unknown_logits)
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    output = args.output_root / f"uzsl-{timestamp}"
    output.mkdir(mode=0o700, parents=True, exist_ok=False)
    checkpoint = output / "best_model.pth"
    torch.save(model.state_dict(), checkpoint)
    compatibility_model = SignLanguageModel(MAX_LEN, CHANNELS, len(labels), MODEL_DIM).cpu().eval()
    compatibility_model.load_state_dict(torch.load(checkpoint, map_location="cpu", weights_only=True), strict=True)
    with torch.inference_mode():
        compatibility_shape = list(compatibility_model(torch.zeros(1, MAX_LEN, CHANNELS), torch.ones(1, MAX_LEN, dtype=torch.bool)).shape)
    if compatibility_shape != [1, len(labels)]:
        raise RuntimeError(f"Checkpoint output shape mismatch: {compatibility_shape}")

    (output / "classes.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    save_private(output / "integrity.json", prepared.integrity)
    config = {
        "integrityManifestSha256": prepared.integrity["manifestSha256"],
        "datasetVersion": prepared.integrity["datasetVersion"],
        "evaluationOnlyLabels": prepared.unknown_labels,
        "torchVersion": str(torch.__version__), "numpyVersion": np.__version__,
        "approvalStatus": "experimental", "autoDeploy": False,
        "modelVersion": "expanded" if len(labels) > len(DEFAULT_SIGNS) else "experimental",
        "seed": seed, "maxEpochs": args.epochs, "completedEpochs": len(history),
        "patience": args.patience, "batchSize": args.batch_size,
        "learningRate": args.learning_rate, "sequenceFrames": MAX_LEN,
        "rawVectorSize": 1662, "preprocessedChannels": CHANNELS, "modelDim": MODEL_DIM,
        "labels": labels, "participantSplit": participants,
        "preprocessing": "backend.preprocess.Preprocess from this checkout",
        "checkpointSHA256": digest(checkpoint),
    }
    (output / "config.json").write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    metrics = {
        "openSet": open_set,
        "splitType": "held_out_test", "participantSeparated": True,
        "validationAccuracyAtBestEpoch": best_validation_accuracy,
        "testAccuracy": test_metrics["accuracy"],
        "testMacroF1": test_metrics["macroF1"],
        "testPerClass": {label: test_metrics["perClass"][index] for index, label in enumerate(labels)},
        "classManifestReviewedBy": manifest["reviewedBy"],
        "testConfidenceMean": float(test_probabilities.max(dim=1).values.mean().item()),
    }
    (output / "metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    with (output / "confusion_matrix.csv").open("w", newline="", encoding="utf-8") as csv_file:
        writer = csv.writer(csv_file)
        writer.writerow(["actual\\predicted", *labels])
        for label, row in zip(labels, test_metrics["confusion"]):
            writer.writerow([label, *row.tolist()])
    (output / "training_history.json").write_text(json.dumps(history, indent=2) + "\n", encoding="utf-8")
    (output / "backend_compatibility.json").write_text(json.dumps({
        "stateDictStrictLoad": True, "outputShape": compatibility_shape,
        "backendClassOrderMustBeUpdatedToMatchClassesJson": True,
        "checkpointNotPromoted": True,
    }, indent=2) + "\n", encoding="utf-8")
    seal_bundle(output, len(labels))
    print(f"Saved experimental model bundle: {output}")
    print(f"Validation accuracy (best epoch): {best_validation_accuracy:.4f}; test accuracy: {test_metrics['accuracy']:.4f}")
    print("Review model quality and class order before manually promoting; backend production config was not changed.")


if __name__ == "__main__":
    main()
